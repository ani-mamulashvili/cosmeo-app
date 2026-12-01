-- Cosmeo — D1 migration 0014: logging out really ends the session (audit SEC-3).
--
-- revoked_sessions: login tokens that were logged out on one device. Only the
--   SHA-256 of the token is kept (never the token), until the moment the token
--   would have expired anyway (expires_at, Unix seconds); older rows are
--   removed on later logouts. "Log out on all devices" does not use this
--   table: it bumps users.session_version, which ends every token at once.
CREATE TABLE revoked_sessions (
  token_hash  TEXT    PRIMARY KEY CHECK (length(token_hash) = 64),
  expires_at  INTEGER NOT NULL
) WITHOUT ROWID;

CREATE INDEX idx_revoked_sessions_expires ON revoked_sessions (expires_at);
