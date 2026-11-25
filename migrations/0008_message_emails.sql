-- Cosmeo — D1 migration 0008: an email when someone messages you.
--
-- users.message_emails: 1 = send me an email about new chat messages (the
-- default), 0 = don't. Members switch it in Settings.
-- message_emails: when we last emailed a member about a conversation, so a
-- busy chat sends at most one email every few hours (worker/lib/messageEmail.js).
ALTER TABLE users ADD COLUMN message_emails INTEGER NOT NULL DEFAULT 1 CHECK (message_emails IN (0, 1));

CREATE TABLE message_emails (
  user_id          INTEGER NOT NULL REFERENCES users(id)         ON DELETE CASCADE,
  conversation_id  INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sent_at          TEXT    NOT NULL,
  PRIMARY KEY (user_id, conversation_id)
);
