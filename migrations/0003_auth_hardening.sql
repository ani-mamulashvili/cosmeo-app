-- Cosmeo — D1 migration 0003: authentication hardening.
--
--  1. Session versioning: every login token carries the user's session_version;
--     bumping it (password reset, account deletion, admin logout) revokes all
--     older tokens at once.
--  2. One-time tokens (email verification, password reset) are stored only as
--     SHA-256 hashes. Existing plaintext tokens are discarded (users can simply
--     request a new link).
--  3. Google sign-in is removed completely: stored Google IDs and the pinned
--     admin Google ID are cleared. (The google_id column itself stays: SQLite
--     cannot drop a UNIQUE column. Nothing reads or writes it any more.)
--  4. admin_auth_log: audit trail for the admin sign-in gate.
--  5. Trigger users_revoke_sessions: bumps session_version (revoking every
--     existing token) whenever an account is banned, loses admin rights,
--     loses email verification, is deleted, or changes its password —
--     however the change is made (API, admin tool or manual SQL). Reversing
--     the change later (unban, re-promote, re-verify) cannot revive old tokens.

ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;

DELETE FROM auth_tokens;
ALTER TABLE auth_tokens RENAME COLUMN token TO token_hash;

UPDATE users SET google_id = NULL WHERE google_id IS NOT NULL;
DELETE FROM app_settings WHERE key = 'admin_google_sub';

-- Never contains passwords or tokens. email = what was typed at the gate
-- (normalised, capped), so attacks on unknown accounts are visible too.
CREATE TABLE admin_auth_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  event       TEXT    NOT NULL CHECK (event IN ('login_success', 'login_failure', 'logout', 'bootstrap')),
  user_id     INTEGER,
  email       TEXT    CHECK (email IS NULL OR length(email) <= 255),
  reason      TEXT    CHECK (reason IS NULL OR length(reason) <= 50),
  ip          TEXT    CHECK (ip IS NULL OR length(ip) <= 64),
  user_agent  TEXT    CHECK (user_agent IS NULL OR length(user_agent) <= 300)
);
CREATE INDEX idx_admin_auth_log_created_at ON admin_auth_log(created_at);

CREATE TRIGGER users_revoke_sessions
AFTER UPDATE OF is_banned, is_admin, access_status, email_verified, deleted_at, password_hash ON users
FOR EACH ROW
WHEN (NEW.is_banned = 1 AND OLD.is_banned = 0)
  OR (OLD.is_admin = 1 AND NEW.is_admin = 0)
  OR (OLD.access_status = 'ADMIN' AND NEW.access_status <> 'ADMIN')
  OR (OLD.email_verified = 1 AND NEW.email_verified = 0)
  OR (NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL)
  OR (NEW.password_hash IS NOT OLD.password_hash)
BEGIN
  UPDATE users SET session_version = session_version + 1 WHERE id = NEW.id;
END;
