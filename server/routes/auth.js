import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import multer from "multer";
import path from "path";
import rateLimit from "express-rate-limit";
import { OAuth2Client } from "google-auth-library";
import pool from "../db.js";
import { generateToken, requireAuth } from "../middleware/auth.js";
import { sendVerificationEmail, sendPasswordResetEmail } from "../email.js";
import { uploadToR2, deleteFromStorage } from "../r2.js";
import { isDisposableEmail, DISPOSABLE_EMAIL_ERROR } from "../disposableEmail.js";

// Support both the Replit secret name and the conventional Railway/Heroku name.
// Read at call-time (not module load) so a newly-added env var takes effect
// without requiring a server restart.
function getGoogleClient() {
  const id = process.env.Google_OAuth_Client_ID || process.env.GOOGLE_CLIENT_ID;
  return id ? { client: new OAuth2Client(id), id } : null;
}

const ALLOWED_AVATAR_TYPES = new Set([
  "image/jpeg", "image/jpg", "image/png", "image/webp",
  "image/gif", "image/avif", "image/bmp",
]);

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    ALLOWED_AVATAR_TYPES.has(file.mimetype)
      ? cb(null, true)
      : cb(new Error("Unsupported image format. Please upload a JPG, PNG, WEBP, or GIF."));
  },
});

const router = Router();

// Rate limiters for sensitive auth endpoints
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,                   // 10 attempts per IP per window
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many login attempts. Please try again in 15 minutes." },
});

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,                    // 5 registrations per IP per hour
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many accounts created from this IP. Please try again later." },
});

// Google auth is both login AND registration in one hop, so it needs its own
// limiter — stricter than login but looser than register, since a user may
// legitimately retry several times if the popup fails on the first attempt.
const googleAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 15,                   // 15 attempts per IP per 15-minute window
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many Google sign-in attempts. Please wait 15 minutes and try again." },
});

// Hidden admin gate's Google sign-in — tighter than the normal Google
// limiter since this endpoint is a prime target for credential-stuffing /
// enumeration attempts against the admin panel.
const adminGoogleAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,                   // 10 attempts per IP per 15-minute window
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many admin sign-in attempts. Please wait 15 minutes and try again." },
});

const forgotPasswordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many password reset requests. Please try again later." },
});

// Deleting an account is irreversible and fans out into R2 deletes — cap
// attempts per IP so a scripted/compromised session can't hammer it.
const deleteAccountLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many account deletion attempts. Please try again later." },
});

function generateSecureToken() {
  return crypto.randomBytes(48).toString("hex");
}

// Shared by /register and /google — an active invite code grants VIP
// access immediately; anything else (missing/invalid code) lands on the
// default WAITLIST tier like a normal signup.
async function resolveAccessStatus(inviteCode) {
  if (!inviteCode || !inviteCode.trim()) return "WAITLIST";
  const inviteCheck = await pool.query(
    "SELECT id FROM invite_codes WHERE code = $1 AND is_active = true",
    [inviteCode.trim().toUpperCase()]
  );
  return inviteCheck.rows.length > 0 ? "VIP" : "WAITLIST";
}

// Derives a unique username from a Google display name / email local-part.
// Falls back to a random suffix on collision so signup never fails on this.
async function generateUniqueUsername(seed) {
  const base = (seed || "cosplayer")
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, "")
    .slice(0, 24) || "cosplayer";
  let candidate = base;
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await pool.query("SELECT id FROM users WHERE username = $1", [candidate]);
    if (existing.rows.length === 0) return candidate;
    candidate = `${base}${Math.floor(1000 + Math.random() * 9000)}`;
  }
  return `${base}${crypto.randomBytes(4).toString("hex")}`;
}

async function createAuthToken(userId, type, expiresInHours = 24) {
  const token = generateSecureToken();
  const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);
  await pool.query(
    "INSERT INTO auth_tokens (user_id, token, type, expires_at) VALUES ($1, $2, $3, $4)",
    [userId, token, type, expiresAt]
  );
  return token;
}

// POST /api/auth/register
// Everyone lands on the WAITLIST by default (see access_status default in
// schema.sql). Passing a valid, active `inviteCode` (from an /invite/:code
// link) grants VIP access — full app permissions — immediately on signup.
// An invalid/missing code is never an error here; the account is just
// created on the waitlist like any normal signup.
router.post("/register", registerLimiter, async (req, res) => {
  const { username, email, password, bio, inviteCode } = req.body;
  if (!username || !email || !password) {
    return res.status(400).json({ error: "Username, email and password are required" });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  }
  const normalisedEmail = email.trim().toLowerCase();
  if (isDisposableEmail(normalisedEmail)) {
    return res.status(400).json({ error: DISPOSABLE_EMAIL_ERROR });
  }
  try {
    const emailCheck = await pool.query(
      "SELECT id FROM users WHERE email = $1",
      [normalisedEmail]
    );
    if (emailCheck.rows.length > 0) {
      return res.status(409).json({ error: "email_taken" });
    }
    const usernameCheck = await pool.query(
      "SELECT id FROM users WHERE username = $1",
      [username]
    );
    if (usernameCheck.rows.length > 0) {
      return res.status(409).json({ error: "username_taken" });
    }

    const accessStatus = await resolveAccessStatus(inviteCode);

    const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const result = await pool.query(
      `INSERT INTO users (username, email, password_hash, bio, email_verified, access_status)
       VALUES ($1, $2, $3, $4, false, $5)
       RETURNING id, username, email, bio, avatar_url, rating, review_count, sales_count, email_verified, access_status, created_at`,
      [username, normalisedEmail, hashedPassword, bio || "", accessStatus]
    );
    const user = result.rows[0];

    // Send verification email. The link is delivered by email only — it is
    // never returned in the response, or the verification step would be
    // meaningless (anyone could "verify" an address they don't own).
    try {
      const token = await createAuthToken(user.id, "email_verification", 24);
      await sendVerificationEmail(normalisedEmail, token);
    } catch (emailErr) {
      console.error("Email send error (non-fatal):", emailErr.message);
    }

    const jwtToken = generateToken(user.id);
    res.status(201).json({ user, token: jwtToken });
  } catch (err) {
    if (err.code === "23505" && err.constraint && err.constraint.includes("email")) {
      return res.status(409).json({ error: "email_taken" });
    }
    if (err.code === "23505" && err.constraint && err.constraint.includes("username")) {
      return res.status(409).json({ error: "username_taken" });
    }
    console.error("Register error:", err);
    res.status(500).json({ error: "Registration failed" });
  }
});

// GET /api/auth/invite/:code — public check used by the /invite/:code
// landing route before it drops the visitor into the normal register form.
router.get("/invite/:code", async (req, res) => {
  const code = (req.params.code || "").trim().toUpperCase();
  if (!code) return res.json({ valid: false });
  try {
    const result = await pool.query(
      "SELECT id FROM invite_codes WHERE code = $1 AND is_active = true",
      [code]
    );
    res.json({ valid: result.rows.length > 0 });
  } catch (err) {
    console.error("Invite check error:", err);
    res.status(500).json({ valid: false });
  }
});

// POST /api/auth/google
// Google Identity Services on the frontend hands us a signed ID token
// ("credential") after the user picks a Google account — we verify it
// server-side (never trust an unverified token) and either:
//   1. find an existing user by google_id → sign them in
//   2. find an existing user by email (signed up with a password before)
//      → link this Google account to it so we never create a duplicate
//   3. create a brand-new account, same WAITLIST/VIP invite-code logic as
//      /register, with the email pre-verified (Google already confirmed it)
router.post("/google", googleAuthLimiter, async (req, res) => {
  // ── Step 1: check configuration ──────────────────────────────────────────
  const googleAuth = getGoogleClient();
  if (!googleAuth) {
    console.error("[google-auth] FAIL step=config — no client ID in env (Google_OAuth_Client_ID / GOOGLE_CLIENT_ID)");
    return res.status(503).json({ error: "Google sign-in is not configured" });
  }
  const { client: googleClient, id: GOOGLE_CLIENT_ID } = googleAuth;
  console.log(`[google-auth] step=config — client ID prefix: ${GOOGLE_CLIENT_ID.slice(0, 12)}...`);

  // ── Step 2: check credential presence ────────────────────────────────────
  const { credential, inviteCode } = req.body;
  if (!credential) {
    console.error("[google-auth] FAIL step=credential — no credential in request body");
    return res.status(400).json({ error: "Missing Google credential" });
  }
  console.log(`[google-auth] step=credential — received token (${credential.length} chars)`);

  // ── Step 3: verify the ID token with Google ───────────────────────────────
  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: GOOGLE_CLIENT_ID,
    });
    payload = ticket.getPayload();
    console.log(`[google-auth] step=verify — OK, email domain: ${payload?.email?.split("@")[1] ?? "unknown"}`);
  } catch (verifyErr) {
    // Surface the exact Google rejection reason — common causes:
    //   "Token used too late"  → server clock skew
    //   "Invalid audience"     → client ID mismatch between frontend and backend
    //   "Token is expired"     → credential was issued too long ago before this request arrived
    console.error(`[google-auth] FAIL step=verify — ${verifyErr.constructor?.name}: ${verifyErr.message}`);
    return res.status(401).json({
      error: "Google sign-in failed. Please try again.",
      // detail is safe to expose (no secrets), helpful for client-side debugging
      detail: verifyErr.message,
    });
  }

  if (!payload?.email) {
    console.error("[google-auth] FAIL step=payload — no email in Google token payload");
    return res.status(400).json({ error: "Google account has no email" });
  }
  // Step 4 links this Google account to any existing account with the same
  // email, so the email MUST be one Google has verified — otherwise someone
  // could attach an unverified address and take over that user's account.
  if (payload.email_verified !== true) {
    console.warn("[google-auth] FAIL step=payload — Google email not verified");
    return res.status(403).json({ error: "Please verify your email address with Google first." });
  }

  // ── Step 4: find / link / create the account ──────────────────────────────
  try {
    const googleId = payload.sub;
    const email    = payload.email.toLowerCase();
    const picture  = payload.picture || null;

    // 1. Already linked — sign in.
    let result = await pool.query("SELECT * FROM users WHERE google_id = $1", [googleId]);
    let user   = result.rows[0];
    if (user) console.log(`[google-auth] step=lookup — found by google_id`);

    // 2. Existing email/password account — link, don't duplicate, but ONLY
    //    when that account's owner already proved they control the email
    //    (email_verified) and it isn't linked to another Google account.
    //    Otherwise anyone could pre-register someone else's email with their
    //    own password (and get a 30-day session token) and wait for the real
    //    owner to sign in with Google into the attacker's account. A refused
    //    link leaves the existing account completely untouched.
    if (!user) {
      result = await pool.query("SELECT * FROM users WHERE email = $1", [email]);
      const existing = result.rows[0];
      if (existing) {
        if (existing.google_id && existing.google_id !== googleId) {
          console.warn(`[google-auth] FAIL step=link — email belongs to an account linked to a different Google identity (id=${existing.id})`);
          return res.status(409).json({ error: "This email is already linked to a different Google account." });
        }
        if (existing.email_verified !== true) {
          console.warn(`[google-auth] FAIL step=link — existing account's email is not verified; not linking (id=${existing.id})`);
          return res.status(409).json({
            error: "An account with this email already exists but its email address has not been verified. Sign in with your password and verify your email first, or reset your password.",
          });
        }
        if (existing.deleted_at) {
          console.warn(`[google-auth] FAIL step=access — account was deleted (id=${existing.id})`);
          return res.status(403).json({ error: "This account has been deleted." });
        }
        if (existing.is_banned) {
          console.warn(`[google-auth] FAIL step=access — account is banned (id=${existing.id})`);
          return res.status(403).json({ error: "This account has been suspended." });
        }
        console.log(`[google-auth] step=lookup — found verified account by email; linking google_id`);
        const updated = await pool.query(
          `UPDATE users SET google_id = $1, avatar_url = COALESCE(avatar_url, $2)
           WHERE id = $3 AND google_id IS NULL AND email_verified = true RETURNING *`,
          [googleId, picture, existing.id]
        );
        user = updated.rows[0];
        if (!user) {
          console.warn(`[google-auth] FAIL step=link — account changed during sign-in; not linking (id=${existing.id})`);
          return res.status(409).json({ error: "Account linking failed. Please try again." });
        }
      }
    }

    // 3. Brand-new account.
    if (!user) {
      const accessStatus = await resolveAccessStatus(inviteCode);
      const usernameSeed = payload.name || email.split("@")[0];
      const username     = await generateUniqueUsername(usernameSeed);
      console.log(`[google-auth] step=lookup — new user; access_status=${accessStatus}`);
      const inserted = await pool.query(
        `INSERT INTO users (username, email, password_hash, avatar_url, google_id, email_verified, access_status)
         VALUES ($1, $2, NULL, $3, $4, true, $5)
         RETURNING *`,
        [username, email, picture, googleId, accessStatus]
      );
      user = inserted.rows[0];
    }

    if (user.deleted_at) {
      console.warn(`[google-auth] FAIL step=access — account was deleted (id=${user.id})`);
      return res.status(403).json({ error: "This account has been deleted." });
    }
    if (user.is_banned) {
      console.warn(`[google-auth] FAIL step=access — account is banned (id=${user.id})`);
      return res.status(403).json({ error: "This account has been suspended." });
    }

    const jwtToken = generateToken(user.id);
    const { password_hash, ...safeUser } = user;
    console.log(`[google-auth] step=done — sign-in OK (id=${user.id}, access=${user.access_status})`);
    res.json({ user: safeUser, token: jwtToken });
  } catch (dbErr) {
    console.error(`[google-auth] FAIL step=db — ${dbErr.constructor?.name}: ${dbErr.message}`);
    res.status(500).json({ error: "Account lookup failed. Please try again." });
  }
});

// POST /api/auth/admin-google
// "Continue with Google" on the hidden admin gate (/secret-admin-gate).
// Uses the exact same Google Identity Services credential-verification
// flow as /api/auth/google, but with a hard server-side allowlist: only
// the one authorized admin Google account may ever succeed here. The
// frontend never makes this decision — it just relays whatever the
// backend returns — so there is no client-side bypass.
//
// The allowlisted email comes ONLY from ADMIN_GOOGLE_EMAIL. There is
// deliberately no fallback: if it is not set, admin sign-in is refused, so
// no admin account can be created or promoted by accident. Read at call
// time, like the Google client ID.
function getAdminAllowedEmail() {
  return (process.env.ADMIN_GOOGLE_EMAIL || "").trim().toLowerCase();
}
const ADMIN_SUB_SETTING_KEY = "admin_google_sub";

// An admin account may only ever be used through the admin Google sign-in
// (allowlisted email + pinned Google ID). Password login and password reset
// are refused for these accounts.
function isAdminAccount(user) {
  return Boolean(user && (user.is_admin === true || user.access_status === "ADMIN"));
}
const ADMIN_PASSWORD_REFUSED = "Admin accounts must sign in with Google.";

// The email above is the human-facing allowlist, but emails can be renamed
// or aliased on Google's side — the "sub" claim (payload.sub) is the
// account's permanent, immutable subject ID and is what we actually pin
// admin access to. Resolution order: an explicit ADMIN_GOOGLE_SUB env var
// always wins (lets an operator hard-pin or rotate it out-of-band);
// otherwise fall back to whatever sub was recorded in the DB the first
// time the allowlisted email ever signed in here.
async function getTrustedAdminSub() {
  if (process.env.ADMIN_GOOGLE_SUB) return process.env.ADMIN_GOOGLE_SUB;
  const result = await pool.query("SELECT value FROM app_settings WHERE key = $1", [ADMIN_SUB_SETTING_KEY]);
  return result.rows[0]?.value || null;
}

async function recordTrustedAdminSub(sub) {
  await pool.query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [ADMIN_SUB_SETTING_KEY, sub]
  );
}

router.post("/admin-google", adminGoogleAuthLimiter, async (req, res) => {
  // ── Step 1: check configuration ──────────────────────────────────────────
  const googleAuth = getGoogleClient();
  if (!googleAuth) {
    console.error("[admin-google-auth] FAIL step=config — no client ID in env (Google_OAuth_Client_ID / GOOGLE_CLIENT_ID)");
    return res.status(503).json({ error: "Google sign-in is not configured" });
  }
  const { client: googleClient, id: GOOGLE_CLIENT_ID } = googleAuth;
  const ADMIN_ALLOWED_EMAIL = getAdminAllowedEmail();
  if (!ADMIN_ALLOWED_EMAIL) {
    console.error("[admin-google-auth] FAIL step=config — ADMIN_GOOGLE_EMAIL is not set; admin sign-in is disabled");
    return res.status(503).json({ error: "Admin sign-in is not configured." });
  }

  // ── Step 2: check credential presence ────────────────────────────────────
  const { credential } = req.body;
  if (!credential) {
    console.error("[admin-google-auth] FAIL step=credential — no credential in request body");
    return res.status(400).json({ error: "Missing Google credential" });
  }

  // ── Step 3: verify the ID token with Google ───────────────────────────────
  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: GOOGLE_CLIENT_ID,
    });
    payload = ticket.getPayload();
  } catch (verifyErr) {
    console.error(`[admin-google-auth] FAIL step=verify — ${verifyErr.constructor?.name}: ${verifyErr.message}`);
    return res.status(401).json({
      error: "Google sign-in failed. Please try again.",
      detail: verifyErr.message,
    });
  }

  if (!payload?.email) {
    console.error("[admin-google-auth] FAIL step=payload — no email in Google token payload");
    return res.status(400).json({ error: "Google account has no email" });
  }
  if (payload.email_verified !== true) {
    console.warn("[admin-google-auth] FAIL step=payload — Google email not verified");
    return res.status(403).json({ error: "You are not authorized to access the admin panel." });
  }

  const email = payload.email.toLowerCase();
  const sub   = payload.sub;

  // ── Step 4: server-side authorization — the ONLY checks that matter. ─────
  // Never trust the frontend to enforce this. Two independent checks:
  //   a) email must match the allowlisted admin email
  //   b) sub (Google's permanent, immutable subject ID) must match the
  //      trusted sub — pinned on first successful login, or forced via
  //      ADMIN_GOOGLE_SUB. The email alone isn't enough: Google lets an
  //      account rename its email or use aliases, so pinning to the sub
  //      is what actually prevents a renamed/aliased account (or a
  //      never-should-have-matched account after some future email churn)
  //      from silently inheriting admin access.
  // Both failures return the same generic message so neither leaks which
  // check tripped or what value would have passed.
  if (email !== ADMIN_ALLOWED_EMAIL) {
    console.warn(`[admin-google-auth] FAIL step=allowlist — unauthorized Google account attempted admin login (email domain: ${email.split("@")[1] ?? "unknown"})`);
    return res.status(403).json({ error: "You are not authorized to access the admin panel." });
  }

  try {
    const trustedSub = await getTrustedAdminSub();
    if (trustedSub) {
      if (sub !== trustedSub) {
        console.warn(`[admin-google-auth] FAIL step=sub-check — allowlisted email presented an unrecognized Google subject ID (possible account change/alias)`);
        return res.status(403).json({ error: "You are not authorized to access the admin panel." });
      }
    } else {
      // First-ever successful admin login: pin this account's sub so all
      // future logins are checked against it, not just the email.
      await recordTrustedAdminSub(sub);
      console.log(`[admin-google-auth] step=sub-check — no trusted sub on record yet; pinned current Google account's sub as the admin identity`);
    }
  } catch (subErr) {
    console.error(`[admin-google-auth] FAIL step=sub-check — ${subErr.constructor?.name}: ${subErr.message}`);
    return res.status(500).json({ error: "Admin sign-in failed. Please try again." });
  }

  // ── Step 5: find / upsert the admin account, then sign a normal session ──
  try {
    const googleId = sub;
    const picture  = payload.picture || null;

    // Only two outcomes are allowed: an account ALREADY linked to this exact
    // Google identity, or a brand-new account. An existing account found only
    // by email is never promoted: it may have been registered by someone else
    // (with their own password and a still-valid session token) before the
    // real admin ever signed in. Such an account is left untouched.
    let result = await pool.query("SELECT * FROM users WHERE google_id = $1", [googleId]);
    let user   = result.rows[0];

    if (!user) {
      const byEmail = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
      if (byEmail.rows.length > 0) {
        console.warn(`[admin-google-auth] FAIL step=account — an account with the admin email exists but is not linked to the authorized Google identity (id=${byEmail.rows[0].id}); refusing to promote it`);
        return res.status(409).json({
          error: "An account with this email already exists and was not created with this Google account, so it cannot be made an admin. It must be removed or changed by hand first.",
        });
      }
    } else if ((user.email || "").toLowerCase() !== email) {
      console.warn(`[admin-google-auth] FAIL step=account — Google identity is linked to an account with a different email (id=${user.id}); refusing to promote it`);
      return res.status(409).json({ error: "This Google account is linked to a different Cosmeo account and cannot be made an admin." });
    }

    // Deleted or banned accounts are refused BEFORE anything is changed.
    if (user?.deleted_at) {
      console.warn(`[admin-google-auth] FAIL step=access — admin account was deleted (id=${user.id})`);
      return res.status(403).json({ error: "This account has been deleted." });
    }
    if (user?.is_banned) {
      console.warn(`[admin-google-auth] FAIL step=access — admin account is banned (id=${user.id})`);
      return res.status(403).json({ error: "This account has been suspended." });
    }

    if (user) {
      // Same Google identity, all admin checks passed: make sure it is (still)
      // flagged as admin. Any password is removed — admin accounts sign in
      // only through this Google flow.
      const updated = await pool.query(
        `UPDATE users
         SET avatar_url = COALESCE(avatar_url, $1), email_verified = true,
             is_admin = true, access_status = 'ADMIN', password_hash = NULL
         WHERE id = $2 AND google_id = $3 RETURNING *`,
        [picture, user.id, googleId]
      );
      user = updated.rows[0];
      if (!user) {
        console.error("[admin-google-auth] FAIL step=account — account changed during sign-in; refusing");
        return res.status(409).json({ error: "Admin sign-in failed. Please try again." });
      }
    } else {
      const usernameSeed = payload.name || email.split("@")[0];
      const username = await generateUniqueUsername(usernameSeed);
      const inserted = await pool.query(
        `INSERT INTO users (username, email, password_hash, avatar_url, google_id, email_verified, is_admin, access_status)
         VALUES ($1, $2, NULL, $3, $4, true, true, 'ADMIN')
         RETURNING *`,
        [username, email, picture, googleId]
      );
      user = inserted.rows[0];
    }

    const jwtToken = generateToken(user.id);
    const { password_hash, ...safeUser } = user;
    // Audit log — success. Never logs the credential/JWT, only identifying
    // info useful for reviewing admin access after the fact.
    console.log(`[admin-google-auth] SUCCESS admin login — user_id=${user.id} email=${email} ip=${req.ip}`);
    res.json({ user: safeUser, token: jwtToken });
  } catch (dbErr) {
    console.error(`[admin-google-auth] FAIL step=db — ${dbErr.constructor?.name}: ${dbErr.message}`);
    res.status(500).json({ error: "Admin sign-in failed. Please try again." });
  }
});

const BCRYPT_ROUNDS = 10; // cost 10 ≈ 100 ms; cost 12 (old default) ≈ 400–2000 ms on shared CPU

// POST /api/auth/login
router.post("/login", loginLimiter, async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }
  try {
    const t0 = Date.now();

    const result = await pool.query(
      "SELECT * FROM users WHERE email = $1",
      [email.toLowerCase()]
    );
    console.log(`[login] DB query: ${Date.now() - t0}ms`);

    const user = result.rows[0];
    if (!user) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    // Checked before the password_hash branch below — a deleted account's
    // password_hash is also nulled out during deletion, and without this
    // check first the user would see the misleading "uses Google sign-in"
    // message instead of the real reason they can't log in.
    if (user.deleted_at) {
      return res.status(403).json({ error: "This account has been deleted." });
    }
    if (!user.password_hash) {
      return res.status(401).json({ error: "This account uses Google sign-in. Continue with Google to log in." });
    }

    const rounds = bcrypt.getRounds(user.password_hash);
    console.log(`[login] bcrypt rounds in stored hash: ${rounds}`);
    const t1 = Date.now();

    const valid = await bcrypt.compare(password, user.password_hash);
    console.log(`[login] bcrypt.compare: ${Date.now() - t1}ms | valid: ${valid}`);

    if (!valid) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    // Checked only after the password is verified, so this response can't be
    // used to probe which emails belong to suspended accounts.
    if (user.is_banned) {
      return res.status(403).json({ error: "This account has been suspended." });
    }
    // Admin accounts never sign in with a password, even a correct one: that
    // would skip the allowlisted-email and pinned-Google-ID checks.
    if (isAdminAccount(user)) {
      console.warn(`[login] refused password login for an admin account (id=${user.id})`);
      return res.status(403).json({ error: ADMIN_PASSWORD_REFUSED });
    }
    const token = generateToken(user.id);
    const { password_hash, ...safeUser } = user;
    res.json({ user: safeUser, token });
    console.log(`[login] total: ${Date.now() - t0}ms`);

    // Fire-and-forget: upgrade hashes stored at a higher cost factor so
    // subsequent logins are fast without blocking this response.
    if (rounds > BCRYPT_ROUNDS) {
      console.log(`[login] upgrading hash from rounds ${rounds} → ${BCRYPT_ROUNDS}`);
      bcrypt.hash(password, BCRYPT_ROUNDS)
        .then(newHash => pool.query(
          "UPDATE users SET password_hash = $1 WHERE id = $2",
          [newHash, user.id]
        ))
        .then(() => console.log(`[login] hash upgraded for user ${user.id}`))
        .catch(err => console.error("Hash upgrade error:", err.message));
    }
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Login failed" });
  }
});

// GET /api/auth/me
router.get("/me", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, username, email, bio, avatar_url, rating, review_count, sales_count, balance, email_verified, created_at, location,
              is_admin, is_verified, is_banned, warning_count, access_status, deleted_at
       FROM users WHERE id = $1`,
      [req.userId]
    );
    if (!result.rows[0]) return res.status(404).json({ error: "User not found" });
    // A still-valid JWT for a self-deleted account (tokens live up to 30
    // days) must not resolve to a session — AuthContext's fetchMe() clears
    // the stored token on any non-2xx from this route, which is exactly
    // what we want here: it logs the client out on next load/focus refresh.
    if (result.rows[0].deleted_at) {
      return res.status(401).json({ error: "account_deleted" });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error("Me error:", err);
    res.status(500).json({ error: "Failed to fetch user" });
  }
});

// POST /api/auth/avatar
router.post("/avatar", requireAuth, (req, res, next) => {
  // Run multer manually so format/size errors return JSON instead of a 500.
  avatarUpload.single("avatar")(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    next();
  });
}, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  try {
    const ext  = path.extname(req.file.originalname).toLowerCase() || ".jpg";
    const key  = `avatars/${req.userId}-${Date.now()}${ext}`;
    const url  = await uploadToR2(req.file.buffer, key, req.file.mimetype);
    await pool.query("UPDATE users SET avatar_url = $1 WHERE id = $2", [url, req.userId]);
    res.json({ avatar_url: url });
  } catch (err) {
    console.error("Avatar upload error:", err.message);
    res.status(500).json({ error: "Avatar upload failed" });
  }
});

// PATCH /api/auth/me
router.patch("/me", requireAuth, async (req, res) => {
  const { username, bio, location } = req.body;
  try {
    // Validate + uniqueness-check username if provided
    if (username !== undefined) {
      const trimmed = (username || "").trim();
      if (trimmed.length < 2) {
        return res.status(400).json({ error: "Username must be at least 2 characters" });
      }
      if (trimmed.length > 30) {
        return res.status(400).json({ error: "Username must be 30 characters or fewer" });
      }
      if (!/^[a-zA-Z0-9_.]+$/.test(trimmed)) {
        return res.status(400).json({ error: "Username may only contain letters, numbers, underscores, and dots" });
      }
      const conflict = await pool.query(
        "SELECT id FROM users WHERE username = $1 AND id != $2",
        [trimmed, req.userId]
      );
      if (conflict.rows.length > 0) {
        return res.status(409).json({ error: "That username is already taken" });
      }
    }

    // Build a dynamic SET clause — only update fields that were actually sent
    const fields = [];
    const values = [];
    let idx = 1;

    if (username !== undefined) {
      fields.push(`username = $${idx++}`);
      values.push(username.trim());
    }
    if (bio !== undefined) {
      fields.push(`bio = $${idx++}`);
      values.push(bio);
    }
    if (location !== undefined) {
      fields.push(`location = $${idx++}`);
      values.push(location || null);
    }

    if (fields.length === 0) {
      return res.status(400).json({ error: "No fields to update" });
    }

    values.push(req.userId);
    const result = await pool.query(
      `UPDATE users SET ${fields.join(", ")} WHERE id = $${idx}
       RETURNING id, username, email, bio, avatar_url, rating, review_count,
                 sales_count, balance, email_verified, created_at, location,
                 is_admin, is_verified, is_banned, warning_count, access_status`,
      values
    );
    res.json(result.rows[0]);
  } catch (err) {
    console.error("Update me error:", err);
    res.status(500).json({ error: "Failed to update profile" });
  }
});

// POST /api/auth/delete-account
//
// Self-service, permanent account deletion. Uses a soft-delete/anonymize
// strategy rather than a hard DELETE of the users row:
//   - keeps `messages`/`conversations`/`reviews` referencing this user intact
//     for the OTHER party (a hard delete would cascade and destroy their
//     conversation history too — see schema.sql FK ON DELETE CASCADE)
//   - profile fields (username/email/avatar/bio/location) are scrubbed so
//     the account is no longer personally identifiable
//   - listings are deactivated (not dropped) so order/review history that
//     points at listing_id stays valid; their images ARE removed from R2
//     and from listing_images so no broken image references remain
//   - waitlist entry (if any) and VIP/beta access are revoked
// Never trusts a user id from the request body — always req.userId from the
// verified JWT (requireAuth).
router.post("/delete-account", requireAuth, deleteAccountLimiter, async (req, res) => {
  const { confirmation, adminConfirmation } = req.body || {};
  if (confirmation !== "DELETE") {
    return res.status(400).json({ error: "Type DELETE to confirm account deletion." });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const userResult = await client.query(
      "SELECT id, email, username, is_admin, access_status, deleted_at FROM users WHERE id = $1 FOR UPDATE",
      [req.userId]
    );
    const user = userResult.rows[0];
    if (!user) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "User not found" });
    }
    if (user.deleted_at) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "This account has already been deleted." });
    }

    // Extra confirmation step for admin accounts — typing DELETE alone is
    // not enough to nuke an admin account by mistake; the caller must also
    // type the account's own email exactly.
    const isAdminAccount = user.is_admin || user.access_status === "ADMIN";
    if (isAdminAccount && adminConfirmation?.trim().toLowerCase() !== user.email.toLowerCase()) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        error: "admin_confirmation_required",
        message: "This is an admin account. Type its email address to confirm deletion.",
      });
    }

    // Gather every image URL across all of this user's listings (active or
    // already-deactivated — the old single-listing delete route never
    // cleaned up R2, so leftovers can exist there too) before anything else
    // is deleted, since deleting the listing_images rows loses the URLs.
    const imagesResult = await client.query(
      `SELECT li.image_url FROM listing_images li
       JOIN listings l ON l.id = li.listing_id
       WHERE l.seller_id = $1`,
      [user.id]
    );
    const imageUrls = imagesResult.rows.map(r => r.image_url);

    const listingsResult = await client.query(
      `UPDATE listings SET is_active = false, status = 'deleted'
       WHERE seller_id = $1 AND status <> 'deleted'
       RETURNING id`,
      [user.id]
    );

    await client.query(
      `DELETE FROM listing_images WHERE listing_id IN (SELECT id FROM listings WHERE seller_id = $1)`,
      [user.id]
    );

    const waitlistResult = await client.query(
      "DELETE FROM waitlist WHERE email = $1 RETURNING id",
      [user.email.toLowerCase()]
    );

    // Anonymize the profile in place. email/username are rewritten to a
    // unique tombstone (not left NULL) since both columns are UNIQUE NOT
    // NULL — this also frees the original email/username for reuse.
    // access_status/is_admin are reset so VIP/beta/admin access is fully
    // revoked; password_hash/google_id are cleared so no login method works.
    await client.query(
      `UPDATE users SET
         username = $1,
         email = $2,
         password_hash = NULL,
         google_id = NULL,
         bio = '',
         avatar_url = NULL,
         location = NULL,
         is_admin = false,
         access_status = 'WAITLIST',
         deleted_at = NOW()
       WHERE id = $3`,
      [`deleted_user_${user.id}`, `deleted-${user.id}@removed.invalid`, user.id]
    );

    await client.query(
      `INSERT INTO account_deletion_log
         (user_id, email, username, was_admin, listings_removed, images_removed, waitlist_removed)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        user.id, user.email, user.username, isAdminAccount,
        listingsResult.rows.length, imageUrls.length, waitlistResult.rows.length,
      ]
    );

    await client.query("COMMIT");

    // Audit log — after commit, so it only fires once the deletion is durable.
    console.log(
      `[account-deletion] user_id=${user.id} email=${user.email} username=${user.username} ` +
      `was_admin=${isAdminAccount} deleted_at=${new Date().toISOString()} ` +
      `listings_removed=${listingsResult.rows.length} images_removed=${imageUrls.length} ` +
      `waitlist_removed=${waitlistResult.rows.length} ip=${req.ip}`
    );

    // Best-effort R2/disk cleanup — fire after commit so a storage hiccup
    // never rolls back (or blocks) the actual account deletion. Each call
    // already swallows its own errors (see deleteFromStorage in r2.js).
    Promise.allSettled(imageUrls.map(url => deleteFromStorage(url))).then(() => {
      console.log(`[account-deletion] storage cleanup done for user_id=${user.id} (${imageUrls.length} image(s))`);
    });

    res.json({ success: true });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Delete account error:", err);
    res.status(500).json({ error: "Account deletion failed. Please try again." });
  } finally {
    client.release();
  }
});

// POST /api/auth/resend-verification
router.post("/resend-verification", requireAuth, async (req, res) => {
  try {
    const userResult = await pool.query(
      "SELECT email, email_verified FROM users WHERE id = $1",
      [req.userId]
    );
    const user = userResult.rows[0];
    if (!user) return res.status(404).json({ error: "User not found" });
    if (user.email_verified) return res.status(400).json({ error: "Email already verified" });

    // Invalidate old tokens
    await pool.query(
      "UPDATE auth_tokens SET used_at = NOW() WHERE user_id = $1 AND type = 'email_verification' AND used_at IS NULL",
      [req.userId]
    );

    const token = await createAuthToken(req.userId, "email_verification", 24);
    try {
      await sendVerificationEmail(user.email, token);
    } catch (emailErr) {
      console.error("Email send error:", emailErr.message);
    }
    res.json({ success: true });
  } catch (err) {
    console.error("Resend verification error:", err);
    res.status(500).json({ error: "Failed to send verification email" });
  }
});

// POST /api/auth/verify-email
router.post("/verify-email", async (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ error: "Token required" });
  try {
    const result = await pool.query(
      `SELECT at.*, u.email FROM auth_tokens at
       JOIN users u ON u.id = at.user_id
       WHERE at.token = $1 AND at.type = 'email_verification' AND at.used_at IS NULL AND at.expires_at > NOW()`,
      [token]
    );
    const row = result.rows[0];
    if (!row) return res.status(400).json({ error: "Invalid or expired verification link" });

    await pool.query("UPDATE users SET email_verified = true WHERE id = $1", [row.user_id]);
    await pool.query("UPDATE auth_tokens SET used_at = NOW() WHERE id = $1", [row.id]);

    // Generate a fresh JWT so user is logged in after verifying
    const jwtToken = generateToken(row.user_id);
    const userResult = await pool.query(
      "SELECT id, username, email, bio, avatar_url, email_verified, rating, review_count, sales_count, is_admin, is_verified, is_banned, warning_count, access_status FROM users WHERE id = $1",
      [row.user_id]
    );
    res.json({ success: true, user: userResult.rows[0], token: jwtToken });
  } catch (err) {
    console.error("Verify email error:", err);
    res.status(500).json({ error: "Verification failed" });
  }
});

// POST /api/auth/forgot-password
router.post("/forgot-password", forgotPasswordLimiter, async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: "Email required" });
  // Always respond success to prevent email enumeration
  try {
    const result = await pool.query("SELECT id, is_admin, access_status FROM users WHERE email = $1", [email.toLowerCase()]);
    const user = result.rows[0];
    // Admin accounts have no password and must not get one: no reset email is
    // sent, but the response stays identical (no account enumeration).
    if (user && isAdminAccount(user)) {
      console.warn(`[forgot-password] no reset email sent: admin account (id=${user.id})`);
    } else if (user) {
      // Invalidate old reset tokens
      await pool.query(
        "UPDATE auth_tokens SET used_at = NOW() WHERE user_id = $1 AND type = 'password_reset' AND used_at IS NULL",
        [user.id]
      );
      const token = await createAuthToken(user.id, "password_reset", 1);
      try {
        // The reset link is ONLY ever delivered by email. It must never be
        // returned in the response — anyone can call this endpoint with any
        // address, so returning the link would hand them that account.
        // (Without RESEND_API_KEY, email.js prints the email to the server
        // console instead, which is enough for local development.)
        await sendPasswordResetEmail(email.toLowerCase(), token);
      } catch (emailErr) {
        console.error("Email send error:", emailErr.message);
      }
    }
    // Identical response whether or not the account exists (no enumeration).
    res.json({ success: true });
  } catch (err) {
    console.error("Forgot password error:", err);
    res.status(500).json({ error: "Failed to process request" });
  }
});

// POST /api/auth/reset-password
router.post("/reset-password", async (req, res) => {
  const { token, password } = req.body;
  if (!token || !password) return res.status(400).json({ error: "Token and password required" });
  if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
  try {
    const result = await pool.query(
      `SELECT * FROM auth_tokens
       WHERE token = $1 AND type = 'password_reset' AND used_at IS NULL AND expires_at > NOW()`,
      [token]
    );
    const row = result.rows[0];
    if (!row) return res.status(400).json({ error: "Invalid or expired reset link" });

    // Never give an admin account a password (covers reset tokens issued
    // before this rule existed, or by any other path).
    const target = await pool.query("SELECT is_admin, access_status FROM users WHERE id = $1", [row.user_id]);
    if (isAdminAccount(target.rows[0])) {
      console.warn(`[reset-password] refused: admin account (id=${row.user_id})`);
      return res.status(403).json({ error: ADMIN_PASSWORD_REFUSED });
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [hashedPassword, row.user_id]);
    await pool.query("UPDATE auth_tokens SET used_at = NOW() WHERE id = $1", [row.id]);

    // Auto-login after reset
    const jwtToken = generateToken(row.user_id);
    const userResult = await pool.query(
      "SELECT id, username, email, bio, avatar_url, email_verified, rating, review_count, sales_count, is_admin, is_verified, is_banned, warning_count, access_status FROM users WHERE id = $1",
      [row.user_id]
    );
    res.json({ success: true, user: userResult.rows[0], token: jwtToken });
  } catch (err) {
    console.error("Reset password error:", err);
    res.status(500).json({ error: "Password reset failed" });
  }
});

// POST /api/auth/validate-reset-token  (check if token is valid before showing form)
router.post("/validate-reset-token", async (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ valid: false });
  try {
    const result = await pool.query(
      "SELECT id FROM auth_tokens WHERE token = $1 AND type = 'password_reset' AND used_at IS NULL AND expires_at > NOW()",
      [token]
    );
    res.json({ valid: result.rows.length > 0 });
  } catch {
    res.json({ valid: false });
  }
});

// GET /api/auth/search-user?q=username — find a user by username prefix (for buyer search)
router.get("/search-user", requireAuth, async (req, res) => {
  const { q } = req.query;
  if (!q || q.trim().length < 2) return res.json([]);
  try {
    const result = await pool.query(
      `SELECT id, username, avatar_url FROM users
       WHERE username ILIKE $1 AND id != $2
       LIMIT 5`,
      [`${q.trim()}%`, req.userId]
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Search user error:", err);
    res.status(500).json({ error: "Search failed" });
  }
});

export default router;
