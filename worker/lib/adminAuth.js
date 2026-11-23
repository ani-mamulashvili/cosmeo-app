// The ONE definition of "admin", plus the admin sign-in audit log.
//
// An account is an admin only when ALL of these hold, read fresh from D1:
//   is_admin = 1, access_status = 'ADMIN', email verified, not deleted,
//   not banned, and it has a password (admin sign-in is password-only).
// Admins are designated by hand (see scripts/bootstrap-admin.mjs); nothing in
// the API can set is_admin or access_status = 'ADMIN'.
import { bool } from "./db.js";
import { clientIp } from "./rateLimit.js";

// Returns null when the row is a full admin, otherwise a short reason code
// (for the audit log only — never shown to the client).
export function adminRefusalReason(user) {
  if (!user) return "no_account";
  if (user.deleted_at) return "deleted";
  if (!user.password_hash) return "no_password";
  if (!bool(user.is_admin) || user.access_status !== "ADMIN") return "not_admin";
  if (bool(user.is_banned)) return "banned";
  if (!bool(user.email_verified)) return "unverified";
  return null;
}

export const isFullAdmin = (user) => adminRefusalReason(user) === null;

const cap = (v, n) => (typeof v === "string" && v ? v.slice(0, n) : null);

// Writes one admin_auth_log row. Never throws (logging must not break sign-in)
// and never records passwords or tokens.
export async function logAdminAuth(c, { event, userId = null, email = null, reason = null }) {
  try {
    await c.env.DB.prepare(
      "INSERT INTO admin_auth_log (event, user_id, email, reason, ip, user_agent) VALUES (?1, ?2, ?3, ?4, ?5, ?6)"
    ).bind(
      event,
      Number.isInteger(userId) ? userId : null,
      cap(typeof email === "string" ? email.trim().toLowerCase() : null, 255),
      cap(reason, 50),
      cap(clientIp(c), 64),
      cap(c.req.header("User-Agent") || null, 300)
    ).run();
  } catch {
    console.error("[admin-auth-log] could not write audit log entry");
  }
  console.log(`[admin-auth] ${event}${reason ? ` reason=${reason}` : ""}${Number.isInteger(userId) ? ` user_id=${userId}` : ""}`);
}
