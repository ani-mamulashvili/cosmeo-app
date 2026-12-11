// /api/notifications — a member's in-app notifications (port of
// server/routes/notifications.js). Notifications are created by the server
// (for example an admin warning); members can only read, mark read and
// dismiss their OWN notifications.
//
// Behind apiGate (logged-in VIP/ADMIN, or everyone once PUBLIC_LAUNCH=true).
// Routes and response shapes are unchanged (is_read is true/false).
import { Hono } from "hono";
import { bool, first, all } from "../lib/db.js";

const COLUMNS = "id, type, message_en, message_ka, link, is_read, created_at";
const MAX_RETURNED = 50;

const notifications = new Hono();
const parseId = (raw) => (/^\d{1,15}$/.test(raw || "") && Number(raw) > 0 ? Number(raw) : null);
const shape = (row) => ({ ...row, is_read: bool(row.is_read) });

// A notification that links to a listing ("/item/12") which can no longer be
// opened (deleted, hidden, flagged, or its seller gone) is returned with
// link: null and link_gone: true, so the app doesn't open a "not found" page.
// The seller can always open their own listing (unless deleted), the same
// rule as GET /api/listings/:id; so their link stays, e.g. on the "your listing
// is hidden" notice (bug N14).
const LINK_GONE_SQL = `(n.link LIKE '/item/%' AND NOT EXISTS (
    SELECT 1 FROM listings l JOIN users u ON u.id = l.seller_id
    WHERE '/item/' || l.id = n.link AND l.status <> 'deleted'
      AND (l.seller_id = n.user_id
        OR (l.is_flagged = 0 AND (l.status = 'sold' OR l.is_active = 1) AND u.is_banned = 0 AND u.deleted_at IS NULL))))`;

// GET /api/notifications — newest 50.
notifications.get("/", async (c) => {
  const rows = await all(
    c.env.DB,
    `SELECT n.id, n.type, n.message_en, n.message_ka, n.link, n.is_read, n.created_at, ${LINK_GONE_SQL} AS link_gone
     FROM notifications n WHERE n.user_id = ?1 ORDER BY n.created_at DESC, n.id DESC LIMIT ${MAX_RETURNED}`,
    c.get("userId")
  );
  return c.json(rows.map(({ link_gone, ...row }) => ({ ...shape(row), ...(bool(link_gone) ? { link: null, link_gone: true } : {}) })));
});

// PUT /api/notifications/read-all — every notification of mine marked read.
notifications.put("/read-all", async (c) => {
  const r = await c.env.DB.prepare("UPDATE notifications SET is_read = 1 WHERE user_id = ?1 AND is_read = 0").bind(c.get("userId")).run();
  return c.json({ ok: true, updated: r.meta?.changes ?? 0 });
});

// PUT /api/notifications/:id/read
notifications.put("/:id/read", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Invalid id" }, 400);
  const row = await first(
    c.env.DB,
    `UPDATE notifications SET is_read = 1 WHERE id = ?1 AND user_id = ?2 RETURNING ${COLUMNS}`,
    id, c.get("userId")
  );
  if (!row) return c.json({ error: "Notification not found" }, 404);
  return c.json(shape(row));
});

// DELETE /api/notifications/:id
notifications.delete("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Invalid id" }, 400);
  const row = await first(c.env.DB, "DELETE FROM notifications WHERE id = ?1 AND user_id = ?2 RETURNING id", id, c.get("userId"));
  if (!row) return c.json({ error: "Notification not found" }, 404);
  return c.json({ ok: true });
});

export default notifications;
