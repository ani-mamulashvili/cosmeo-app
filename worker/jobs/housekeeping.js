// Daily tidy-up (worker/index.js → scheduled):
//   - suspensions whose time is up end (users.banned_until, migration 0013);
//   - old notifications are forgotten: read ones after 90 days, any after a year.
// Never throws; each part logs what it did.
const DAY_MS = 24 * 60 * 60 * 1000;
export const READ_NOTIFICATION_DAYS = 90;
export const ANY_NOTIFICATION_DAYS = 365;

export async function housekeeping(env, { now = Date.now() } = {}) {
  const db = env.DB;
  const summary = { unbanned: 0, notifications_deleted: 0 };
  try {
    const r = await db.prepare(
      `UPDATE users SET is_banned = 0, banned_until = NULL, ban_reason = NULL
       WHERE is_banned = 1 AND banned_until IS NOT NULL AND banned_until <= ?1`
    ).bind(new Date(now).toISOString()).run();
    summary.unbanned = r.meta?.changes ?? 0;
  } catch (err) {
    console.error("[housekeeping] lifting suspensions failed:", err?.message || String(err));
  }
  try {
    const r = await db.prepare(
      "DELETE FROM notifications WHERE (is_read = 1 AND created_at < ?1) OR created_at < ?2"
    ).bind(
      new Date(now - READ_NOTIFICATION_DAYS * DAY_MS).toISOString(),
      new Date(now - ANY_NOTIFICATION_DAYS * DAY_MS).toISOString()
    ).run();
    summary.notifications_deleted = r.meta?.changes ?? 0;
  } catch (err) {
    console.error("[housekeeping] notification clean-up failed:", err?.message || String(err));
  }
  console.log(`[housekeeping] ${JSON.stringify(summary)}`);
  return summary;
}
