// /api/auth — sign-up, sign-in, sessions and account self-service (Hono + D1).
//
// Sign-in is EMAIL + PASSWORD ONLY (Google sign-in was removed completely).
//   - Ordinary login (/login) issues a 30-day "user" session. It never grants
//     admin powers, even for an admin account.
//   - The admin gate (/admin/login) issues an 8-hour "admin" session, and ONLY
//     to an account that meets the full admin definition (lib/adminAuth.js).
//     Every failure returns the same generic error; the real reason goes to
//     admin_auth_log.
//   - No route creates or promotes an admin. The first admin is created by the
//     owner with scripts/bootstrap-admin.mjs.
//   - Login errors never reveal whether an account exists.
//   - One-time tokens (email verification, password reset) are stored only as
//     SHA-256 hashes.
//   - Sessions are revoked by bumping users.session_version (DB trigger on
//     password change, ban, demotion, loss of verification, deletion; admin
//     logout bumps it explicitly).
// Passwords use PBKDF2 (Web Crypto); rate limits live in D1; multi-step writes
// use D1 batches (all-or-nothing).
import { Hono } from "hono";
import { first, all, run, nowIso, bool, shapeUser, isUniqueError } from "../lib/db.js";
import { usernameProblem } from "../../shared/usernameRules.js";
import { checkImage, IMAGE_REFUSED } from "../lib/imageCheck.js";
import { hashPassword, verifyPassword, burnPasswordCheck, MAX_PASSWORD_LENGTH } from "../lib/passwords.js";
import { generateToken, randomHex, hashToken } from "../lib/tokens.js";
import { sendVerificationEmail, sendPasswordResetEmail } from "../lib/email.js";
import { isDisposableEmail, DISPOSABLE_EMAIL_ERROR } from "../lib/disposableEmail.js";
import { rateLimit, hitLimit, clientIp } from "../lib/rateLimit.js";
import { deleteMediaUrl, mediaUrlForKey, mediaKeyFromUrl } from "../lib/media.js";
import { imageInfo } from "../lib/imageInfo.js";
import { canonicalEmail, recordSignals, checkHuman } from "../lib/accountSignals.js";
import { requireAuth } from "../middleware/auth.js";
import { adminRefusalReason, logAdminAuth } from "../lib/adminAuth.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const loginLimiter = rateLimit({ name: "login", windowMs: 15 * MINUTE, max: 10, message: { error: "Too many login attempts. Please try again in 15 minutes." } });
const registerLimiter = rateLimit({ name: "register", windowMs: HOUR, max: 5, message: { error: "Too many accounts created from this IP. Please try again later." } });
// Per-ACCOUNT login limit (in addition to the per-IP one), so one account
// can't be brute-forced from many IP addresses.
const ACCOUNT_LOGIN_WINDOW_MS = 15 * MINUTE;
const ACCOUNT_LOGIN_MAX = 10;
const forgotPasswordLimiter = rateLimit({ name: "forgot-password", windowMs: HOUR, max: 5, message: { error: "Too many password reset requests. Please try again later." } });
const deleteAccountLimiter = rateLimit({ name: "delete-account", windowMs: HOUR, max: 5, message: { error: "Too many account deletion attempts. Please try again later." } });

const ADMIN_MIN_PASSWORD_LENGTH = 12;
// Same message for every login failure (no account enumeration).
const LOGIN_FAILED = "Invalid email or password";
// Admin gate limits, counted inside the handler so refusals reach the audit log.
const ADMIN_LOGIN_WINDOW_MS = 15 * MINUTE;
const ADMIN_LOGIN_IP_MAX = 10;
const ADMIN_LOGIN_ACCOUNT_MAX = 5;
const ME_COLUMNS = "id, username, email, bio, avatar_url, rating, review_count, sales_count, balance, email_verified, created_at, location, is_admin, is_verified, is_banned, warning_count, access_status, account_type, message_emails, cover_url";
const ACCOUNT_TYPES = ["cosplayer", "maker", "studio"];

// Messages for shared/usernameRules.js (Georgian versions in src/lib/serverMessages.js).
// Same limit as the Settings form; without it one request could store megabytes.
const BIO_MAX = 200;
const BIO_TOO_LONG = "Bio must be 200 characters or fewer";

const USERNAME_ERRORS = {
  required: "Username, email and password are required",
  short: "Username must be at least 2 characters",
  long: "Username must be 15 characters or fewer",
  chars: "Username may only contain English letters, numbers, underscores, and dots",
};
// Avatars arrive already shrunk to max 512 px by the browser (encodeAvatar in
// src/lib/imageUtils.js); the limits below leave room for that.
const AVATAR_LIMITS = { maxWidth: 1024, maxHeight: 1024, maxBytes: 1024 * 1024 };
const AVATAR_EXT = { "image/webp": ".webp", "image/jpeg": ".jpg" };
const AVATARS_PER_HOUR = 30;
const VERIFICATION_RESENDS_PER_HOUR = 3;
// Cover photo: resized in the browser to max 1500×900 (encodeCover).
const COVER_LIMITS = { maxWidth: 1600, maxHeight: 1000, maxBytes: 1536 * 1024 };
const COVERS_PER_HOUR = 20;
const IMAGE_FORMAT_ERROR = "Unsupported image. Please choose a JPG, PNG, WEBP, AVIF or GIF photo and try again.";

// ── helpers ──────────────────────────────────────────────────────────────────

async function readJson(c) {
  try {
    const body = await c.req.json();
    return body && typeof body === "object" ? body : {};
  } catch {
    return {};
  }
}

// BROAD check (either admin marker). Used only to apply STRICTER rules (admin
// password length on reset, typed confirmation on deletion). Admin ACCESS
// always uses the full definition in lib/adminAuth.js.
const isAdminAccount = (user) => Boolean(user && (bool(user.is_admin) || user.access_status === "ADMIN"));

// An active invite code grants VIP; anything else lands on the WAITLIST.
async function resolveAccessStatus(db, inviteCode) {
  if (typeof inviteCode !== "string" || !inviteCode.trim()) return "WAITLIST";
  const row = await first(db, "SELECT id FROM invite_codes WHERE code = ?1 AND is_active = 1", inviteCode.trim().toUpperCase());
  return row ? "VIP" : "WAITLIST";
}

// Returns the raw token (for the email link); only its SHA-256 hash is stored.
async function createAuthToken(db, userId, type, expiresInHours) {
  const token = randomHex(48);
  const expiresAt = new Date(Date.now() + expiresInHours * HOUR).toISOString();
  await run(db, "INSERT INTO auth_tokens (user_id, token_hash, type, expires_at) VALUES (?1, ?2, ?3, ?4)",
    userId, await hashToken(token), type, expiresAt);
  return token;
}

// A "used at" value unique to THIS request: the current time with random
// extra digits (still a valid ISO timestamp, e.g. …58.199123456Z). The step
// after claiming a one-time token checks for exactly this value, so when two
// requests use the same link in the same millisecond, only the one that
// really claimed it can change anything (a plain timestamp let the loser
// overwrite the password too).
function claimMarker() {
  const digits = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b % 10).join("");
  return nowIso().replace(/Z$/, `${digits}Z`);
}

// Finds an unused, unexpired one-time token of `type`, by hash, belonging to
// an account that is not deleted.
async function findAuthToken(db, rawToken, type, now) {
  return first(db,
    `SELECT t.id, t.user_id FROM auth_tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = ?1 AND t.type = ?2 AND t.used_at IS NULL AND t.expires_at > ?3 AND u.deleted_at IS NULL`,
    await hashToken(rawToken), type, now);
}

// "/api/media/avatars/<userId>-…" → its R2 key, only for this user's own
// avatar files (never a listing photo or someone else's file).
function ownAvatarKey(url, userId) {
  const key = mediaKeyFromUrl(url);
  return key && key.startsWith(`avatars/${userId}-`) ? key : null;
}
function ownCoverKey(url, userId) {
  const key = mediaKeyFromUrl(url);
  return key && key.startsWith(`covers/${userId}-`) ? key : null;
}

// Work that must not delay the answer (e.g. remembering the device).
function inBackground(c, promise) {
  try { c.executionCtx.waitUntil(promise); } catch { return promise; }
  return undefined;
}

// ── routes ───────────────────────────────────────────────────────────────────

export function createAuthRoutes() {
  const auth = new Hono();

  // POST /api/auth/register — everyone lands on the WAITLIST unless they bring
  // an active invite code (→ VIP). Invalid/missing codes are not an error.
  auth.post("/register", registerLimiter, async (c) => {
    const { username, email, password, bio, inviteCode, deviceId, turnstileToken } = await readJson(c);
    if (!username || !email || !password || typeof username !== "string" || typeof email !== "string" || typeof password !== "string") {
      return c.json({ error: "Username, email and password are required" }, 400);
    }
    if (password.length < 6) return c.json({ error: "Password must be at least 6 characters" }, 400);
    if (password.length > MAX_PASSWORD_LENGTH) return c.json({ error: "Password is too long" }, 400);
    const nameProblem = usernameProblem(username);
    if (nameProblem) return c.json({ error: USERNAME_ERRORS[nameProblem] }, 400);
    if (typeof bio === "string" && bio.length > BIO_MAX) return c.json({ error: BIO_TOO_LONG }, 400);
    const cleanUsername = username.trim();
    const normalisedEmail = email.trim().toLowerCase();
    if (isDisposableEmail(normalisedEmail)) return c.json({ error: DISPOSABLE_EMAIL_ERROR }, 400);
    // "I'm human" check (Cloudflare Turnstile), when it is set up.
    const notHuman = await checkHuman(c, turnstileToken);
    if (notHuman) return c.json({ error: notHuman.error }, notHuman.status);
    const db = c.env.DB;
    try {
      // One inbox = one account: Ani.K+x@gmail.com counts as anik@gmail.com.
      if (await first(db, "SELECT id FROM users WHERE email = ?1 OR email_canonical = ?2", normalisedEmail, canonicalEmail(normalisedEmail))) {
        return c.json({ error: "email_taken" }, 409);
      }
      // "Ani" and "ani" count as the same name.
      if (await first(db, "SELECT id FROM users WHERE username = ?1 COLLATE NOCASE", cleanUsername)) return c.json({ error: "username_taken" }, 409);

      const accessStatus = await resolveAccessStatus(db, inviteCode);
      const hashedPassword = await hashPassword(password);
      const user = await first(db,
        `INSERT INTO users (username, email, password_hash, bio, email_verified, access_status)
         VALUES (?1, ?2, ?3, ?4, 0, ?5)
         RETURNING id, username, email, bio, avatar_url, rating, review_count, sales_count, email_verified, access_status, created_at, session_version`,
        cleanUsername, normalisedEmail, hashedPassword, typeof bio === "string" ? bio : "", accessStatus);

      // The verification link is delivered by email only — never in the response.
      try {
        const token = await createAuthToken(db, user.id, "email_verification", 24);
        await sendVerificationEmail(c.env, normalisedEmail, token);
      } catch (emailErr) {
        console.error("Email send error (non-fatal):", emailErr.message);
      }
      await inBackground(c, recordSignals(c, user.id, deviceId));

      return c.json({ user: shapeUser(user), token: await generateToken(c.env, user) }, 201);
    } catch (err) {
      if (isUniqueError(err, "users.email")) return c.json({ error: "email_taken" }, 409);
      if (isUniqueError(err, "users.username")) return c.json({ error: "username_taken" }, 409);
      throw err;
    }
  });

  // GET /api/auth/invite/:code — public check used by the /invite/:code page.
  auth.get("/invite/:code", async (c) => {
    const code = (c.req.param("code") || "").trim().toUpperCase();
    if (!code) return c.json({ valid: false });
    try {
      const row = await first(c.env.DB, "SELECT id FROM invite_codes WHERE code = ?1 AND is_active = 1", code);
      return c.json({ valid: Boolean(row) });
    } catch (err) {
      console.error("Invite check error:", err.message);
      return c.json({ valid: false }, 500);
    }
  });

  // POST /api/auth/login — ordinary password login (30-day "user" session;
  // never admin powers). Unknown account, deleted account, account without a
  // password and wrong password all get the same 401 after the same hashing.
  auth.post("/login", loginLimiter, async (c) => {
    const { email, password, deviceId } = await readJson(c);
    if (!email || !password || typeof email !== "string" || typeof password !== "string") {
      return c.json({ error: "Email and password are required" }, 400);
    }
    const normalisedEmail = email.trim().toLowerCase();
    // Per-account limit (on top of the per-IP limiter): one account can't be
    // brute-forced from many IP addresses. Counted before the password check.
    const accountLimit = await hitLimit(c, `login-account:${normalisedEmail}`, ACCOUNT_LOGIN_WINDOW_MS, ACCOUNT_LOGIN_MAX);
    if (accountLimit.limited) {
      c.header("Retry-After", String(accountLimit.retryAfter));
      return c.json({ error: "Too many login attempts. Please try again in 15 minutes." }, 429);
    }
    if (password.length > MAX_PASSWORD_LENGTH) return c.json({ error: LOGIN_FAILED }, 401);
    const user = await first(c.env.DB, "SELECT * FROM users WHERE email = ?1", normalisedEmail);
    if (!user || user.deleted_at || !user.password_hash) {
      await burnPasswordCheck(password);
      return c.json({ error: LOGIN_FAILED }, 401);
    }
    if (!(await verifyPassword(password, user.password_hash))) return c.json({ error: LOGIN_FAILED }, 401);
    // Checked only after the password is verified (no probing of suspended accounts).
    if (bool(user.is_banned)) return c.json({ error: "This account has been suspended." }, 403);
    await inBackground(c, recordSignals(c, user.id, deviceId));
    return c.json({ user: shapeUser(user), token: await generateToken(c.env, user) });
  });

  // POST /api/auth/admin/login — the admin gate. Issues an 8-hour "admin"
  // session ONLY to a full admin. Every refusal: same 401; reason → audit log.
  auth.post("/admin/login", async (c) => {
    const { email, password } = await readJson(c);
    if (!email || !password || typeof email !== "string" || typeof password !== "string") {
      return c.json({ error: "Email and password are required" }, 400);
    }
    const normalisedEmail = email.trim().toLowerCase().slice(0, 255);
    const ipLimit = await hitLimit(c, `admin-login-ip:${clientIp(c)}`, ADMIN_LOGIN_WINDOW_MS, ADMIN_LOGIN_IP_MAX);
    const accountLimit = await hitLimit(c, `admin-login-account:${normalisedEmail}`, ADMIN_LOGIN_WINDOW_MS, ADMIN_LOGIN_ACCOUNT_MAX);
    if (ipLimit.limited || accountLimit.limited) {
      await logAdminAuth(c, { event: "login_failure", email: normalisedEmail, reason: "rate_limited" });
      c.header("Retry-After", String(Math.max(ipLimit.retryAfter, accountLimit.retryAfter)));
      return c.json({ error: "Too many login attempts. Please try again in 15 minutes." }, 429);
    }
    const refuse = async (reason, userId = null) => {
      await logAdminAuth(c, { event: "login_failure", userId, email: normalisedEmail, reason });
      return c.json({ error: LOGIN_FAILED }, 401);
    };
    if (password.length > MAX_PASSWORD_LENGTH) return refuse("password_too_long");
    const user = await first(c.env.DB, "SELECT * FROM users WHERE email = ?1", normalisedEmail);
    if (!user || !user.password_hash) {
      await burnPasswordCheck(password);
      return refuse(user ? "no_password" : "no_account", user ? user.id : null);
    }
    if (!(await verifyPassword(password, user.password_hash))) return refuse("bad_password", user.id);
    const reason = adminRefusalReason(user);
    if (reason) return refuse(reason, user.id);
    if (password.length < ADMIN_MIN_PASSWORD_LENGTH) return refuse("short_password", user.id);
    await logAdminAuth(c, { event: "login_success", userId: user.id, email: normalisedEmail });
    return c.json({ user: shapeUser(user), token: await generateToken(c.env, user, "admin") });
  });

  // POST /api/auth/admin/logout — ends this admin session AND every other
  // session of the account (bumps session_version).
  auth.post("/admin/logout", requireAuth, async (c) => {
    if (c.get("sessionScope") !== "admin") return c.json({ error: "Forbidden" }, 403);
    const userId = c.get("userId");
    await run(c.env.DB, "UPDATE users SET session_version = session_version + 1 WHERE id = ?1", userId);
    await logAdminAuth(c, { event: "logout", userId });
    return c.json({ success: true });
  });

  // POST /api/auth/logout — ends THIS login (the token in the request) on the
  // server, so a copied token stops working too. Other devices stay logged
  // in. The token is remembered only as its hash, until it would expire.
  auth.post("/logout", requireAuth, async (c) => {
    const { tokenHash, exp } = c.get("session");
    const now = Math.floor(Date.now() / 1000);
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM revoked_sessions WHERE expires_at < ?1").bind(now),
      c.env.DB.prepare("INSERT OR IGNORE INTO revoked_sessions (token_hash, expires_at) VALUES (?1, ?2)").bind(tokenHash, exp),
    ]);
    return c.json({ success: true });
  });

  // POST /api/auth/logout-all — "Log out on all devices": ends every session
  // of the account, this one included (bumps session_version).
  auth.post("/logout-all", requireAuth, async (c) => {
    await run(c.env.DB, "UPDATE users SET session_version = session_version + 1 WHERE id = ?1", c.get("userId"));
    return c.json({ success: true });
  });

  // GET /api/auth/me
  auth.get("/me", requireAuth, async (c) => {
    const row = await first(c.env.DB, `SELECT ${ME_COLUMNS}, deleted_at FROM users WHERE id = ?1`, c.get("userId"));
    if (!row) return c.json({ error: "User not found" }, 404);
    // A still-valid token for a self-deleted account must not resolve.
    if (row.deleted_at) return c.json({ error: "account_deleted" }, 401);
    return c.json(shapeUser(row));
  });

  // POST /api/auth/avatar — multipart field "avatar", stored in R2.
  // The bytes are checked (real WebP/JPEG within the size limits), and the
  // previous avatar file is deleted once the new one is saved.
  auth.post("/avatar", requireAuth, async (c) => {
    const userId = c.get("userId");
    const limited = await hitLimit(c, `avatar:${userId}`, HOUR, AVATARS_PER_HOUR);
    if (limited.limited) {
      c.header("Retry-After", String(limited.retryAfter));
      return c.json({ error: "Too many uploads. Please try again later." }, 429);
    }
    let file;
    try {
      const form = await c.req.formData();
      file = form.get("avatar");
    } catch {
      return c.json({ error: "No file uploaded" }, 400);
    }
    if (!file || typeof file === "string") return c.json({ error: "No file uploaded" }, 400);
    if (file.size > AVATAR_LIMITS.maxBytes) return c.json({ error: "Image is too large after resizing. Please try a different photo." }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const info = imageInfo(bytes);
    if (!info) return c.json({ error: IMAGE_FORMAT_ERROR }, 400);
    if (info.width > AVATAR_LIMITS.maxWidth || info.height > AVATAR_LIMITS.maxHeight) {
      return c.json({ error: "Image dimensions are too large. Please refresh the page and try again." }, 400);
    }
    // Automatic picture check (worker/lib/imageCheck.js).
    if (!(await checkImage(c.env, bytes, "avatar")).allowed) return c.json({ error: IMAGE_REFUSED }, 400);
    const key = `avatars/${userId}-${Date.now()}-${randomHex(4)}${AVATAR_EXT[info.type]}`;
    try {
      await c.env.MEDIA.put(key, bytes, {
        httpMetadata: { contentType: info.type },
        customMetadata: { uploaderId: String(userId), purpose: "avatar" },
      });
    } catch (err) {
      console.error("[avatar] storage failed:", err?.message || String(err));
      return c.json({ error: "Storage is temporarily unavailable. Please try again." }, 503);
    }
    const url = mediaUrlForKey(key);
    let previous;
    try {
      // One transaction: read the old avatar and replace it, so two uploads at
      // once each delete exactly the file they replaced.
      const [before] = await c.env.DB.batch([
        c.env.DB.prepare("SELECT avatar_url FROM users WHERE id = ?1").bind(userId),
        c.env.DB.prepare("UPDATE users SET avatar_url = ?1 WHERE id = ?2").bind(url, userId),
      ]);
      previous = before.results?.[0]?.avatar_url;
    } catch (err) {
      console.error("[avatar] save failed:", err?.message || String(err));
      await c.env.MEDIA.delete(key).catch(() => {});
      return c.json({ error: "Avatar upload failed" }, 500);
    }
    const oldKey = ownAvatarKey(previous, userId);
    if (oldKey && oldKey !== key) {
      const removal = c.env.MEDIA.delete(oldKey).catch((err) => console.error("[avatar] old file delete failed:", err?.message || String(err)));
      try { c.executionCtx.waitUntil(removal); } catch { await removal; }
    }
    return c.json({ avatar_url: url });
  });

  // PATCH /api/auth/me — username / bio / location.
  auth.patch("/me", requireAuth, async (c) => {
    const { username, bio, location, account_type: accountType, message_emails: messageEmails } = await readJson(c);
    const userId = c.get("userId");
    const db = c.env.DB;
    if (username !== undefined) {
      const trimmed = (typeof username === "string" ? username : "").trim();
      // A longer name from before the 15-character limit may be kept as it is.
      const current = (await first(db, "SELECT username FROM users WHERE id = ?1", userId))?.username;
      const problem = usernameProblem(trimmed, { current });
      if (problem) return c.json({ error: USERNAME_ERRORS[problem] }, 400);
      if (await first(db, "SELECT id FROM users WHERE username = ?1 COLLATE NOCASE AND id != ?2", trimmed, userId)) {
        return c.json({ error: "That username is already taken" }, 409);
      }
    }
    const fields = [];
    const values = [];
    if (username !== undefined) { values.push(username.trim()); fields.push(`username = ?${values.length}`); }
    if (typeof bio === "string" && bio.length > BIO_MAX) return c.json({ error: BIO_TOO_LONG }, 400);
    if (bio !== undefined) { values.push(typeof bio === "string" ? bio : ""); fields.push(`bio = ?${values.length}`); }
    // Location must be text (or empty / null to clear it). Anything else used
    // to reach the database and crash with a 500.
    if (location !== undefined && location !== null && typeof location !== "string") {
      return c.json({ error: "Invalid profile value" }, 400);
    }
    if (location !== undefined) { values.push(location || null); fields.push(`location = ?${values.length}`); }
    // Cosplayer, costume maker or studio.
    if (accountType !== undefined) {
      if (!ACCOUNT_TYPES.includes(accountType)) return c.json({ error: "Invalid profile value" }, 400);
      values.push(accountType); fields.push(`account_type = ?${values.length}`);
    }
    // "Email me when someone messages me" (Settings).
    if (messageEmails !== undefined) {
      if (typeof messageEmails !== "boolean") return c.json({ error: "Invalid profile value" }, 400);
      values.push(messageEmails ? 1 : 0); fields.push(`message_emails = ?${values.length}`);
    }
    if (fields.length === 0) return c.json({ error: "No fields to update" }, 400);
    values.push(userId);
    try {
      const row = await first(db, `UPDATE users SET ${fields.join(", ")} WHERE id = ?${values.length} RETURNING ${ME_COLUMNS}`, ...values);
      return c.json(shapeUser(row));
    } catch (err) {
      if (isUniqueError(err, "users.username")) return c.json({ error: "That username is already taken" }, 409);
      if (/CHECK constraint failed/i.test(err.message)) return c.json({ error: "Invalid profile value" }, 400);
      throw err;
    }
  });

  // POST /api/auth/cover — the member's own cover photo (multipart "cover").
  // Same checks as the avatar: the bytes must be a real JPEG/WebP within the
  // size limits; the previous cover file is deleted afterwards.
  auth.post("/cover", requireAuth, async (c) => {
    const userId = c.get("userId");
    const limited = await hitLimit(c, `cover:${userId}`, HOUR, COVERS_PER_HOUR);
    if (limited.limited) {
      c.header("Retry-After", String(limited.retryAfter));
      return c.json({ error: "Too many uploads. Please try again later." }, 429);
    }
    let file;
    try { file = (await c.req.formData()).get("cover"); } catch { return c.json({ error: "No file uploaded" }, 400); }
    if (!file || typeof file === "string") return c.json({ error: "No file uploaded" }, 400);
    if (file.size > COVER_LIMITS.maxBytes) return c.json({ error: "Image is too large after resizing. Please try a different photo." }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const info = imageInfo(bytes);
    if (!info) return c.json({ error: IMAGE_FORMAT_ERROR }, 400);
    if (info.width > COVER_LIMITS.maxWidth || info.height > COVER_LIMITS.maxHeight) {
      return c.json({ error: "Image dimensions are too large. Please refresh the page and try again." }, 400);
    }
    if (!(await checkImage(c.env, bytes, "cover")).allowed) return c.json({ error: IMAGE_REFUSED }, 400);
    const key = `covers/${userId}-${Date.now()}-${randomHex(4)}${AVATAR_EXT[info.type]}`;
    try {
      await c.env.MEDIA.put(key, bytes, {
        httpMetadata: { contentType: info.type },
        customMetadata: { uploaderId: String(userId), purpose: "cover" },
      });
    } catch (err) {
      console.error("[cover] storage failed:", err?.message || String(err));
      return c.json({ error: "Storage is temporarily unavailable. Please try again." }, 503);
    }
    const url = mediaUrlForKey(key);
    let previous;
    try {
      const [before] = await c.env.DB.batch([
        c.env.DB.prepare("SELECT cover_url FROM users WHERE id = ?1").bind(userId),
        c.env.DB.prepare("UPDATE users SET cover_url = ?1 WHERE id = ?2").bind(url, userId),
      ]);
      previous = before.results?.[0]?.cover_url;
    } catch (err) {
      console.error("[cover] save failed:", err?.message || String(err));
      await c.env.MEDIA.delete(key).catch(() => {});
      return c.json({ error: "Cover upload failed" }, 500);
    }
    const oldKey = ownCoverKey(previous, userId);
    if (oldKey && oldKey !== key) {
      const removal = c.env.MEDIA.delete(oldKey).catch((err) => console.error("[cover] old file delete failed:", err?.message || String(err)));
      try { c.executionCtx.waitUntil(removal); } catch { await removal; }
    }
    return c.json({ cover_url: url });
  });

  // DELETE /api/auth/cover — back to the plain header.
  auth.delete("/cover", requireAuth, async (c) => {
    const userId = c.get("userId");
    // One transaction: read the old cover, then clear it.
    const [before] = await c.env.DB.batch([
      c.env.DB.prepare("SELECT cover_url FROM users WHERE id = ?1").bind(userId),
      c.env.DB.prepare("UPDATE users SET cover_url = NULL WHERE id = ?1").bind(userId),
    ]);
    const oldKey = ownCoverKey(before.results?.[0]?.cover_url, userId);
    if (oldKey) {
      const removal = c.env.MEDIA.delete(oldKey).catch(() => {});
      try { c.executionCtx.waitUntil(removal); } catch { await removal; }
    }
    return c.json({ cover_url: null });
  });

  // POST /api/auth/delete-account — self-service soft delete + anonymisation,
  // done as ONE all-or-nothing D1 batch. Every statement after the first is
  // conditioned on this request's deletion marker, so a concurrent second
  // request cannot run any part of it twice.
  auth.post("/delete-account", requireAuth, deleteAccountLimiter, async (c) => {
    const { confirmation, adminConfirmation } = await readJson(c);
    if (confirmation !== "DELETE") return c.json({ error: "Type DELETE to confirm account deletion." }, 400);
    const db = c.env.DB;
    const user = await first(db, "SELECT id, email, username, is_admin, access_status, avatar_url, cover_url, deleted_at FROM users WHERE id = ?1", c.get("userId"));
    if (!user) return c.json({ error: "User not found" }, 404);
    if (user.deleted_at) return c.json({ error: "This account has already been deleted." }, 400);

    const wasAdmin = isAdminAccount(user);
    if (wasAdmin && String(adminConfirmation || "").trim().toLowerCase() !== String(user.email).toLowerCase()) {
      return c.json({ error: "admin_confirmation_required", message: "This is an admin account. Type its email address to confirm deletion." }, 400);
    }

    const imageUrls = (await all(db,
      `SELECT li.image_url FROM listing_images li JOIN listings l ON l.id = li.listing_id WHERE l.seller_id = ?1`, user.id))
      .map((r) => r.image_url);
    const listingsRemoved = (await first(db, "SELECT count(*) AS n FROM listings WHERE seller_id = ?1 AND status <> 'deleted'", user.id)).n;
    const waitlistRemoved = (await first(db, "SELECT count(*) AS n FROM waitlist WHERE email = ?1", String(user.email).toLowerCase())).n;

    const marker = nowIso();
    const mine = "EXISTS (SELECT 1 FROM users WHERE id = ?1 AND deleted_at = ?2)";
    const results = await db.batch([
      db.prepare(
        `UPDATE users SET username = ?3, email = ?4, password_hash = NULL, google_id = NULL, bio = '',
                          avatar_url = NULL, cover_url = NULL, location = NULL, is_admin = 0, access_status = 'WAITLIST', deleted_at = ?2
         WHERE id = ?1 AND deleted_at IS NULL RETURNING id`
      ).bind(user.id, marker, `deleted_user_${user.id}`, `deleted-${user.id}@removed.invalid`),
      db.prepare(`UPDATE listings SET is_active = 0, status = 'deleted' WHERE seller_id = ?1 AND status <> 'deleted' AND ${mine}`).bind(user.id, marker),
      db.prepare(`DELETE FROM listing_images WHERE listing_id IN (SELECT id FROM listings WHERE seller_id = ?1) AND ${mine}`).bind(user.id, marker),
      db.prepare(`DELETE FROM waitlist WHERE email = ?3 AND ${mine}`).bind(user.id, marker, String(user.email).toLowerCase()),
      db.prepare(`DELETE FROM account_signals WHERE user_id = ?1 AND ${mine}`).bind(user.id, marker),
      db.prepare(`DELETE FROM blocks WHERE (blocker_id = ?1 OR blocked_id = ?1) AND ${mine}`).bind(user.id, marker),
      db.prepare(`DELETE FROM message_emails WHERE user_id = ?1 AND ${mine}`).bind(user.id, marker),
      db.prepare(`DELETE FROM follows WHERE (follower_id = ?1 OR followed_id = ?1) AND ${mine}`).bind(user.id, marker),
      db.prepare(
        `INSERT INTO account_deletion_log (user_id, email, username, was_admin, listings_removed, images_removed, waitlist_removed)
         SELECT ?1, ?3, ?4, ?5, ?6, ?7, ?8 WHERE ${mine}`
      ).bind(user.id, marker, user.email, user.username, wasAdmin ? 1 : 0, listingsRemoved, imageUrls.length, waitlistRemoved),
    ]);
    // Counted via RETURNING, not meta.changes: the users_revoke_sessions
    // trigger's own UPDATE is included in D1's change count.
    if ((results[0].results?.length ?? 0) !== 1) return c.json({ error: "This account has already been deleted." }, 400);

    console.log(`[account-deletion] user_id=${user.id} was_admin=${wasAdmin} listings_removed=${listingsRemoved} images_removed=${imageUrls.length} waitlist_removed=${waitlistRemoved} ip=${clientIp(c)}`);

    // Best-effort R2 cleanup after the deletion is durable; never blocks it.
    const avatarKey = ownAvatarKey(user.avatar_url, user.id);
    const coverKey = ownCoverKey(user.cover_url, user.id);
    const cleanup = Promise.allSettled([
      ...imageUrls.map((url) => deleteMediaUrl(c.env, url)),
      ...(avatarKey ? [c.env.MEDIA.delete(avatarKey)] : []),
      ...(coverKey ? [c.env.MEDIA.delete(coverKey)] : []),
    ]);
    try { c.executionCtx.waitUntil(cleanup); } catch { await cleanup; }
    return c.json({ success: true });
  });

  // POST /api/auth/resend-verification
  auth.post("/resend-verification", requireAuth, async (c) => {
    const db = c.env.DB;
    const userId = c.get("userId");
    const user = await first(db, "SELECT email, email_verified FROM users WHERE id = ?1", userId);
    if (!user) return c.json({ error: "User not found" }, 404);
    if (bool(user.email_verified)) return c.json({ error: "Email already verified" }, 400);
    // Each resend is a real email (cost, and a way to flood an inbox): 3 per
    // hour per account (audit SEC-7).
    const limited = await hitLimit(c, `resend-verification:${userId}`, HOUR, VERIFICATION_RESENDS_PER_HOUR);
    if (limited.limited) {
      c.header("Retry-After", String(limited.retryAfter));
      return c.json({ error: "Too many verification emails. Please try again in an hour." }, 429);
    }
    await run(db, "UPDATE auth_tokens SET used_at = ?2 WHERE user_id = ?1 AND type = 'email_verification' AND used_at IS NULL", userId, nowIso());
    const token = await createAuthToken(db, userId, "email_verification", 24);
    try {
      await sendVerificationEmail(c.env, user.email, token);
    } catch (emailErr) {
      console.error("Email send error:", emailErr.message);
    }
    return c.json({ success: true });
  });

  // POST /api/auth/verify-email — single-use token, claimed atomically.
  auth.post("/verify-email", async (c) => {
    const { token } = await readJson(c);
    if (!token || typeof token !== "string") return c.json({ error: "Token required" }, 400);
    const db = c.env.DB;
    const now = nowIso();
    const row = await findAuthToken(db, token, "email_verification", now);
    if (!row) {
      // The same link opened again (another device, a refresh, a mail app
      // that opens links twice): if it was already used and the email IS
      // verified, say so instead of showing a scary "invalid link". No new
      // session is issued — a used link must never sign anyone in again.
      const used = await first(db,
        `SELECT u.email_verified FROM auth_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ?1 AND t.type = 'email_verification' AND t.used_at IS NOT NULL AND u.deleted_at IS NULL`,
        await hashToken(token));
      if (used && bool(used.email_verified)) return c.json({ success: true, already_verified: true });
      return c.json({ error: "Invalid or expired verification link" }, 400);
    }
    const marker = claimMarker();
    const results = await db.batch([
      db.prepare("UPDATE auth_tokens SET used_at = ?2 WHERE id = ?1 AND used_at IS NULL").bind(row.id, marker),
      db.prepare("UPDATE users SET email_verified = 1 WHERE id = ?1 AND EXISTS (SELECT 1 FROM auth_tokens WHERE id = ?2 AND used_at = ?3)").bind(row.user_id, row.id, marker),
    ]);
    if (results[0].meta.changes !== 1) return c.json({ error: "Invalid or expired verification link" }, 400);
    const user = await first(db,
      "SELECT id, username, email, bio, avatar_url, email_verified, rating, review_count, sales_count, is_admin, is_verified, is_banned, warning_count, access_status, session_version FROM users WHERE id = ?1",
      row.user_id);
    return c.json({ success: true, user: shapeUser(user), token: await generateToken(c.env, user) });
  });

  // POST /api/auth/forgot-password — same response whether or not the account
  // exists. Works for admin accounts too (their new password must be ≥ 12).
  auth.post("/forgot-password", forgotPasswordLimiter, async (c) => {
    const { email } = await readJson(c);
    if (!email || typeof email !== "string") return c.json({ error: "Email required" }, 400);
    const db = c.env.DB;
    const normalised = email.trim().toLowerCase();
    const user = await first(db, "SELECT id FROM users WHERE email = ?1 AND deleted_at IS NULL", normalised);
    if (user) {
      await run(db, "UPDATE auth_tokens SET used_at = ?2 WHERE user_id = ?1 AND type = 'password_reset' AND used_at IS NULL", user.id, nowIso());
      const token = await createAuthToken(db, user.id, "password_reset", 1);
      try {
        // The reset link is ONLY ever delivered by email.
        await sendPasswordResetEmail(c.env, normalised, token);
      } catch (emailErr) {
        console.error("Email send error:", emailErr.message);
      }
    }
    return c.json({ success: true });
  });

  // POST /api/auth/reset-password — the token is claimed atomically before the
  // password changes. Admin accounts need a new password of ≥ 12 characters.
  // The password change bumps session_version (DB trigger), so every older
  // session ends; the user row is read AFTER the change for the new token.
  auth.post("/reset-password", async (c) => {
    const { token, password } = await readJson(c);
    if (!token || !password || typeof token !== "string" || typeof password !== "string") {
      return c.json({ error: "Token and password required" }, 400);
    }
    if (password.length < 6) return c.json({ error: "Password must be at least 6 characters" }, 400);
    if (password.length > MAX_PASSWORD_LENGTH) return c.json({ error: "Password is too long" }, 400);
    const db = c.env.DB;
    const now = nowIso();
    const row = await findAuthToken(db, token, "password_reset", now);
    if (!row) return c.json({ error: "Invalid or expired reset link" }, 400);
    const target = await first(db, "SELECT is_admin, access_status FROM users WHERE id = ?1", row.user_id);
    if (isAdminAccount(target) && password.length < ADMIN_MIN_PASSWORD_LENGTH) {
      return c.json({ error: `Admin passwords must be at least ${ADMIN_MIN_PASSWORD_LENGTH} characters.` }, 400);
    }
    const hashedPassword = await hashPassword(password);
    const marker = claimMarker();
    const results = await db.batch([
      db.prepare("UPDATE auth_tokens SET used_at = ?2 WHERE id = ?1 AND used_at IS NULL").bind(row.id, marker),
      db.prepare("UPDATE users SET password_hash = ?2 WHERE id = ?1 AND EXISTS (SELECT 1 FROM auth_tokens WHERE id = ?3 AND used_at = ?4)").bind(row.user_id, hashedPassword, row.id, marker),
    ]);
    if (results[0].meta.changes !== 1) return c.json({ error: "Invalid or expired reset link" }, 400);
    const user = await first(db,
      "SELECT id, username, email, bio, avatar_url, email_verified, rating, review_count, sales_count, is_admin, is_verified, is_banned, warning_count, access_status, session_version FROM users WHERE id = ?1",
      row.user_id);
    return c.json({ success: true, user: shapeUser(user), token: await generateToken(c.env, user) });
  });

  // POST /api/auth/validate-reset-token
  auth.post("/validate-reset-token", async (c) => {
    const { token } = await readJson(c);
    if (!token || typeof token !== "string") return c.json({ valid: false }, 400);
    try {
      const row = await findAuthToken(c.env.DB, token, "password_reset", nowIso());
      return c.json({ valid: Boolean(row) });
    } catch {
      return c.json({ valid: false });
    }
  });

  // GET /api/auth/search-user?q= — username prefix search (wildcards escaped).
  auth.get("/search-user", requireAuth, async (c) => {
    const q = (c.req.query("q") || "").trim();
    if (q.length < 2) return c.json([]);
    const pattern = q.replace(/[\\%_]/g, (ch) => "\\" + ch) + "%";
    const rows = await all(c.env.DB,
      "SELECT id, username, avatar_url FROM users WHERE username LIKE ?1 ESCAPE '\\' AND id != ?2 AND deleted_at IS NULL LIMIT 5",
      pattern, c.get("userId"));
    return c.json(rows);
  });

  return auth;
}
