-- Cosmeo — D1 migration 0007: members can block each other.
--
-- A row means "blocker_id blocked blocked_id". While it exists, the two
-- cannot message each other (either direction) and the blocker does not see
-- the blocked member's listings in the catalog. The blocked member is not told.
CREATE TABLE blocks (
  blocker_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX idx_blocks_blocked ON blocks(blocked_id);
