// POST /api/waitlist — public pre-launch email capture (port of
// server/routes/waitlist.js). Response shapes are unchanged because the
// landing page relies on them: { success: true }, 409 { duplicate: true },
// 400 { error }. Adds a per-IP rate limit (the old server had none).
import { Hono } from "hono";
import { isUniqueError } from "../lib/db.js";
import { isDisposableEmail, DISPOSABLE_EMAIL_ERROR } from "../lib/disposableEmail.js";
import { sendWaitlistConfirmation } from "../lib/email.js";
import { rateLimit, hitLimit } from "../lib/rateLimit.js";

const HOUR = 60 * 60 * 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// The confirmation email goes to whatever address was typed, so cap how many
// go out per day site-wide: the email plan's daily allowance is shared with
// verification and password emails, which matter more. Over the cap the
// sign-up still works; only the confirmation email is skipped.
export const WAITLIST_EMAILS_PER_DAY = 25;
const waitlistLimiter = rateLimit({ name: "waitlist", windowMs: HOUR, max: 10, message: { error: "Too many sign-ups from this network. Please try again later." } });

const waitlist = new Hono();

waitlist.post("/", waitlistLimiter, async (c) => {
  let body = {};
  try { body = (await c.req.json()) || {}; } catch { /* treated as missing email */ }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 255 || !EMAIL_RE.test(email)) {
    return c.json({ error: "Please enter a valid email address." }, 400);
  }
  if (isDisposableEmail(email)) return c.json({ error: DISPOSABLE_EMAIL_ERROR }, 400);
  try {
    await c.env.DB.prepare("INSERT INTO waitlist (email) VALUES (?1)").bind(email).run();
  } catch (err) {
    if (isUniqueError(err, "waitlist.email")) return c.json({ duplicate: true }, 409);
    throw err;
  }
  // The confirmation email never blocks or fails the sign-up.
  const cap = await hitLimit(c, "waitlist-emails:day", 24 * HOUR, WAITLIST_EMAILS_PER_DAY);
  if (cap.limited) {
    console.warn("[waitlist] daily confirmation-email cap reached; email skipped");
    return c.json({ success: true });
  }
  const mail = sendWaitlistConfirmation(c.env, email).catch((err) => {
    console.error("[waitlist] confirmation email failed (non-fatal):", err?.message || String(err));
  });
  try { c.executionCtx.waitUntil(mail); } catch { await mail; }
  return c.json({ success: true });
});

export default waitlist;
