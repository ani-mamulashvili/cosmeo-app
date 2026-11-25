-- Cosmeo — D1 migration 0009: paid extras through Bank of Georgia online payments.
--
-- payments: one row per checkout. Cosmeo never sees card details; the bank's
-- signed callback (or a status check with the bank) marks a row paid, and only
-- then is the extra switched on (worker/routes/payments.js).
-- listings.boosted_until: the listing is shown first in the catalog until then.
-- listings.paid_until: an extra (4th+) listing paid for until then; free
--   listings have NULL and are the only ones counted toward the 3 free.
-- listings.awaiting_payment = 1: created as an extra listing, or its paid time
--   ran out; hidden (is_active = 0) until it is paid for.
CREATE TABLE payments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id     INTEGER REFERENCES listings(id) ON DELETE SET NULL,
  product        TEXT    NOT NULL CHECK (product IN ('boost', 'extra_listing')),
  amount         REAL    NOT NULL CHECK (amount > 0),
  status         TEXT    NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'pending', 'paid', 'failed', 'refunded')),
  bank_order_id  TEXT    UNIQUE,
  created_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  paid_at        TEXT,
  updated_at     TEXT
);
CREATE INDEX idx_payments_user ON payments(user_id);
CREATE INDEX idx_payments_listing ON payments(listing_id);

ALTER TABLE listings ADD COLUMN boosted_until TEXT;
ALTER TABLE listings ADD COLUMN paid_until TEXT;
ALTER TABLE listings ADD COLUMN awaiting_payment INTEGER NOT NULL DEFAULT 0 CHECK (awaiting_payment IN (0, 1));
