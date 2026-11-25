-- Cosmeo — D1 migration 0011: follow a member.
--
-- follows: follower_id follows followed_id. When the followed member puts a
-- new listing live, each follower gets a notification (worker/lib/follows.js).
-- notifications.link: where tapping the notification goes (e.g. /item/42).
CREATE TABLE follows (
  follower_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followed_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (follower_id, followed_id),
  CHECK (follower_id <> followed_id)
);
CREATE INDEX idx_follows_followed ON follows(followed_id);

ALTER TABLE notifications ADD COLUMN link TEXT CHECK (link IS NULL OR length(link) <= 200);
