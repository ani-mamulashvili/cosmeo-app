-- Cosmeo — D1 migration 0010: members can upload a cover photo for their
-- profile (shown on Profile and on their public page, fading into the card).
-- The file lives in R2 under covers/<user id>-…; POST/DELETE /api/auth/cover.
ALTER TABLE users ADD COLUMN cover_url TEXT CHECK (cover_url IS NULL OR length(cover_url) <= 300);
