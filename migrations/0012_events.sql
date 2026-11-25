-- Cosmeo — D1 migration 0012: events (conventions, meetups, photoshoots).
--
-- events: added and edited by admins only (admin dashboard → Events).
--   starts_on / ends_on are plain dates (YYYY-MM-DD, Georgia time); ends_on is
--   empty for one-day events. cover_url points to an "events/…" photo in R2.
-- listings.event_id: a member can tag their listing "for event X". When an
--   event is deleted its listings simply lose the tag.
CREATE TABLE events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT    NOT NULL CHECK (length(title) BETWEEN 2 AND 100),
  kind         TEXT    NOT NULL DEFAULT 'convention' CHECK (kind IN ('convention', 'meetup', 'photoshoot')),
  starts_on    TEXT    NOT NULL CHECK (starts_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  ends_on      TEXT    CHECK (ends_on IS NULL OR (ends_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND ends_on >= starts_on)),
  place        TEXT    NOT NULL CHECK (length(place) BETWEEN 2 AND 150),
  description  TEXT    NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  cover_url    TEXT    CHECK (cover_url IS NULL OR length(cover_url) <= 300),
  created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_events_starts ON events(starts_on);

ALTER TABLE listings ADD COLUMN event_id INTEGER REFERENCES events(id) ON DELETE SET NULL;
CREATE INDEX idx_listings_event ON listings(event_id);

-- The admin audit log may now also name events. SQLite can't change a CHECK
-- rule in place, so the table is rebuilt with every existing row kept as is.
CREATE TABLE admin_action_log_new (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  admin_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action       TEXT    NOT NULL CHECK (length(action) <= 50),
  target_type  TEXT    NOT NULL CHECK (target_type IN ('user', 'listing', 'report', 'waitlist', 'event')),
  target_id    INTEGER,
  detail       TEXT    CHECK (detail IS NULL OR length(detail) <= 500)
);
INSERT INTO admin_action_log_new (id, created_at, admin_id, action, target_type, target_id, detail)
  SELECT id, created_at, admin_id, action, target_type, target_id, detail FROM admin_action_log;
DROP TABLE admin_action_log;
ALTER TABLE admin_action_log_new RENAME TO admin_action_log;
CREATE INDEX idx_admin_action_log_created_at ON admin_action_log(created_at);
CREATE INDEX idx_admin_action_log_target ON admin_action_log(target_type, target_id);
CREATE INDEX idx_admin_action_log_admin_id ON admin_action_log(admin_id);
