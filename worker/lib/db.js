// D1 helpers and row shaping.
//
// D1 (SQLite) stores booleans as 0/1, money as REAL and timestamps as UTC
// ISO-8601 text. These helpers convert rows back to the shapes the frontend
// already expects from the old PostgreSQL API.

export const nowIso = () => new Date().toISOString();

// SQLite/D1 booleans come back as 0/1.
export const bool = (v) => v === true || v === 1 || v === "1";

const USER_BOOLEAN_FIELDS = ["email_verified", "is_admin", "is_verified", "is_banned", "message_emails"];

const round2 = (n) => Math.round(Number(n) * 100) / 100;

// Shapes a users row for an API response: password hash and session version
// removed, booleans as true/false, money rounded to 2 decimals. Only fields
// present are touched.
export function shapeUser(row) {
  if (!row) return row;
  const { password_hash: _omitHash, session_version: _omitSv, google_id: _omitGoogle, ...user } = row;
  for (const key of USER_BOOLEAN_FIELDS) if (key in user) user[key] = bool(user[key]);
  if (user.balance !== undefined && user.balance !== null) user.balance = round2(user.balance);
  return user;
}

// True when a D1 error is a UNIQUE violation (optionally on a given column,
// e.g. "users.email").
export function isUniqueError(err, column) {
  const msg = String(err?.message || "");
  return /UNIQUE constraint failed/i.test(msg) && (!column || msg.includes(column));
}

export const first = (db, sql, ...params) => db.prepare(sql).bind(...params).first();
export const all = async (db, sql, ...params) => (await db.prepare(sql).bind(...params).all()).results;
export const run = (db, sql, ...params) => db.prepare(sql).bind(...params).run();
