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

// Account emails are Georgian first (the site's default language), then
// English — like the new-message emails (lib/messageEmail.js).
const EN_DIVIDER = `<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;"><p style="color:#9ca3af;font-size:12px;font-weight:700;letter-spacing:.08em;margin:0 0 4px;">ENGLISH</p>`;

export async function sendVerificationEmail(env, to, token) {
  const link = `${appUrl(env)}/verify-email?token=${token}`;
  return sendEmail(env, {
    to,
    subject: "დაადასტურე შენი Cosmeo ანგარიში · Verify your Cosmeo account",
    text: `მოგესალმები Cosmeo-ზე!\n\nდაადასტურე შენი ელ-ფოსტა ამ ბმულზე დაჭერით:\n\n${link}\n\nბმული მოქმედებს 24 საათის განმავლობაში. თუ ანგარიში შენ არ შეგიქმნია, უბრალოდ უგულებელყავი ეს წერილი.\n\n———\n\nWelcome to Cosmeo!\n\nPlease verify your email address by clicking the link below:\n\n${link}\n\nThis link expires in 24 hours.\n\nIf you didn't create an account, you can ignore this email.`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#F7F6FB;border-radius:24px;padding:32px;">
        <h1 style="color:#5D4DBA;font-size:28px;margin-bottom:4px;">cosmeo</h1>
        <p style="color:#6b7280;margin-top:0;">ქოსფლეის მარკეტფლეისი · The cosplay marketplace</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
        <h2 style="color:#111827;font-size:20px;">დაადასტურე ელ-ფოსტა</h2>
        <p style="color:#374151;line-height:1.6;">მადლობა რეგისტრაციისთვის! დააჭირე ღილაკს, დაადასტურე ელ-ფოსტა და გახსენი Cosmeo-ს ყველა შესაძლებლობა.</p>
        <a href="${link}" style="display:inline-block;margin:20px 0;padding:14px 32px;background:#5D4DBA;color:#fff;font-weight:700;font-size:16px;border-radius:16px;text-decoration:none;">დადასტურება · Verify Email</a>
        <p style="color:#6b7280;font-size:13px;">ბმული მოქმედებს 24 საათის განმავლობაში. თუ ანგარიში შენ არ შეგიქმნია, უბრალოდ უგულებელყავი ეს წერილი.</p>
        ${EN_DIVIDER}
        <h2 style="color:#111827;font-size:18px;margin-top:4px;">Verify your email</h2>
        <p style="color:#374151;line-height:1.6;">Thanks for signing up! Click the button above to verify your email address and unlock full access to Cosmeo.</p>
        <p style="color:#6b7280;font-size:13px;">This link expires in 24 hours. If you didn't create an account, you can safely ignore this email.</p>
        <p style="color:#d1d5db;font-size:12px;margin-top:24px;">© Cosmeo • Where cosplay culture shops</p>
      </div>`,
  });
}

export async function sendWaitlistConfirmation(env, to) {
  return sendEmail(env, {
    to,
    subject: "You're on the list for cosmeo! 🌟",
    text: `You're on the list for cosmeo! 🌟\n\nThanks for signing up! We are currently hand-vetting our first wave of local creators to ensure the marketplace launches with the highest quality gear. We'll send your exclusive access link as soon as a spot opens up!\n\n— The cosmeo team`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#F7F6FB;border-radius:24px;padding:32px;">
        <h1 style="color:#5D4DBA;font-size:28px;margin-bottom:4px;">cosmeo</h1>
        <p style="color:#6b7280;margin-top:0;">Georgia's cosplay marketplace</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
        <h2 style="color:#111827;font-size:20px;">You're on the list! 🌟</h2>
        <p style="color:#374151;line-height:1.6;">Thanks for signing up! We are currently hand-vetting our first wave of local creators to ensure the marketplace launches with the highest quality gear.</p>
        <p style="color:#374151;line-height:1.6;">We'll send your exclusive access link as soon as a spot opens up!</p>
        <p style="color:#6b7280;font-size:13px;margin-top:24px;">You're receiving this because you joined the cosmeo waitlist. No spam — ever.</p>
        <p style="color:#d1d5db;font-size:12px;margin-top:8px;">© cosmeo • Where cosplay culture shops</p>
      </div>`,
  });
}

// Uses CLIENT_URL (the old server hard-coded https://cosmeo.shop/ here).
export async function sendWaitlistLinkEmail(env, to) {
  const siteUrl = `${appUrl(env)}/`;
  return sendEmail(env, {
    to,
    subject: "cosmeo is live — come explore! 🎉",
    text: `Welcome to cosmeo — Georgia's Cosplay Marketplace is now live!\n\nThe wait is over. You can start browsing, buying, and selling cosplay right now.\n\nVisit the site: ${siteUrl}\n\nSee you there!\n\n— The cosmeo team`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#F7F6FB;border-radius:24px;padding:32px;">
        <h1 style="color:#5D4DBA;font-size:28px;margin-bottom:4px;">cosmeo</h1>
        <p style="color:#6b7280;margin-top:0;">Georgia's cosplay marketplace</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
        <h2 style="color:#111827;font-size:22px;">We're live! 🎉</h2>
        <p style="color:#374151;line-height:1.6;font-size:16px;"><strong>Welcome to cosmeo — Georgia's Cosplay Marketplace is now live!</strong></p>
        <p style="color:#374151;line-height:1.6;">The wait is over. You can start browsing, buying, and selling cosplay right now.</p>
        <a href="${siteUrl}" style="display:inline-block;margin:24px 0;padding:16px 36px;background:#5D4DBA;color:#fff;font-weight:700;font-size:16px;border-radius:16px;text-decoration:none;">Visit cosmeo →</a>
        <p style="color:#6b7280;font-size:13px;margin-top:24px;">You're receiving this because you joined the cosmeo waitlist.</p>
        <p style="color:#d1d5db;font-size:12px;margin-top:8px;">© cosmeo • Where cosplay culture shops</p>
      </div>`,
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
    subject: "Your exclusive invite to cosmeo is here! 🌟",
    text: `You're in! 🌟\n\nYou've been hand-selected as one of our first featured creators on cosmeo — Georgia's cosplay marketplace.\n\nJust tap your invite link to create your account — you'll get full access right away, no waiting:\n\n${signupUrl}\n\nWe can't wait to see your work on the platform.\n\n— The cosmeo team`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#F7F6FB;border-radius:24px;padding:32px;">
        <h1 style="color:#5D4DBA;font-size:28px;margin-bottom:4px;">cosmeo</h1>
        <p style="color:#6b7280;margin-top:0;">Georgia's cosplay marketplace</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
        <h2 style="color:#111827;font-size:22px;">You're in! 🌟</h2>
        <p style="color:#374151;line-height:1.6;">You've been <strong>hand-selected</strong> as one of our first featured creators on cosmeo — Georgia's first cosplay marketplace.</p>
        <p style="color:#374151;line-height:1.6;">Tap your invite link below to create your account — you'll get full access right away, no waiting:</p>
        <a href="${signupUrl}" style="display:inline-block;margin:20px 0;background:#5D4DBA;color:#fff;font-weight:700;font-size:14px;border-radius:12px;padding:12px 24px;text-decoration:none;">${signupUrl}</a>
        <p style="color:#374151;line-height:1.6;">We can't wait to see your creations on the platform. Welcome to cosmeo. 🎭</p>
        <p style="color:#6b7280;font-size:13px;margin-top:24px;">You're receiving this because you joined the cosmeo waitlist and were selected as a featured creator.</p>
        <p style="color:#d1d5db;font-size:12px;margin-top:8px;">© cosmeo • Where cosplay culture shops</p>
      </div>`,
  });
}

export async function sendPasswordResetEmail(env, to, token) {
  const link = `${appUrl(env)}/reset-password?token=${token}`;
  return sendEmail(env, {
    to,
    subject: "Cosmeo-ს პაროლის აღდგენა · Reset your Cosmeo password",
    text: `პაროლის აღდგენა\n\nახალი პაროლის დასაყენებლად დააჭირე ამ ბმულს:\n\n${link}\n\nბმული მოქმედებს 1 საათის განმავლობაში. თუ პაროლის აღდგენა შენ არ მოგითხოვია, უბრალოდ უგულებელყავი ეს წერილი.\n\n———\n\nReset your password\n\nClick the link below to set a new password:\n\n${link}\n\nThis link expires in 1 hour.\n\nIf you didn't request a password reset, you can ignore this email.`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#F7F6FB;border-radius:24px;padding:32px;">
        <h1 style="color:#5D4DBA;font-size:28px;margin-bottom:4px;">cosmeo</h1>
        <p style="color:#6b7280;margin-top:0;">ქოსფლეის მარკეტფლეისი · The cosplay marketplace</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
        <h2 style="color:#111827;font-size:20px;">პაროლის აღდგენა</h2>
        <p style="color:#374151;line-height:1.6;">მივიღეთ მოთხოვნა შენი პაროლის აღდგენაზე. ახალი პაროლის ასარჩევად დააჭირე ღილაკს.</p>
        <a href="${link}" style="display:inline-block;margin:20px 0;padding:14px 32px;background:#5D4DBA;color:#fff;font-weight:700;font-size:16px;border-radius:16px;text-decoration:none;">ახალი პაროლი · Reset Password</a>
        <p style="color:#6b7280;font-size:13px;">ბმული მოქმედებს 1 საათის განმავლობაში. თუ ეს შენ არ მოგითხოვია, უბრალოდ უგულებელყავი ეს წერილი.</p>
        ${EN_DIVIDER}
        <h2 style="color:#111827;font-size:18px;margin-top:4px;">Reset your password</h2>
        <p style="color:#374151;line-height:1.6;">We received a request to reset your password. Click the button above to choose a new one.</p>
        <p style="color:#6b7280;font-size:13px;">This link expires in 1 hour. If you didn't request this, you can safely ignore this email.</p>
        <p style="color:#d1d5db;font-size:12px;margin-top:24px;">© Cosmeo • Where cosplay culture shops</p>
      </div>`,
  });
}
