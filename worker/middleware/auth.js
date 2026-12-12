// Access-control middleware.
//
// Every authenticated request goes through loadSession(): the JWT must verify
// AND its session version ("sv") must equal users.session_version, so a
// password reset, account deletion or admin logout revokes older tokens.
// requireAdmin additionally needs an admin-scoped token (issued only by the
// admin gate, 8 hours) and re-checks the full admin definition in D1 on
// every request.
import { verifyToken, hashToken } from "../lib/tokens.js";
import { ConfigError } from "../lib/env.js";
import { bool, first } from "../lib/db.js";
import { isFullAdmin } from "../lib/adminAuth.js";

const SESSION_COLUMNS =
  "id, session_version, deleted_at, is_banned, access_status, is_admin, email_verified, password_hash";

// Returns { missing } | { invalid } | { userId, scope, user }.
// A missing production secret (ConfigError) propagates to the error handler.
async function loadSession(c) {
  const header = c.req.header("Authorization") || "";
  if (!header.startsWith("Bearer ")) return { missing: true };
  let payload;
  try {
    payload = await verifyToken(c.env, header.slice(7));
  } catch (err) {
    if (err instanceof ConfigError) throw err;
    return { invalid: true };
  }
  if (!Number.isInteger(payload?.userId) || !Number.isInteger(payload?.sv)) return { invalid: true };
  if (!Number.isInteger(payload.exp)) return { invalid: true };
  if (payload.scope !== "user" && payload.scope !== "admin") return { invalid: true };
  // One query: the account, and whether this exact token was logged out.
  const tokenHash = await hashToken(header.slice(7));
  const user = await first(
    c.env.DB,
    `SELECT ${SESSION_COLUMNS}, EXISTS (SELECT 1 FROM revoked_sessions WHERE token_hash = ?2) AS revoked FROM users WHERE id = ?1`,
    payload.userId,
    tokenHash
  );
  if (!user || user.session_version !== payload.sv || bool(user.revoked)) return { invalid: true };
  return { userId: user.id, scope: payload.scope, user, tokenHash, exp: payload.exp };
}

export async function requireAuth(c, next) {
  const s = await loadSession(c);
  if (s.missing) return c.json({ error: "Unauthorized" }, 401);
  if (s.invalid) return c.json({ error: "Invalid or expired token" }, 401);
  if (s.user.deleted_at) return c.json({ error: "account_deleted" }, 401);
  c.set("userId", s.userId);
  c.set("sessionScope", s.scope);
  c.set("sessionUser", s.user);
  c.set("session", { tokenHash: s.tokenHash, exp: s.exp }); // for POST /api/auth/logout
  await next();
}

// Logged in AND full access (VIP/ADMIN, or anyone once PUBLIC_LAUNCH=true),
// not banned. For /api/auth routes that would otherwise let waitlisted
// accounts use photo storage or search members (avatar, cover, user search).
export async function requireFullAccess(c, next) {
  const s = await loadSession(c);
  if (s.missing) return c.json({ error: "Unauthorized" }, 401);
  if (s.invalid) return c.json({ error: "Invalid or expired token" }, 401);
  const refusal = fullAccessRefusal(c, s.user);
  if (refusal) return refusal;
  c.set("userId", s.userId);
  c.set("sessionScope", s.scope);
  c.set("sessionUser", s.user);
  await next();
}

// True when the signed-in account meets the full admin definition
// (lib/adminAuth.js), whatever the token scope. Lets admins SEE things
// members can't (a hidden listing, a banned seller's listing); admin ACTIONS
// still go only through /api/admin and requireAdmin.
export const viewerIsAdmin = (c) => {
  // Admin powers only in a session opened through the admin gate (an admin's
  // ordinary member login is just a member), and only while still a full admin.
  if (c.get("sessionScope") !== "admin") return false;
  const u = c.get("sessionUser");
  return Boolean(u && isFullAdmin(u));
};

// Admin-scoped token + full admin status, re-read from D1 on every request.
export async function requireAdmin(c, next) {
  const s = await loadSession(c);
  if (s.missing) return c.json({ error: "Unauthorized" }, 401);
  if (s.invalid) return c.json({ error: "Invalid or expired token" }, 401);
  if (s.scope !== "admin" || !isFullAdmin(s.user)) return c.json({ error: "Forbidden" }, 403);
  c.set("userId", s.userId);
  c.set("sessionScope", s.scope);
  await next();
}

// Invite-only beta gate: only VIP/ADMIN accounts may use the real app APIs.
// PUBLIC_LAUNCH=true lifts the waitlist part of the gate for everyone.
function fullAccessRefusal(c, user) {
  if (user.deleted_at) return c.json({ error: "account_deleted" }, 401);
  if (bool(user.is_banned)) return c.json({ error: "account_suspended" }, 403);
  if (c.env.PUBLIC_LAUNCH === "true") return null;
  if (user.access_status === "VIP" || user.access_status === "ADMIN") return null;
  return c.json({ error: "waitlist_pending" }, 403);
}

// Every /api route except these prefixes needs a login AND full access.
// /api/admin is NOT public: it passes this gate and then requireAdmin.
// /api/payments/callback is called by the bank (no login); its signature is checked instead.
export const PUBLIC_API_PREFIXES = ["/api/auth", "/api/waitlist", "/api/health", "/api/config", "/api/media", "/api/payments/callback"];

// Every refusal is returned directly from this function (never lost in a
// nested next()).
export async function apiGate(c, next) {
  const path = c.req.path;
  if (PUBLIC_API_PREFIXES.some((p) => path === p || path.startsWith(p + "/"))) return next();
  const s = await loadSession(c);
  if (s.missing) return c.json({ error: "Unauthorized" }, 401);
  if (s.invalid) return c.json({ error: "Invalid or expired token" }, 401);
  const refusal = fullAccessRefusal(c, s.user);
  if (refusal) return refusal;
  c.set("userId", s.userId);
  c.set("sessionScope", s.scope);
  c.set("sessionUser", s.user);
  await next();
}
