// /api/blocks — members block and unblock each other (migration 0007).
//
//   GET    /api/blocks            → members I blocked: [{ id, username, avatar_url, blocked_at }]
//   POST   /api/blocks/:userId    → block   (repeat calls are fine)
//   DELETE /api/blocks/:userId    → unblock (repeat calls are fine)
//
// While a block exists the two cannot message each other, and the blocker does
// not see the blocked member's listings (worker/lib/blocks.js). The blocked
// member is never told. Behind apiGate (logged-in members with full access).
import { Hono } from "hono";
import { all, first } from "../lib/db.js";

const blocks = new Hono();

const parseId = (v) => (/^\d{1,15}$/.test(String(v ?? "")) && Number(v) > 0 ? Number(v) : null);

blocks.get("/", async (c) => {
  const rows = await all(c.env.DB,
    `SELECT u.id, u.username, u.avatar_url, b.created_at AS blocked_at
     FROM blocks b JOIN users u ON u.id = b.blocked_id
     WHERE b.blocker_id = ?1 AND u.deleted_at IS NULL
     ORDER BY b.created_at DESC`, c.get("userId"));
  return c.json(rows);
});

blocks.post("/:userId", async (c) => {
  const me = c.get("userId");
  const other = parseId(c.req.param("userId"));
  if (!other) return c.json({ error: "User not found" }, 404);
  if (other === me) return c.json({ error: "You can't block yourself." }, 400);
  const exists = await first(c.env.DB, "SELECT id FROM users WHERE id = ?1 AND deleted_at IS NULL", other);
  if (!exists) return c.json({ error: "User not found" }, 404);
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?1, ?2)").bind(me, other),
    // A block ends any follow between the two, both ways.
    c.env.DB.prepare("DELETE FROM follows WHERE (follower_id = ?1 AND followed_id = ?2) OR (follower_id = ?2 AND followed_id = ?1)").bind(me, other),
  ]);
  return c.json({ blocked: true });
});

blocks.delete("/:userId", async (c) => {
  const other = parseId(c.req.param("userId"));
  if (!other) return c.json({ error: "User not found" }, 404);
  await c.env.DB.prepare("DELETE FROM blocks WHERE blocker_id = ?1 AND blocked_id = ?2").bind(c.get("userId"), other).run();
  return c.json({ blocked: false });
});

export default blocks;
