// Transactional email via Resend's HTTPS API (no SDK needed on Workers).
//
// Same templates and the same logging rules as the old server/email.js:
// email bodies contain live single-use account links (verification, password
// reset, VIP invite), so they are NEVER logged outside local development, and
// recipient addresses are not logged. Locally, a developer without Resend can
// opt in with EMAIL_LOG_BODIES=true (ignored unless APP_ENV=development).
import { isDev } from "./env.js";

const FROM_NAME = "cosmeo";
const FROM_EMAIL = "hello@cosmeo.shop";
const RESEND_URL = "https://api.resend.com/emails";

const appUrl = (env) => (env?.CLIENT_URL || "https://www.cosmeo.shop").replace(/\/+$/, "");

export async function sendEmail(env, { to, subject, html, text }) {
  const apiKey = env?.RESEND_API_KEY;
  if (!apiKey) {
    if (isDev(env) && env?.EMAIL_LOG_BODIES === "true") {
      console.log(`\n📧 DEV EMAIL (no RESEND_API_KEY configured)\n📧  To:      ${to}\n📧  Subject: ${subject}\n📧  Body:\n${text}\n`);
    } else {
      console.warn(`[email] NOT sent (RESEND_API_KEY not set): "${subject}" — recipient and content not logged`);
    }
    return { devMode: true };
  }

  let res;
  try {
    res = await fetch(RESEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: `${FROM_NAME} <${FROM_EMAIL}>`, to, subject, html, text }),
    });
  } catch (err) {
    console.error("Email delivery failed (exception):", err?.message || String(err));
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("Email delivery failed:", data?.name || `HTTP ${res.status}`, "|", data?.message || "(no message)");
    throw new Error(data?.message || "Failed to send email");
  }
  // Recipient deliberately not logged; the Resend id identifies the message.
  console.log("Email sent successfully | id:", data?.id);
  return data;
}

// ─── Templates ────────────────────────────────────────────────────────────────
// Every email: Georgian first (the site's main language), English below — the
// same layout as the new-message email (worker/lib/messageEmail.js).

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
const NEWLINE = String.fromCharCode(10);

// One email in both languages. ka / en: { heading, lines[] }; button: { ka, en, href }.
function bilingual({ ka, en, button = null, footKa = "", footEn = "" }) {
  const para = (t) => `<p style="color:#374151;line-height:1.6;margin:0 0 12px;">${esc(t)}</p>`;
  const small = (t) => (t ? `<p style="color:#6b7280;font-size:13px;line-height:1.5;margin:0 0 8px;">${esc(t)}</p>` : "");
  const btn = button
    ? `<a href="${esc(button.href)}" style="display:inline-block;margin:8px 0 20px;padding:14px 32px;background:#5D4DBA;color:#fff;font-weight:700;font-size:16px;border-radius:16px;text-decoration:none;">${esc(button.ka)} · ${esc(button.en)}</a>`
    : "";
  const html = `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#F7F6FB;border-radius:24px;padding:32px;">
        <h1 style="color:#5D4DBA;font-size:28px;margin:0 0 4px;">cosmeo</h1>
        <p style="color:#6b7280;margin-top:0;">ქოსფლეის მარკეტფლეისი · Georgia's cosplay marketplace</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
        <h2 style="color:#111827;font-size:20px;margin:0 0 12px;">${esc(ka.heading)}</h2>
        ${ka.lines.map(para).join("")}
        ${btn}
        ${small(footKa)}
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0;">
        <h3 style="color:#374151;font-size:16px;margin:0 0 8px;">${esc(en.heading)}</h3>
        ${en.lines.map((t) => `<p style="color:#6b7280;line-height:1.6;margin:0 0 10px;font-size:14px;">${esc(t)}</p>`).join("")}
        ${small(footEn)}
      </div>`;
  const text = [
    ka.heading, "", ...ka.lines, ...(button ? ["", `${button.ka}: ${button.href}`] : []), ...(footKa ? ["", footKa] : []),
    "", "—", "",
    en.heading, "", ...en.lines, ...(button ? ["", `${button.en}: ${button.href}`] : []), ...(footEn ? ["", footEn] : []),
  ].join(NEWLINE);
  return { html, text };
}

export async function sendVerificationEmail(env, to, token) {
  const link = `${appUrl(env)}/verify-email?token=${token}`;
  return sendEmail(env, {
    to,
    subject: "დაადასტურე ელ-ფოსტა · Verify your Cosmeo email",
    ...bilingual({
      ka: { heading: "დაადასტურე ელ-ფოსტა", lines: ["მადლობა, რომ Cosmeo-ს შემოუერთდი! დააჭირე ღილაკს ელ-ფოსტის დასადასტურებლად — ამის შემდეგ შეძლებ განცხადებების დამატებას და პაროლის აღდგენას."] },
      en: { heading: "Verify your email", lines: ["Thanks for joining Cosmeo! Tap the button to verify your email address — then you can list items and recover your password if you ever forget it."] },
      button: { ka: "დადასტურება", en: "Verify email", href: link },
      footKa: "ბმული 24 საათის განმავლობაში მოქმედებს. თუ ანგარიში შენ არ შეგიქმნია, უბრალოდ უგულებელყავი ეს წერილი.",
      footEn: "This link works for 24 hours. If you didn't create an account, you can ignore this email.",
    }),
  });
}

export async function sendWaitlistConfirmation(env, to) {
  return sendEmail(env, {
    to,
    subject: "მოლოდინის სიაში ხარ · You're on the list for cosmeo 🌟",
    ...bilingual({
      ka: { heading: "მოლოდინის სიაში ხარ! 🌟", lines: ["მადლობა! Cosmeo ჯერ მოწვევით მუშაობს. როგორც კი ადგილი გამოთავისუფლდება, მოწვევის ბმულს ამ მისამართზე გამოგიგზავნით."] },
      en: { heading: "You're on the list! 🌟", lines: ["Thanks! Cosmeo is invite-only for now. As soon as a place opens up, we'll send your invite link to this address."] },
      footKa: "ეს წერილი მიიღე, რადგან Cosmeo-ს მოლოდინის სიაში ჩაეწერე. სპამს არ ვაგზავნით.",
      footEn: "You're receiving this because you joined the Cosmeo waitlist. No spam — ever.",
    }),
  });
}

// Uses CLIENT_URL (the old server hard-coded https://cosmeo.shop/ here).
export async function sendWaitlistLinkEmail(env, to) {
  const siteUrl = `${appUrl(env)}/`;
  return sendEmail(env, {
    to,
    subject: "Cosmeo გაიხსნა · cosmeo is live — come explore! 🎉",
    ...bilingual({
      ka: { heading: "Cosmeo გაიხსნა! 🎉", lines: ["ლოდინი დასრულდა: შეგიძლია დაათვალიერო, იყიდო, გაყიდო და იქირაო ქოსფლეი."] },
      en: { heading: "We're live! 🎉", lines: ["The wait is over: you can browse, buy, sell and rent cosplay right now."] },
      button: { ka: "Cosmeo-ს გახსნა", en: "Visit cosmeo", href: siteUrl },
      footKa: "ეს წერილი მიიღე, რადგან Cosmeo-ს მოლოდინის სიაში ჩაეწერე.",
      footEn: "You're receiving this because you joined the Cosmeo waitlist.",
    }),
  });
}

// The caller must pass an active code from invite_codes; there is
// deliberately no default code.
export async function sendWaitlistVipInvite(env, to, inviteCode) {
  if (!inviteCode || !String(inviteCode).trim()) {
    throw new Error("sendWaitlistVipInvite: an active invite code is required");
  }
  const signupUrl = `${appUrl(env)}/invite/${encodeURIComponent(String(inviteCode).trim())}`;
  return sendEmail(env, {
    to,
    subject: "შენი მოწვევა Cosmeo-ზე · Your invite to cosmeo is here! 🌟",
    ...bilingual({
      ka: { heading: "მოწვეული ხარ! 🌟", lines: ["Cosmeo-ზე ადგილი გამოთავისუფლდა. ანგარიშის შესაქმნელად გამოიყენე ეს ბმული — სრული წვდომა მაშინვე გექნება."] },
      en: { heading: "You're in! 🌟", lines: ["A place has opened up on Cosmeo. Use this link to create your account — you'll get full access right away."] },
      button: { ka: "ანგარიშის შექმნა", en: "Create my account", href: signupUrl },
      footKa: "ბმული პირადად შენთვისაა — გთხოვ, სხვას ნუ გაუზიარებ.",
      footEn: "This link is just for you — please don't share it.",
    }),
  });
}

export async function sendPasswordResetEmail(env, to, token) {
  const link = `${appUrl(env)}/reset-password?token=${token}`;
  return sendEmail(env, {
    to,
    subject: "პაროლის აღდგენა · Reset your Cosmeo password",
    ...bilingual({
      ka: { heading: "პაროლის აღდგენა", lines: ["მივიღეთ მოთხოვნა შენი პაროლის შესაცვლელად. ახალი პაროლის ასარჩევად დააჭირე ღილაკს."] },
      en: { heading: "Reset your password", lines: ["We received a request to reset your password. Tap the button to choose a new one."] },
      button: { ka: "ახალი პაროლი", en: "Reset password", href: link },
      footKa: "ბმული 1 საათის განმავლობაში მოქმედებს. თუ ეს შენ არ მოგითხოვია, უგულებელყავი წერილი — პაროლი არ შეიცვლება.",
      footEn: "This link works for 1 hour. If you didn't ask for this, ignore this email — your password won't change.",
    }),
  });
}
