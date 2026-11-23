-- Cosmeo — D1 (SQLite) schema, migration 0001.
--
-- Port of server/schema.sql (PostgreSQL, commit 381e272) for Cloudflare D1.
-- Fresh database: no data is migrated and NOTHING is seeded — in particular
-- no invite code (a code in this public file would let anyone register as
-- VIP). Create a private invite code by hand after applying this migration.
--
-- Type mapping (the API layer converts values back to the shapes the
-- frontend already expects):
--   SERIAL PRIMARY KEY   → INTEGER PRIMARY KEY AUTOINCREMENT
--                          (ids are never reused, so an old login token can
--                          never point at a different, newer account)
--   VARCHAR(n)           → TEXT + CHECK (length(col) <= n)
--   BOOLEAN              → INTEGER 0/1 + CHECK (col IN (0, 1))
--   NUMERIC(10,2) money  → REAL + CHECK (col >= 0); rounded to 2 decimals in the API
--   NUMERIC(3,2) ratings → REAL
--   TIMESTAMPTZ          → TEXT, UTC ISO-8601 'YYYY-MM-DDTHH:MM:SS.SSSZ'
--                          (sorts and compares correctly as text)
--   TEXT[]               → TEXT holding a JSON array
--
-- Deliberate tightening compared with the PostgreSQL schema (fresh database,
-- so nothing existing can violate it):
--   - booleans and created_at timestamps are NOT NULL with defaults
--   - users.email and waitlist.email are unique case-insensitively
--   - enumerated values have CHECKs: listings.status, reports.status,
--     auth_tokens.type (plus the existing access_status, review_type,
--     rating, rental_duration, delivery_method checks)
--   - invite codes must be stored in upper case (the app upper-cases input)
--   - money columns cannot be negative
--   - indexes on foreign-key columns (SQLite does not create them, and
--     ON DELETE CASCADE / SET NULL would otherwise scan whole tables)
--
-- D1 enforces foreign keys; ON DELETE behaviour matches the PostgreSQL schema.

-- ── users ────────────────────────────────────────────────────────────────────
CREATE TABLE users (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  username           TEXT    NOT NULL UNIQUE CHECK (length(username) <= 30),
  email              TEXT    NOT NULL UNIQUE COLLATE NOCASE CHECK (length(email) <= 255),
  password_hash      TEXT,                                   -- NULL for Google-only and admin accounts
  bio                TEXT    DEFAULT '',
  avatar_url         TEXT,
  location           TEXT    CHECK (location IS NULL OR length(location) <= 100),
  balance            REAL    NOT NULL DEFAULT 0 CHECK (balance >= 0),
  rating             REAL,
  review_count       INTEGER NOT NULL DEFAULT 0,
  sales_count        INTEGER NOT NULL DEFAULT 0,
  buyer_rating       REAL,
  buyer_review_count INTEGER NOT NULL DEFAULT 0,
  email_verified     INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  is_admin           INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
  is_verified        INTEGER NOT NULL DEFAULT 0 CHECK (is_verified IN (0, 1)),
  is_banned          INTEGER NOT NULL DEFAULT 0 CHECK (is_banned IN (0, 1)),
  warning_count      INTEGER NOT NULL DEFAULT 0,
  created_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- Invite-only beta: WAITLIST (default) | VIP | ADMIN.
  access_status      TEXT    NOT NULL DEFAULT 'WAITLIST' CHECK (access_status IN ('WAITLIST', 'VIP', 'ADMIN')),
  -- Google "sub" (permanent subject ID); unique per Google account.
  google_id          TEXT    UNIQUE CHECK (google_id IS NULL OR length(google_id) <= 255),
  -- Self-service deletion marker (row kept, profile scrubbed, login blocked).
  deleted_at         TEXT
);

-- ── auth_tokens (email verification, password reset) ────────────────────────
CREATE TABLE auth_tokens (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER REFERENCES users(id) ON DELETE CASCADE,
  token       TEXT    NOT NULL UNIQUE,
  type        TEXT    NOT NULL CHECK (type IN ('email_verification', 'password_reset')),
  expires_at  TEXT    NOT NULL,
  used_at     TEXT,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_auth_tokens_user_id ON auth_tokens(user_id);

-- ── listings ─────────────────────────────────────────────────────────────────
CREATE TABLE listings (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id              INTEGER REFERENCES users(id) ON DELETE CASCADE,
  title                  TEXT    NOT NULL CHECK (length(title) <= 200),
  description            TEXT,
  price                  REAL    CHECK (price IS NULL OR price >= 0),
  rent_price             REAL    CHECK (rent_price IS NULL OR rent_price >= 0),
  is_for_sale            INTEGER NOT NULL DEFAULT 0 CHECK (is_for_sale IN (0, 1)),
  is_for_rent            INTEGER NOT NULL DEFAULT 0 CHECK (is_for_rent IN (0, 1)),
  category               TEXT    CHECK (category IS NULL OR length(category) <= 50),
  fandom                 TEXT    CHECK (fandom IS NULL OR length(fandom) <= 100),
  size                   TEXT    CHECK (size IS NULL OR length(size) <= 50),
  condition              TEXT    CHECK (condition IS NULL OR length(condition) <= 50),
  status                 TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold', 'deleted')),
  is_active              INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  is_flagged             INTEGER NOT NULL DEFAULT 0 CHECK (is_flagged IN (0, 1)),
  is_featured            INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1)),
  views                  INTEGER NOT NULL DEFAULT 0,
  sold_at                TEXT,
  created_at             TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- cosplay brand / maker
  brand                  TEXT    CHECK (brand IS NULL OR length(brand) <= 255),
  -- general listing location + rental-specific fields (meaningful when is_for_rent = 1)
  location               TEXT    CHECK (location IS NULL OR length(location) <= 150),
  deposit_amount         REAL    CHECK (deposit_amount IS NULL OR deposit_amount >= 0),
  rental_duration        TEXT    CHECK (rental_duration IS NULL OR rental_duration IN ('1_day', '3_days', '1_week', 'custom')),
  rental_duration_custom TEXT    CHECK (rental_duration_custom IS NULL OR length(rental_duration_custom) <= 100),
  height_range           TEXT    CHECK (height_range IS NULL OR length(height_range) <= 100),
  measurements           TEXT,
  shoe_size              TEXT    CHECK (shoe_size IS NULL OR length(shoe_size) <= 20),
  included_items         TEXT    DEFAULT '[]' CHECK (included_items IS NULL OR (json_valid(included_items) AND json_type(included_items) = 'array')),
  care_instructions      TEXT,
  delivery_method        TEXT    CHECK (delivery_method IS NULL OR delivery_method IN ('pickup', 'shipping', 'both')),
  damage_policy          TEXT
);
CREATE INDEX idx_listings_seller_id ON listings(seller_id);
CREATE INDEX idx_listings_active_created ON listings(is_active, created_at);

-- ── listing_images ───────────────────────────────────────────────────────────
CREATE TABLE listing_images (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id  INTEGER REFERENCES listings(id) ON DELETE CASCADE,
  image_url   TEXT    NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_listing_images_listing_id ON listing_images(listing_id);

-- ── favorites ────────────────────────────────────────────────────────────────
CREATE TABLE favorites (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER REFERENCES users(id)    ON DELETE CASCADE,
  listing_id  INTEGER REFERENCES listings(id) ON DELETE CASCADE,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (user_id, listing_id)
);
CREATE INDEX idx_favorites_listing_id ON favorites(listing_id);

-- ── conversations ────────────────────────────────────────────────────────────
CREATE TABLE conversations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id  INTEGER REFERENCES listings(id) ON DELETE CASCADE,
  buyer_id    INTEGER REFERENCES users(id)    ON DELETE CASCADE,
  seller_id   INTEGER REFERENCES users(id)    ON DELETE CASCADE,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_conversations_listing_buyer ON conversations(listing_id, buyer_id);
CREATE INDEX idx_conversations_buyer_id ON conversations(buyer_id);
CREATE INDEX idx_conversations_seller_id ON conversations(seller_id);

-- ── messages ─────────────────────────────────────────────────────────────────
CREATE TABLE messages (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id  INTEGER REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id        INTEGER REFERENCES users(id)         ON DELETE CASCADE,
  recipient_id     INTEGER REFERENCES users(id)         ON DELETE CASCADE,
  body             TEXT,                                -- may be NULL for an image-only message
  is_read          INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_messages_conversation_id ON messages(conversation_id);
CREATE INDEX idx_messages_sender_id ON messages(sender_id);
CREATE INDEX idx_messages_recipient_id ON messages(recipient_id);

-- ── message_attachments (chat images; separate from listing images) ─────────
CREATE TABLE message_attachments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id  INTEGER REFERENCES messages(id) ON DELETE CASCADE,
  image_url   TEXT    NOT NULL,
  thumb_url   TEXT,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_message_attachments_message_id ON message_attachments(message_id);

-- ── reviews ──────────────────────────────────────────────────────────────────
CREATE TABLE reviews (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id   INTEGER REFERENCES listings(id) ON DELETE SET NULL,
  reviewer_id  INTEGER REFERENCES users(id)    ON DELETE CASCADE,
  seller_id    INTEGER REFERENCES users(id)    ON DELETE CASCADE,
  buyer_id     INTEGER REFERENCES users(id)    ON DELETE CASCADE,
  review_type  TEXT    NOT NULL DEFAULT 'seller' CHECK (review_type IN ('seller', 'buyer')),
  rating       INTEGER CHECK (rating >= 1 AND rating <= 5),
  comment      TEXT,
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (listing_id, reviewer_id, review_type)
);
CREATE INDEX idx_reviews_reviewer_id ON reviews(reviewer_id);
CREATE INDEX idx_reviews_seller_id ON reviews(seller_id);
CREATE INDEX idx_reviews_buyer_id ON reviews(buyer_id);

-- ── reports (moderation) ─────────────────────────────────────────────────────
CREATE TABLE reports (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id      INTEGER REFERENCES users(id)         ON DELETE CASCADE,
  reported_user_id INTEGER REFERENCES users(id)         ON DELETE SET NULL,
  listing_id       INTEGER REFERENCES listings(id)      ON DELETE SET NULL,
  conversation_id  INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
  reason           TEXT    NOT NULL CHECK (length(reason) <= 100),
  detail           TEXT    DEFAULT '',
  status           TEXT    NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'resolved', 'dismissed', 'ignored')),
  resolution_note  TEXT,
  reviewed_at      TEXT,
  reviewed_by      INTEGER REFERENCES users(id)         ON DELETE SET NULL,
  created_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_reports_reporter_id ON reports(reporter_id);
CREATE INDEX idx_reports_reported_user_id ON reports(reported_user_id);
CREATE INDEX idx_reports_listing_id ON reports(listing_id);
CREATE INDEX idx_reports_conversation_id ON reports(conversation_id);
CREATE INDEX idx_reports_reviewed_by ON reports(reviewed_by);
CREATE INDEX idx_reports_status ON reports(status);

-- ── notifications ────────────────────────────────────────────────────────────
CREATE TABLE notifications (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER REFERENCES users(id) ON DELETE CASCADE,
  type        TEXT    NOT NULL CHECK (length(type) <= 50),
  message_en  TEXT,
  message_ka  TEXT,
  is_read     INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_notifications_user_id ON notifications(user_id);

-- ── waitlist (pre-launch email capture) ──────────────────────────────────────
CREATE TABLE waitlist (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  email           TEXT    NOT NULL UNIQUE COLLATE NOCASE CHECK (length(email) <= 255),
  status          TEXT    NOT NULL DEFAULT 'pending' CHECK (length(status) <= 50),
  created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  link_sent       INTEGER NOT NULL DEFAULT 0 CHECK (link_sent IN (0, 1)),
  link_sent_at    TEXT,
  vip_invited     INTEGER NOT NULL DEFAULT 0 CHECK (vip_invited IN (0, 1)),
  vip_invited_at  TEXT
);

-- ── invite_codes (private; never seeded here) ───────────────────────────────
CREATE TABLE invite_codes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT    NOT NULL UNIQUE CHECK (length(code) <= 50 AND code = upper(code)),
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ── app_settings (e.g. the pinned admin Google ID, key 'admin_google_sub') ──
CREATE TABLE app_settings (
  key         TEXT    PRIMARY KEY CHECK (length(key) <= 100),
  value       TEXT,
  updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ── account_deletion_log (audit trail; deliberately no foreign key) ─────────
CREATE TABLE account_deletion_log (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id          INTEGER NOT NULL,
  email            TEXT    NOT NULL CHECK (length(email) <= 255),
  username         TEXT    NOT NULL CHECK (length(username) <= 30),
  was_admin        INTEGER NOT NULL DEFAULT 0 CHECK (was_admin IN (0, 1)),
  listings_removed INTEGER NOT NULL DEFAULT 0,
  images_removed   INTEGER NOT NULL DEFAULT 0,
  waitlist_removed INTEGER NOT NULL DEFAULT 0,
  deleted_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
