// Fixed-window rate limiting stored in D1 (table rate_limits, migration 0002).
//
// Replaces express-rate-limit, whose in-memory counters don't work on Workers
// (each request may run in a different, short-lived isolate). One atomic
// upsert per request: it either starts a new window or increments the count.
//
// The client IP comes from CF-Connecting-IP, which Cloudflare sets itself at
// its edge (clients cannot override it). Locally there is no such header, so
// all local requests share the key "local".

const CLEANUP_PROBABILITY = 0.02;          // occasionally prune old rows
const CLEANUP_AGE_MS = 24 * 60 * 60 * 1000;

export function clientIp(c) {
  return c.req.header("CF-Connecting-IP") || "local";
}

// Counts one attempt against `key` and reports whether the limit is exceeded.
// Used directly for limits keyed by something other than the IP (e.g. the
// account being logged into), and by the rateLimit() middleware below.
export async function hitLimit(c, key, windowMs, max) {
  const now = Date.now();
  const row = await c.env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT(key) DO UPDATE SET
       count        = CASE WHEN rate_limits.window_start <= ?3 THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN rate_limits.window_start <= ?3 THEN ?2 ELSE rate_limits.window_start END
     RETURNING count, window_start`
  ).bind(key.slice(0, 200), now, now - windowMs).first();
  return {
    limited: row.count > max,
    retryAfter: Math.max(1, Math.ceil((row.window_start + windowMs - now) / 1000)),
  };
}

export function rateLimit({ name, windowMs, max, message }) {
  return async (c, next) => {
    const now = Date.now();
    const key = `${name}:${clientIp(c)}`;
    const row = await c.env.DB.prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
       ON CONFLICT(key) DO UPDATE SET
         count        = CASE WHEN rate_limits.window_start <= ?3 THEN 1 ELSE rate_limits.count + 1 END,
         window_start = CASE WHEN rate_limits.window_start <= ?3 THEN ?2 ELSE rate_limits.window_start END
       RETURNING count, window_start`
    ).bind(key, now, now - windowMs).first();

    if (Math.random() < CLEANUP_PROBABILITY) {
      const cleanup = c.env.DB.prepare("DELETE FROM rate_limits WHERE window_start < ?1").bind(now - CLEANUP_AGE_MS).run()
        .catch((err) => console.error("[rate-limit] cleanup failed:", err?.message));
      try { c.executionCtx.waitUntil(cleanup); } catch { /* no execution context (tests) */ }
    }

    if (row.count > max) {
      const retryAfter = Math.max(1, Math.ceil((row.window_start + windowMs - now) / 1000));
      c.header("Retry-After", String(retryAfter));
      return c.json(message, 429);
    }
    await next();
  };
}
