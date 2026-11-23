-- Cosmeo — D1 migration 0004: admin action audit log.
--
-- Every change an admin makes from the dashboard (moderating users, listings
-- and reports, emailing waitlist entries) writes one row here, in the same
-- all-or-nothing D1 batch as the change itself, so an action can never happen
-- without its log entry. Never contains passwords, tokens or email bodies.
-- (Admin SIGN-IN events live in admin_auth_log, migration 0003.)

CREATE TABLE admin_action_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  admin_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action       TEXT    NOT NULL CHECK (length(action) <= 50),
  target_type  TEXT    NOT NULL CHECK (target_type IN ('user', 'listing', 'report', 'waitlist')),
  target_id    INTEGER,
  detail       TEXT    CHECK (detail IS NULL OR length(detail) <= 500)
);
CREATE INDEX idx_admin_action_log_created_at ON admin_action_log(created_at);
CREATE INDEX idx_admin_action_log_target ON admin_action_log(target_type, target_id);
CREATE INDEX idx_admin_action_log_admin_id ON admin_action_log(admin_id);
