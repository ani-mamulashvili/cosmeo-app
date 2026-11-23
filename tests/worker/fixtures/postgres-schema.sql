-- Kosmeo database schema
-- Run once to initialize all tables

CREATE TABLE IF NOT EXISTS users (
  id              SERIAL PRIMARY KEY,
  username        VARCHAR(30)    NOT NULL UNIQUE,
  email           VARCHAR(255)   NOT NULL UNIQUE,
  password_hash   TEXT,
  bio             TEXT           DEFAULT '',
  avatar_url      TEXT,
  location        VARCHAR(100),
  balance         NUMERIC(10,2)  DEFAULT 0,
  rating          NUMERIC(3,2),
  review_count    INTEGER        DEFAULT 0,
  sales_count     INTEGER        DEFAULT 0,
  buyer_rating       NUMERIC(3,2),
  buyer_review_count INTEGER     DEFAULT 0,
  email_verified  BOOLEAN        DEFAULT false,
  is_admin        BOOLEAN        DEFAULT false,
  is_verified     BOOLEAN        DEFAULT false,
  is_banned       BOOLEAN        DEFAULT false,
  warning_count   INTEGER        DEFAULT 0,
  created_at      TIMESTAMPTZ    DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER      REFERENCES users(id) ON DELETE CASCADE,
  token       TEXT         NOT NULL UNIQUE,
  type        VARCHAR(50)  NOT NULL,
  expires_at  TIMESTAMPTZ  NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ  DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS listings (
  id           SERIAL PRIMARY KEY,
  seller_id    INTEGER        REFERENCES users(id) ON DELETE CASCADE,
  title        VARCHAR(200)   NOT NULL,
  description  TEXT,
  price        NUMERIC(10,2),
  rent_price   NUMERIC(10,2),
  is_for_sale  BOOLEAN        DEFAULT false,
  is_for_rent  BOOLEAN        DEFAULT false,
  category     VARCHAR(50),
  fandom       VARCHAR(100),
  size         VARCHAR(50),
  condition    VARCHAR(50),
  status       VARCHAR(20)    DEFAULT 'active',
  is_active    BOOLEAN        DEFAULT true,
  is_flagged   BOOLEAN        DEFAULT false,
  is_featured  BOOLEAN        DEFAULT false,
  views        INTEGER        DEFAULT 0,
  sold_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ    DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS listing_images (
  id          SERIAL PRIMARY KEY,
  listing_id  INTEGER  REFERENCES listings(id) ON DELETE CASCADE,
  image_url   TEXT     NOT NULL,
  sort_order  INTEGER  DEFAULT 0
);

CREATE TABLE IF NOT EXISTS favorites (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER      REFERENCES users(id)    ON DELETE CASCADE,
  listing_id  INTEGER      REFERENCES listings(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ  DEFAULT NOW(),
  UNIQUE(user_id, listing_id)
);

CREATE TABLE IF NOT EXISTS conversations (
  id          SERIAL PRIMARY KEY,
  listing_id  INTEGER      REFERENCES listings(id) ON DELETE CASCADE,
  buyer_id    INTEGER      REFERENCES users(id)    ON DELETE CASCADE,
  seller_id   INTEGER      REFERENCES users(id)    ON DELETE CASCADE,
  created_at  TIMESTAMPTZ  DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS messages (
  id               SERIAL PRIMARY KEY,
  conversation_id  INTEGER      REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id        INTEGER      REFERENCES users(id)         ON DELETE CASCADE,
  recipient_id     INTEGER      REFERENCES users(id)         ON DELETE CASCADE,
  body             TEXT,
  is_read          BOOLEAN      DEFAULT false,
  created_at       TIMESTAMPTZ  DEFAULT NOW()
);
-- Idempotent migration guard: a pre-existing messages table (created before
-- image attachments existed) has body NOT NULL — a message with only an
-- image attachment and no caption needs body to be nullable. Running this
-- against an already-nullable column is a safe no-op.
ALTER TABLE messages ALTER COLUMN body DROP NOT NULL;

-- Chat image attachments, kept in their own table (mirroring listing_images
-- for listings) so chat media is never mixed with listing media — a message
-- can have zero or more attachments, independent of its text body.
CREATE TABLE IF NOT EXISTS message_attachments (
  id          SERIAL PRIMARY KEY,
  message_id  INTEGER      REFERENCES messages(id) ON DELETE CASCADE,
  image_url   TEXT         NOT NULL,
  thumb_url   TEXT,
  created_at  TIMESTAMPTZ  DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reviews (
  id           SERIAL PRIMARY KEY,
  listing_id   INTEGER  REFERENCES listings(id) ON DELETE SET NULL,
  reviewer_id  INTEGER  REFERENCES users(id)    ON DELETE CASCADE,
  seller_id    INTEGER  REFERENCES users(id)    ON DELETE CASCADE,
  buyer_id     INTEGER  REFERENCES users(id)    ON DELETE CASCADE,
  review_type  VARCHAR(10) NOT NULL DEFAULT 'seller' CHECK (review_type IN ('seller', 'buyer')),
  rating       INTEGER  CHECK (rating >= 1 AND rating <= 5),
  comment      TEXT,
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(listing_id, reviewer_id, review_type)
);

CREATE TABLE IF NOT EXISTS reports (
  id               SERIAL PRIMARY KEY,
  reporter_id      INTEGER      REFERENCES users(id)         ON DELETE CASCADE,
  reported_user_id INTEGER      REFERENCES users(id)         ON DELETE SET NULL,
  listing_id       INTEGER      REFERENCES listings(id)      ON DELETE SET NULL,
  conversation_id  INTEGER      REFERENCES conversations(id) ON DELETE SET NULL,
  reason           VARCHAR(100) NOT NULL,
  detail           TEXT         DEFAULT '',
  status           VARCHAR(20)  DEFAULT 'open',
  resolution_note  TEXT,
  reviewed_at      TIMESTAMPTZ,
  reviewed_by      INTEGER      REFERENCES users(id)         ON DELETE SET NULL,
  created_at       TIMESTAMPTZ  DEFAULT NOW()
);

-- Idempotent migration guard: ensures is_featured exists even if this schema
-- file is re-run against a database created before the column was added.
ALTER TABLE listings ADD COLUMN IF NOT EXISTS is_featured BOOLEAN DEFAULT false;

-- Idempotent migration guard: cosplay brand/maker field on listings.
ALTER TABLE listings ADD COLUMN IF NOT EXISTS brand VARCHAR(255);

CREATE TABLE IF NOT EXISTS notifications (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER      REFERENCES users(id) ON DELETE CASCADE,
  type        VARCHAR(50)  NOT NULL,
  message_en  TEXT,
  message_ka  TEXT,
  is_read     BOOLEAN      DEFAULT false,
  created_at  TIMESTAMPTZ  DEFAULT NOW()
);

-- Idempotent migration guards for the reviews/buyer-rating feature, in case
-- this schema file is re-run against a database created before it existed.
-- Waitlist table for pre-launch email capture
CREATE TABLE IF NOT EXISTS waitlist (
  id              SERIAL PRIMARY KEY,
  email           VARCHAR(255) NOT NULL UNIQUE,
  status          VARCHAR(50)  NOT NULL DEFAULT 'pending',
  created_at      TIMESTAMPTZ  DEFAULT NOW(),
  link_sent       BOOLEAN      NOT NULL DEFAULT false,
  link_sent_at    TIMESTAMPTZ,
  vip_invited     BOOLEAN      NOT NULL DEFAULT false,
  vip_invited_at  TIMESTAMPTZ
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS buyer_rating NUMERIC(3,2);
ALTER TABLE users ADD COLUMN IF NOT EXISTS buyer_review_count INTEGER DEFAULT 0;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS buyer_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS review_type VARCHAR(10) NOT NULL DEFAULT 'seller' CHECK (review_type IN ('seller', 'buyer'));
DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'reviews_listing_id_reviewer_id_review_type_key'
  ) THEN
    ALTER TABLE reviews DROP CONSTRAINT IF EXISTS reviews_listing_id_reviewer_id_key;
    ALTER TABLE reviews ADD CONSTRAINT reviews_listing_id_reviewer_id_review_type_key UNIQUE (listing_id, reviewer_id, review_type);
  END IF;
END $migration$;

-- Invite-only beta access system.
-- access_status drives whether an authenticated user gets full app access
-- or is held on the waitlist screen: WAITLIST (default) | VIP | ADMIN.
-- Kept as a plain column (not derived) so it survives independently of
-- is_admin/is_banned and can be flipped by hand for support purposes.
ALTER TABLE users ADD COLUMN IF NOT EXISTS access_status VARCHAR(10) NOT NULL DEFAULT 'WAITLIST'
  CHECK (access_status IN ('WAITLIST', 'VIP', 'ADMIN'));

-- Keep existing admin accounts consistent with the new column.
UPDATE users SET access_status = 'ADMIN' WHERE is_admin = true AND access_status <> 'ADMIN';

-- Reusable invite-link codes (/invite/<CODE>): anyone who signs up through a
-- valid, active code is granted VIP access immediately. No code is seeded
-- here: this file is public, so a seeded code would let anyone register as
-- VIP. Create a private code by hand after applying the schema.
CREATE TABLE IF NOT EXISTS invite_codes (
  id          SERIAL PRIMARY KEY,
  code        VARCHAR(50)  NOT NULL UNIQUE,
  is_active   BOOLEAN      NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ  DEFAULT NOW()
);
-- Idempotent migration guard: covers a pre-existing invite_codes table
-- (created before is_active existed) so this file stays safe to re-run.
ALTER TABLE invite_codes ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;
-- Retire the old public beta code if an earlier deployment created it.
UPDATE invite_codes SET is_active = false WHERE code = 'COSMEOBETA' AND is_active = true;

-- Google Sign-In support: accounts created (or linked) via Google have no
-- local password, so password_hash must be nullable. google_id is the
-- stable Google "sub" claim — unique per Google account, used to find or
-- link a user without ever creating a duplicate for the same email.
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id VARCHAR(255) UNIQUE;

-- Cosplay rentals: rental-specific listing fields, plus a general listing
-- `location` column. `location` was already collected on the Sell form
-- (CityPicker → `city` state) but was never persisted — createListingSchema
-- had no `location` key, so zod silently stripped it before insert. Fixing
-- it here as part of wiring up rental pickup/shipping/location.
-- All columns are nullable and only meaningfully populated when
-- is_for_rent = true; sale/commission listings are unaffected.
ALTER TABLE listings ADD COLUMN IF NOT EXISTS location VARCHAR(150);
ALTER TABLE listings ADD COLUMN IF NOT EXISTS deposit_amount NUMERIC(10,2);
ALTER TABLE listings ADD COLUMN IF NOT EXISTS rental_duration VARCHAR(20)
  CHECK (rental_duration IS NULL OR rental_duration IN ('1_day', '3_days', '1_week', 'custom'));
ALTER TABLE listings ADD COLUMN IF NOT EXISTS rental_duration_custom VARCHAR(100);
ALTER TABLE listings ADD COLUMN IF NOT EXISTS height_range VARCHAR(100);
ALTER TABLE listings ADD COLUMN IF NOT EXISTS measurements TEXT;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS shoe_size VARCHAR(20);
ALTER TABLE listings ADD COLUMN IF NOT EXISTS included_items TEXT[] DEFAULT '{}';
ALTER TABLE listings ADD COLUMN IF NOT EXISTS care_instructions TEXT;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS delivery_method VARCHAR(20)
  CHECK (delivery_method IS NULL OR delivery_method IN ('pickup', 'shipping', 'both'));
ALTER TABLE listings ADD COLUMN IF NOT EXISTS damage_policy TEXT;

-- Small generic key/value store for server-recorded settings that aren't
-- tied to any single user row. Used to pin the admin Google account's
-- immutable "sub" (subject ID) the first time it signs in, so later logins
-- can require both the allowlisted email AND a matching sub — the sub
-- can never change even if the email is renamed or an alias is used,
-- so this is what actually prevents account-takeover via email changes.
CREATE TABLE IF NOT EXISTS app_settings (
  key         VARCHAR(100)  PRIMARY KEY,
  value       TEXT,
  updated_at  TIMESTAMPTZ   DEFAULT NOW()
);

-- Self-service account deletion. deleted_at marks a soft-deleted/anonymized
-- account: the row is kept (never hard-deleted) so existing messages,
-- reviews, and conversations the user took part in keep working for the
-- OTHER party, but the profile fields are scrubbed and login is blocked.
-- Kept as its own column (not is_banned) so admin bans and self-deletion
-- stay distinguishable in the users table.
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- Durable audit trail for account deletions, kept independent of the users
-- row itself (which gets its email/username scrubbed) so "who deleted what,
-- and when, with what got removed" survives even after anonymization.
CREATE TABLE IF NOT EXISTS account_deletion_log (
  id               SERIAL PRIMARY KEY,
  user_id          INTEGER      NOT NULL,
  email            VARCHAR(255) NOT NULL,
  username         VARCHAR(30)  NOT NULL,
  was_admin        BOOLEAN      NOT NULL DEFAULT false,
  listings_removed INTEGER      NOT NULL DEFAULT 0,
  images_removed   INTEGER      NOT NULL DEFAULT 0,
  waitlist_removed INTEGER      NOT NULL DEFAULT 0,
  deleted_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
