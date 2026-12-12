// /api/users — public member pages (the seller page at /u/:username).
//
//   GET /api/users/:username → the member's public profile (never email,
//       access level, warnings or anything private) + is_me / blocked_by_me.
//
// Deleted and banned members are "not found". Their listings come from
// GET /api/listings/user/:id and their reviews from GET /api/reviews/:id.
// Behind apiGate (logged-in members with full access, or all once PUBLIC_LAUNCH).
import { Hono } from "hono";
import { first, salesCountSql } from "../lib/db.js";

export const USER_NOT_FOUND = "Member not found";

// Only these columns ever leave the server for a public page.
const PUBLIC_COLUMNS = `u.id, u.username, u.avatar_url, u.bio, u.location, u.account_type, u.is_verified,
  u.created_at, u.rating, u.review_count, ${salesCountSql("u")} AS sales_count, u.buyer_rating, u.buyer_review_count, u.cover_url`;

const users = new Hono();

users.get("/:username", async (c) => {
  const username = String(c.req.param("username") || "").trim();
  if (!username || username.length > 30) return c.json({ error: USER_NOT_FOUND }, 404);
  const me = c.get("userId");
  const row = await first(c.env.DB,
    `SELECT ${PUBLIC_COLUMNS},
       (SELECT count(*) FROM listings l WHERE l.seller_id = u.id AND l.status = 'active' AND l.is_active = 1 AND l.is_flagged = 0) AS active_listings,
       EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = ?2 AND b.blocked_id = u.id) AS blocked_by_me,
       (SELECT count(*) FROM follows f JOIN users fu ON fu.id = f.follower_id
        WHERE f.followed_id = u.id AND fu.deleted_at IS NULL AND fu.is_banned = 0) AS followers,
       EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ?2 AND f.followed_id = u.id) AS following
     FROM users u
     WHERE u.username = ?1 COLLATE NOCASE AND u.deleted_at IS NULL AND u.is_banned = 0
     LIMIT 1`, username, me);
  if (!row) return c.json({ error: USER_NOT_FOUND }, 404);
  return c.json({
    ...row,
    is_verified: !!row.is_verified,
    blocked_by_me: !!row.blocked_by_me,
    following: !!row.following,
    is_me: row.id === me,
  });
});

export default users;
