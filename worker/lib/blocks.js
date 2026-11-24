// Blocking between members (migration 0007). See worker/routes/blocks.js.

export const YOU_BLOCKED = "You blocked this member. Unblock them to send messages.";
export const CANT_MESSAGE = "You can't message this member.";

// Is there a block between the two members, in either direction?
// Returns null when they may talk, otherwise the message to show the caller.
export async function blockedBetween(db, userId, otherId) {
  const row = await db.prepare(
    `SELECT blocker_id FROM blocks
     WHERE (blocker_id = ?1 AND blocked_id = ?2) OR (blocker_id = ?2 AND blocked_id = ?1)
     LIMIT 1`
  ).bind(userId, otherId).first();
  if (!row) return null;
  return row.blocker_id === userId ? YOU_BLOCKED : CANT_MESSAGE;
}

// SQL condition: the listing's seller is not someone `?n` blocked.
export const notBlockedBy = (param) =>
  `NOT EXISTS (SELECT 1 FROM blocks bl WHERE bl.blocker_id = ?${param} AND bl.blocked_id = l.seller_id)`;
