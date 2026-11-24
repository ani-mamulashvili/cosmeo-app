-- Cosmeo — D1 migration 0005: sign-up protection (free, no phone checks).
--
-- 1. users.email_canonical — the "same inbox" form of the email address, so
--    one person can't open several accounts with spellings of one inbox:
--      Ani.K+cosplay@googlemail.com → anik@gmail.com
--    (Gmail ignores dots; "+anything" is dropped for every provider.)
--    Kept in step with users.email by the two triggers below, so every way an
--    account is created or changed (sign-up, admin script, account deletion)
--    is covered. worker/lib/accountSignals.js has the same rule in JavaScript
--    for checking a new sign-up; tests/worker/auth.test.mjs checks they agree.
--
-- 2. account_signals — a scrambled (HMAC) code of the browser ("device") and
--    of the internet connection ("network") each account signed up or logged
--    in from. Never the raw IP address or device code. Used only to show the
--    admin "maybe the same person as @x" and, later, so deals between linked
--    accounts don't count toward ranks. Rows unused for 90 days are deleted
--    by the daily job; an account's rows are deleted with the account.

ALTER TABLE users ADD COLUMN email_canonical TEXT;

UPDATE users SET email_canonical =
  CASE WHEN instr(lower(email), '@') = 0 THEN lower(email)
       WHEN substr(lower(email), instr(lower(email), '@') + 1) IN ('gmail.com', 'googlemail.com') THEN replace((CASE WHEN instr(substr(lower(email), 1, instr(lower(email), '@') - 1), '+') > 0 THEN substr(lower(email), 1, instr(substr(lower(email), 1, instr(lower(email), '@') - 1), '+') - 1) ELSE substr(lower(email), 1, instr(lower(email), '@') - 1) END), '.', '') || '@gmail.com'
       ELSE (CASE WHEN instr(substr(lower(email), 1, instr(lower(email), '@') - 1), '+') > 0 THEN substr(lower(email), 1, instr(substr(lower(email), 1, instr(lower(email), '@') - 1), '+') - 1) ELSE substr(lower(email), 1, instr(lower(email), '@') - 1) END) || '@' || substr(lower(email), instr(lower(email), '@') + 1) END;

CREATE INDEX idx_users_email_canonical ON users(email_canonical);

CREATE TRIGGER users_email_canonical_insert
AFTER INSERT ON users
FOR EACH ROW
BEGIN
  UPDATE users SET email_canonical =
    CASE WHEN instr(lower(NEW.email), '@') = 0 THEN lower(NEW.email)
         WHEN substr(lower(NEW.email), instr(lower(NEW.email), '@') + 1) IN ('gmail.com', 'googlemail.com') THEN replace((CASE WHEN instr(substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1), '+') > 0 THEN substr(lower(NEW.email), 1, instr(substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1), '+') - 1) ELSE substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1) END), '.', '') || '@gmail.com'
         ELSE (CASE WHEN instr(substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1), '+') > 0 THEN substr(lower(NEW.email), 1, instr(substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1), '+') - 1) ELSE substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1) END) || '@' || substr(lower(NEW.email), instr(lower(NEW.email), '@') + 1) END
  WHERE id = NEW.id;
END;

CREATE TRIGGER users_email_canonical_update
AFTER UPDATE OF email ON users
FOR EACH ROW
BEGIN
  UPDATE users SET email_canonical =
    CASE WHEN instr(lower(NEW.email), '@') = 0 THEN lower(NEW.email)
         WHEN substr(lower(NEW.email), instr(lower(NEW.email), '@') + 1) IN ('gmail.com', 'googlemail.com') THEN replace((CASE WHEN instr(substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1), '+') > 0 THEN substr(lower(NEW.email), 1, instr(substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1), '+') - 1) ELSE substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1) END), '.', '') || '@gmail.com'
         ELSE (CASE WHEN instr(substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1), '+') > 0 THEN substr(lower(NEW.email), 1, instr(substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1), '+') - 1) ELSE substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1) END) || '@' || substr(lower(NEW.email), instr(lower(NEW.email), '@') + 1) END
  WHERE id = NEW.id;
END;

CREATE TABLE account_signals (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT    NOT NULL CHECK (kind IN ('device', 'network')),
  value_hash  TEXT    NOT NULL CHECK (length(value_hash) = 64),
  first_seen  TEXT    NOT NULL,
  last_seen   TEXT    NOT NULL,
  UNIQUE (user_id, kind, value_hash)
);
CREATE INDEX idx_account_signals_match ON account_signals(kind, value_hash);
CREATE INDEX idx_account_signals_last_seen ON account_signals(last_seen);
