import { Resend } from "resend";

const APP_URL = process.env.CLIENT_URL || "https://www.cosmeo.shop";
const FROM_NAME = "cosmeo";
const FROM_EMAIL = "hello@cosmeo.shop";

// Email bodies contain live single-use account links (email verification,
// password reset, VIP invite). Anyone who can read the logs could use them to
// take over an account, so bodies are NEVER logged in production. Locally, a
// developer without Resend can opt in with EMAIL_LOG_BODIES=true; this is
// ignored whenever NODE_ENV=production.
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const LOG_EMAIL_BODIES = !IS_PRODUCTION && process.env.EMAIL_LOG_BODIES === "true";

if (process.env.RESEND_API_KEY) {
  console.log("[email] RESEND_API_KEY is set — live email enabled");
} else if (IS_PRODUCTION) {
  console.error("[email] RESEND_API_KEY is NOT set — emails will NOT be sent (content is never logged in production)");
} else {
  console.warn(
    "[email] RESEND_API_KEY is NOT set — emails will not be sent" +
    (LOG_EMAIL_BODIES ? "; bodies will be printed to the console (EMAIL_LOG_BODIES=true)" : "; set EMAIL_LOG_BODIES=true to print them locally")
  );
}

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

async function sendEmail({ to, subject, html, text }) {
  if (!resend) {
    if (LOG_EMAIL_BODIES) {
      console.log("\n📧 ─────────────────────────────────────────────");
      console.log(`📧  DEV EMAIL (no RESEND_API_KEY configured)`);
      console.log(`📧  To:      ${to}`);
      console.log(`📧  Subject: ${subject}`);
      console.log(`📧  Body:\n${text}`);
      console.log("📧 ─────────────────────────────────────────────\n");
    } else {
      console.warn(`[email] NOT sent (RESEND_API_KEY not set): "${subject}" — recipient and content not logged`);
    }
    return { devMode: true };
  }

  let data, error;
  try {
    ({ data, error } = await resend.emails.send({
      from: `${FROM_NAME} <${FROM_EMAIL}>`,
      to,
      subject,
      html,
      text,
    }));
  } catch (err) {
    console.error("Email delivery failed (exception):", err?.message || String(err));
    throw err;
  }

  if (error) {
    console.error("Email delivery failed:", error.name || "error", "|", error.message || "(no message)");
    throw new Error(error.message || "Failed to send email");
  }

  // Recipient address deliberately not logged (personal data); the Resend id
  // is enough to look the message up in the Resend dashboard.
  console.log("Email sent successfully | id:", data?.id);
  return data;
}

// ─── Email templates ──────────────────────────────────────────────────────────

export async function sendVerificationEmail(to, token) {
  const link = `${APP_URL}/verify-email?token=${token}`;
  await sendEmail({
    to,
    subject: "Verify your Cosmeo account",
    text: `Welcome to Cosmeo!\n\nPlease verify your email address by clicking the link below:\n\n${link}\n\nThis link expires in 24 hours.\n\nIf you didn't create an account, you can ignore this email.`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#faf9ff;border-radius:24px;padding:32px;">
        <h1 style="color:#8b72c8;font-size:28px;margin-bottom:4px;">✨ Cosmeo</h1>
        <p style="color:#6b7280;margin-top:0;">The cosplay marketplace</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
        <h2 style="color:#111827;font-size:20px;">Verify your email</h2>
        <p style="color:#374151;line-height:1.6;">Thanks for signing up! Click the button below to verify your email address and unlock full access to Cosmeo.</p>
        <a href="${link}" style="display:inline-block;margin:20px 0;padding:14px 32px;background:#8b72c8;color:#fff;font-weight:700;font-size:16px;border-radius:16px;text-decoration:none;">Verify Email</a>
        <p style="color:#9ca3af;font-size:13px;">This link expires in 24 hours. If you didn't create an account, you can safely ignore this email.</p>
        <p style="color:#d1d5db;font-size:12px;margin-top:24px;">© Cosmeo • Where cosplay culture shops</p>
      </div>`,
  });
}

export async function sendWaitlistConfirmation(to) {
  await sendEmail({
    to,
    subject: "You're on the list for cosmeo! 🌟",
    text: `You're on the list for cosmeo! 🌟\n\nThanks for signing up! We are currently hand-vetting our first wave of local creators to ensure the marketplace launches with the highest quality gear. We'll send your exclusive access link as soon as a spot opens up!\n\n— The cosmeo team`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#faf9ff;border-radius:24px;padding:32px;">
        <h1 style="color:#8b72c8;font-size:28px;margin-bottom:4px;">✨ cosmeo</h1>
        <p style="color:#6b7280;margin-top:0;">Georgia's cosplay marketplace</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
        <h2 style="color:#111827;font-size:20px;">You're on the list! 🌟</h2>
        <p style="color:#374151;line-height:1.6;">Thanks for signing up! We are currently hand-vetting our first wave of local creators to ensure the marketplace launches with the highest quality gear.</p>
        <p style="color:#374151;line-height:1.6;">We'll send your exclusive access link as soon as a spot opens up!</p>
        <p style="color:#9ca3af;font-size:13px;margin-top:24px;">You're receiving this because you joined the cosmeo waitlist. No spam — ever.</p>
        <p style="color:#d1d5db;font-size:12px;margin-top:8px;">© cosmeo • Where cosplay culture shops</p>
      </div>`,
  });
}

export async function sendWaitlistLinkEmail(to) {
  const siteUrl = "https://cosmeo.shop/";
  await sendEmail({
    to,
    subject: "cosmeo is live — come explore! 🎉",
    text: `Welcome to cosmeo — Georgia's Cosplay Marketplace is now live!\n\nThe wait is over. You can start browsing, buying, and selling cosplay right now.\n\nVisit the site: ${siteUrl}\n\nSee you there!\n\n— The cosmeo team`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#faf9ff;border-radius:24px;padding:32px;">
        <h1 style="color:#8b72c8;font-size:28px;margin-bottom:4px;">✨ cosmeo</h1>
        <p style="color:#6b7280;margin-top:0;">Georgia's cosplay marketplace</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
        <h2 style="color:#111827;font-size:22px;">We're live! 🎉</h2>
        <p style="color:#374151;line-height:1.6;font-size:16px;"><strong>Welcome to cosmeo — Georgia's Cosplay Marketplace is now live!</strong></p>
        <p style="color:#374151;line-height:1.6;">The wait is over. You can start browsing, buying, and selling cosplay right now.</p>
        <a href="${siteUrl}" style="display:inline-block;margin:24px 0;padding:16px 36px;background:#8b72c8;color:#fff;font-weight:700;font-size:16px;border-radius:16px;text-decoration:none;">Visit cosmeo →</a>
        <p style="color:#9ca3af;font-size:13px;margin-top:24px;">You're receiving this because you joined the cosmeo waitlist.</p>
        <p style="color:#d1d5db;font-size:12px;margin-top:8px;">© cosmeo • Where cosplay culture shops</p>
      </div>`,
  });
}

// The invite code is a single reusable string (see invite_codes table /
// server/routes/auth.js) — anyone who signs up through this link is
// granted VIP access immediately, no password prompt needed. The caller must
// pass an active code from invite_codes; there is deliberately no default.
export async function sendWaitlistVipInvite(to, inviteCode) {
  if (!inviteCode || !String(inviteCode).trim()) {
    throw new Error("sendWaitlistVipInvite: an active invite code is required");
  }
  const signupUrl = `${APP_URL}/invite/${encodeURIComponent(String(inviteCode).trim())}`;
  await sendEmail({
    to,
    subject: "Your exclusive invite to cosmeo is here! 🌟",
    text: `You're in! 🌟\n\nYou've been hand-selected as one of our first featured creators on cosmeo — Georgia's cosplay marketplace.\n\nJust tap your invite link to create your account — you'll get full access right away, no waiting:\n\n${signupUrl}\n\nWe can't wait to see your work on the platform.\n\n— The cosmeo team`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#faf9ff;border-radius:24px;padding:32px;">
        <h1 style="color:#8b72c8;font-size:28px;margin-bottom:4px;">✨ cosmeo</h1>
        <p style="color:#6b7280;margin-top:0;">Georgia's cosplay marketplace</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
        <h2 style="color:#111827;font-size:22px;">You're in! 🌟</h2>
        <p style="color:#374151;line-height:1.6;">You've been <strong>hand-selected</strong> as one of our first featured creators on cosmeo — Georgia's first cosplay marketplace.</p>
        <p style="color:#374151;line-height:1.6;">Tap your invite link below to create your account — you'll get full access right away, no waiting:</p>
        <a href="${signupUrl}" style="display:inline-block;margin:20px 0;background:#8b72c8;color:#fff;font-weight:700;font-size:14px;border-radius:12px;padding:12px 24px;text-decoration:none;">${signupUrl}</a>
        <p style="color:#374151;line-height:1.6;">We can't wait to see your creations on the platform. Welcome to cosmeo. 🎭</p>
        <p style="color:#9ca3af;font-size:13px;margin-top:24px;">You're receiving this because you joined the cosmeo waitlist and were selected as a featured creator.</p>
        <p style="color:#d1d5db;font-size:12px;margin-top:8px;">© cosmeo • Where cosplay culture shops</p>
      </div>`,
  });
}

export async function sendPasswordResetEmail(to, token) {
  const link = `${APP_URL}/reset-password?token=${token}`;
  await sendEmail({
    to,
    subject: "Reset your Cosmeo password",
    text: `Reset your password\n\nClick the link below to set a new password:\n\n${link}\n\nThis link expires in 1 hour.\n\nIf you didn't request a password reset, you can ignore this email.`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;background:#faf9ff;border-radius:24px;padding:32px;">
        <h1 style="color:#8b72c8;font-size:28px;margin-bottom:4px;">✨ Cosmeo</h1>
        <p style="color:#6b7280;margin-top:0;">The cosplay marketplace</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
        <h2 style="color:#111827;font-size:20px;">Reset your password</h2>
        <p style="color:#374151;line-height:1.6;">We received a request to reset your password. Click below to choose a new one.</p>
        <a href="${link}" style="display:inline-block;margin:20px 0;padding:14px 32px;background:#8b72c8;color:#fff;font-weight:700;font-size:16px;border-radius:16px;text-decoration:none;">Reset Password</a>
        <p style="color:#9ca3af;font-size:13px;">This link expires in 1 hour. If you didn't request this, you can safely ignore this email.</p>
        <p style="color:#d1d5db;font-size:12px;margin-top:24px;">© Cosmeo • Where cosplay culture shops</p>
      </div>`,
  });
}
