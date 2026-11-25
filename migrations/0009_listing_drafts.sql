-- Cosmeo — D1 migration 0009: listing drafts.
--
-- is_draft = 1: saved with "Save as draft"; only the seller sees it (it is
-- also is_active = 0, so the catalog, seller pages and previews skip it), it
-- doesn't count toward the 3-listing limit, and it may be incomplete.
-- Publishing it checks everything like a new listing and sets is_draft = 0.
ALTER TABLE listings ADD COLUMN is_draft INTEGER NOT NULL DEFAULT 0 CHECK (is_draft IN (0, 1));
CREATE INDEX idx_listings_brand_size ON listings(brand, size);
