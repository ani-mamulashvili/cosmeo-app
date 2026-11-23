-- Cosmeo — D1 migration 0002: rate-limit counters.
--
-- Fixed-window counters used by worker/lib/rateLimit.js (login, register,
-- Google sign-in, admin sign-in, password reset, account deletion).
-- key = "<limiter name>:<client IP>"; window_start = window start in epoch ms.
-- Rows older than a day are pruned opportunistically by the Worker.
CREATE TABLE rate_limits (
  key           TEXT    PRIMARY KEY CHECK (length(key) <= 200),
  window_start  INTEGER NOT NULL,
  count         INTEGER NOT NULL CHECK (count >= 0)
);
CREATE INDEX idx_rate_limits_window_start ON rate_limits(window_start);
