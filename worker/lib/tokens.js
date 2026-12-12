// Login tokens (JWT, HS256) and random one-time tokens.
import { sign, verify } from "hono/jwt";
import { isDev, ConfigError } from "./env.js";

const SESSION_SECONDS = 30 * 24 * 60 * 60;
export const ADMIN_SESSION_SECONDS = 8 * 60 * 60;
const MIN_PRODUCTION_SECRET_LENGTH = 32;

let devSecret = null;

export function randomHex(bytes) {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Production fails closed: no JWT_SECRET (or a short one) → ConfigError → 500.
// Local development without a secret gets a random per-isolate secret, so
// sessions simply reset when the Worker restarts.
export function getJwtSecret(env) {
  const secret = (env?.JWT_SECRET || "").trim();
  if (secret) {
    if (!isDev(env) && secret.length < MIN_PRODUCTION_SECRET_LENGTH) {
      throw new ConfigError("JWT_SECRET is too short");
    }
    return secret;
  }
  if (!isDev(env)) throw new ConfigError("JWT_SECRET is not set");
  if (!devSecret) {
    devSecret = randomHex(48);
    console.warn("[auth] JWT_SECRET is not set — using a random development secret (sessions reset when the Worker restarts).");
  }
  return devSecret;
}

// A login token carries the user's session_version ("sv") and a scope.
// "admin" tokens are issued only by the admin gate and expire after 8 hours;
// only they grant access to /api/admin. Bumping users.session_version
// revokes every older token of that user.
export async function generateToken(env, user, scope = "user") {
  if (!Number.isInteger(user?.id) || !Number.isInteger(user?.session_version)) {
    throw new Error("generateToken needs a user row with id and session_version");
  }
  const now = Math.floor(Date.now() / 1000);
  const lifetime = scope === "admin" ? ADMIN_SESSION_SECONDS : SESSION_SECONDS;
  return sign(
    // jti: a random id, so two logins in the same second still get different
    // tokens (logging out one device must not log out the other).
    { userId: user.id, sv: user.session_version, scope: scope === "admin" ? "admin" : "user", iat: now, exp: now + lifetime, jti: randomHex(12) },
    getJwtSecret(env),
    "HS256"
  );
}

// One-time tokens (email verification, password reset) are stored only as
// their SHA-256 hash; the raw token exists only in the email link.
export async function hashToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(token)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Returns the payload, or throws (expired / invalid signature / wrong algorithm).
// ConfigError (missing secret) is thrown before any verification.
export async function verifyToken(env, token) {
  const secret = getJwtSecret(env);
  return verify(token, secret, "HS256");
}
