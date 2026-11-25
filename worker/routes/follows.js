// /api/follows — follow a member to hear about their new listings.
//
//   GET    /api/follows           → members I follow: [{ id, username, avatar_url, followed_at }]
//   POST   /api/follows/:userId   → follow   (repeat calls are fine)
//   DELETE /api/follows/:userId   → unfollow (repeat calls are fine)
//
// Members in a block (either way) can't follow each other; blocking removes
// the follows between them (worker/routes/blocks.js).
import { Hono } from "hono";
import { all, first } from "../lib/db.js";
import { blockedBetween } from "../lib/blocks.js";

export const CANT_FOLLOW = "You can't follow this member.";

const follows = new Hono();
const parseId = (v) => (/^\d{1,15}$/.test(String(v ?? "")) && Number(v) > 0 ? Number(v) : null);

follows.get("/", async (c) => {
  const rows = await all(c.env.DB,
    `SELECT u.id, u.username, u.avatar_url, f.created_at AS followed_at
     FROM follows f JOIN users u ON u.id = f.followed_id
     WHERE f.follower_id = ?1 AND u.deleted_at IS NULL AND u.is_banned = 0
     ORDER BY f.created_at DESC`, c.get("userId"));
  return c.json(rows);
});

follows.post("/:userId", async (c) => {
  const me = c.get("userId");
  const other = parseId(c.req.param("userId"));
  if (!other) return c.json({ error: "User not found" }, 404);
  if (other === me) return c.json({ error: "You can't follow yourself." }, 400);
  const target = await first(c.env.DB, "SELECT id FROM users WHERE id = ?1 AND deleted_at IS NULL AND is_banned = 0", other);
  if (!target) return c.json({ error: "User not found" }, 404);
  if (await blockedBetween(c.env.DB, me, other)) return c.json({ error: CANT_FOLLOW }, 403);
  await c.env.DB.prepare("INSERT INTO follows (follower_id, followed_id) VALUES (?1, ?2) ON CONFLICT DO NOTHING").bind(me, other).run();
  return c.json({ following: true });
});

follows.delete("/:userId", async (c) => {
  const other = parseId(c.req.param("userId"));
  if (!other) return c.json({ error: "User not found" }, 404);
  await c.env.DB.prepare("DELETE FROM follows WHERE follower_id = ?1 AND followed_id = ?2").bind(c.get("userId"), other).run();
  return c.json({ following: false });
});

export default follows;
