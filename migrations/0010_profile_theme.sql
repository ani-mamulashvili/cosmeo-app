-- Cosmeo — D1 migration 0010: members pick a header style for their profile
-- (one of the ready-made designs in src/lib/profileThemes.js).
ALTER TABLE users ADD COLUMN profile_theme TEXT NOT NULL DEFAULT 'default'
  CHECK (profile_theme IN ('default', 'sakura', 'neon', 'galaxy', 'fire', 'ocean', 'forest', 'gold', 'mono'));
