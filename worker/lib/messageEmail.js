// "You have a new message" emails.
//
// Sent after a chat message is saved (never delays the chat), only when:
//   - the recipient has a verified email, an active account, and has not
//     turned these emails off in Settings (users.message_emails);
//   - this is the first unread message in that chat (once they have an email
//     waiting, more messages don't send more emails until they read the chat);
//   - we haven't emailed them about the same chat in the last 3 hours;
//   - fewer than MESSAGE_EMAILS_PER_DAY were sent site-wide today. Resend's
//     free plan allows 100 emails a day in total (sign-up and password emails
//     included), so this leaves room for those. Over the limit Resend refuses
//     to send; it never charges.
// The email never contains the message itself (no scam links in inboxes, no
// private chat text with the email provider): only who wrote and about which
// item, with a button to the chat.
import { first } from "./db.js";
import { hitLimit } from "./rateLimit.js";
import { sendEmail } from "./email.js";

const HOUR = 60 * 60 * 1000;
export const MESSAGE_EMAIL_COOLDOWN_MS = 3 * HOUR;
export const MESSAGE_EMAILS_PER_DAY = 60;

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
const clip = (s, n) => {
  const text = String(s ?? "").replace(/\s+/g, " ").trim();
  return text.length > n ? text.slice(0, n - 1).trimEnd() + "…" : text;
};
const siteUrl = (env) => String(env?.CLIENT_URL || "https://www.cosmeo.shop").replace(/\/+$/, "");

export function messageEmailContent(env, { sender, listingTitle, conversationId }) {
  const chatLink = `${siteUrl(env)}/chat/${conversationId}`;
  const settingsLink = `${siteUrl(env)}/settings`;
  const title = clip(listingTitle, 80);
  const ka = title ? `@${sender} მოგწერა განცხადებაზე „${title}“.` : `@${sender} მოგწერა.`;
  const en = title ? `@${sender} sent you a message about "${title}".` : `@${sender} sent you a message.`;
  const text = [
    ka, "", `ჩატის გახსნა: ${chatLink}`, "",
    "უსაფრთხოებისთვის შეტყობინების ტექსტს ელ-ფოსტით არ ვაგზავნით — უპასუხე Cosmeo-ზე.",
    "", "—", "", en, "", `Open the chat: ${chatLink}`, "",
    "For your safety we never put the message itself in emails — reply on Cosmeo.",
    "", `ამ წერილების გამორთვა / Turn these emails off: ${settingsLink}`,
  ].join("\n");
  const html = `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#F7F6FB;border-radius:24px;padding:32px;">
        <h1 style="color:#5D4DBA;font-size:28px;margin:0 0 4px;">cosmeo</h1>
        <p style="color:#6b7280;margin-top:0;">ქოსფლეის მარკეტფლეისი · Georgia's cosplay marketplace</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
        <h2 style="color:#111827;font-size:20px;margin:0 0 8px;">ახალი შეტყობინება</h2>
        <p style="color:#374151;line-height:1.6;margin:0;">${esc(ka)}</p>
        <p style="color:#6b7280;line-height:1.6;margin:4px 0 0;font-size:14px;">${esc(en)}</p>
        <a href="${esc(chatLink)}" style="display:inline-block;margin:24px 0;padding:14px 32px;background:#5D4DBA;color:#fff;font-weight:700;font-size:16px;border-radius:16px;text-decoration:none;">ჩატის გახსნა · Open chat</a>
        <p style="color:#6b7280;font-size:13px;line-height:1.5;">უსაფრთხოებისთვის შეტყობინების ტექსტს ელ-ფოსტით არ ვაგზავნით — უპასუხე Cosmeo-ზე. Cosmeo არასდროს გთხოვს პაროლს ან ბარათის მონაცემებს.<br>
        <span style="color:#6b7280;">For your safety we never put the message itself in emails. Cosmeo never asks for your password or card details.</span></p>
        <p style="color:#6b7280;font-size:12px;margin-top:24px;">ამ წერილების გამორთვა: <a href="${esc(settingsLink)}" style="color:#5D4DBA;">პარამეტრები</a> · Turn these emails off in <a href="${esc(settingsLink)}" style="color:#5D4DBA;">Settings</a></p>
      </div>`;
  return { subject: "ახალი შეტყობინება Cosmeo-ზე · New message on Cosmeo", text, html };
}

// Decides and sends. Returns what happened (for tests and logs); never throws.
export async function emailAboutMessage(env, message) {
  try {
    const db = env.DB;
    const row = await first(db,
      `SELECT u.email, u.message_emails, u.email_verified, u.deleted_at, u.is_banned,
              s.username AS sender_username, l.title AS listing_title,
              (SELECT count(*) FROM messages m
               WHERE m.conversation_id = ?1 AND m.recipient_id = ?2 AND m.is_read = 0 AND m.id < ?3) AS earlier_unread
       FROM users u
       JOIN users s ON s.id = ?4
       JOIN conversations c ON c.id = ?1
       LEFT JOIN listings l ON l.id = c.listing_id
       WHERE u.id = ?2`,
      message.conversation_id, message.recipient_id, message.id, message.sender_id);
    if (!row) return "skipped:missing";
    if (!row.email || !row.email_verified || row.deleted_at || row.is_banned || !row.message_emails) return "skipped:recipient";
    if (row.earlier_unread > 0) return "skipped:unread";

    // Claim this chat's email slot first, so two quick messages can't both send.
    const now = Date.now();
    const claimed = await db.prepare(
      `INSERT INTO message_emails (user_id, conversation_id, sent_at) VALUES (?1, ?2, ?3)
       ON CONFLICT(user_id, conversation_id) DO UPDATE SET sent_at = excluded.sent_at
       WHERE message_emails.sent_at <= ?4
       RETURNING sent_at`
    ).bind(message.recipient_id, message.conversation_id, new Date(now).toISOString(),
      new Date(now - MESSAGE_EMAIL_COOLDOWN_MS).toISOString()).first();
    if (!claimed) return "skipped:recent";

    const cap = await hitLimit({ env }, "message-emails:day", 24 * HOUR, MESSAGE_EMAILS_PER_DAY);
    if (cap.limited) {
      console.warn("[message-email] daily limit reached; email skipped");
      return "skipped:daily-limit";
    }

    const content = messageEmailContent(env, {
      sender: row.sender_username,
      listingTitle: row.listing_title,
      conversationId: message.conversation_id,
    });
    await sendEmail(env, { to: row.email, ...content });
    return "sent";
  } catch (err) {
    console.error("[message-email] failed:", err?.message || String(err));
    return "failed";
  }
}
