-- Cosmeo — D1 migration 0013: invite limits, bans with a reason and an end,
-- and indexes for the busiest queries. Only ADDS columns and indexes;
-- nothing existing is changed or removed.
--
-- 1. invite_codes: a code can be limited to N sign-ups (max_uses; NULL = no
--    limit, like before) and/or end on a date (expires_at, ISO time; NULL =
--    never). uses counts the sign-ups made with it. note = what the code is
--    for (e.g. the waitlist email it was sent to). Existing codes keep working
--    exactly as before (no limit, no end).
ALTER TABLE invite_codes ADD COLUMN max_uses INTEGER CHECK (max_uses IS NULL OR max_uses > 0);
ALTER TABLE invite_codes ADD COLUMN uses INTEGER NOT NULL DEFAULT 0 CHECK (uses >= 0);
ALTER TABLE invite_codes ADD COLUMN expires_at TEXT;
ALTER TABLE invite_codes ADD COLUMN note TEXT CHECK (note IS NULL OR length(note) <= 200);

-- 2. users: why an account was suspended (shown to the member when they try
--    to sign in) and until when (NULL = until an admin lifts it). The daily
--    job lifts suspensions whose time is up.
ALTER TABLE users ADD COLUMN ban_reason TEXT CHECK (ban_reason IS NULL OR length(ban_reason) <= 300);
ALTER TABLE users ADD COLUMN banned_until TEXT;

-- 3. Indexes for the queries that run most often (chat, unread badge,
--    notifications, catalog, moderation queue, payments).
CREATE INDEX idx_messages_conv_created ON messages(conversation_id, created_at, id);
CREATE INDEX idx_messages_unread ON messages(recipient_id, conversation_id) WHERE is_read = 0;
CREATE INDEX idx_notifications_user_created ON notifications(user_id, created_at);
CREATE INDEX idx_listings_status_active_created ON listings(status, is_active, created_at);
CREATE INDEX idx_message_emails_conversation ON message_emails(conversation_id);
CREATE INDEX idx_reports_status_created ON reports(status, created_at);
CREATE INDEX idx_payments_status_created ON payments(status, created_at);
