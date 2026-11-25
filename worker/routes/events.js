// /api/events — Georgian conventions, meetups and photoshoots.
//
//   GET /api/events       → upcoming events, soonest first, each with how many
//                           live listings are tagged for it
//   GET /api/events/:id   → one event (past ones too). Its listings come from
//                           GET /api/listings?event=:id
//
// Admins add and edit events in the admin dashboard (/api/admin/events).
// Behind apiGate, like the rest of the marketplace.
import { Hono } from "hono";
import { all, first } from "../lib/db.js";
import { EVENT_COLUMNS, UPCOMING_SQL, EVENT_NOT_FOUND } from "../lib/events.js";

const events = new Hono();
const parseId = (v) => (/^\d{1,15}$/.test(String(v ?? "")) && Number(v) > 0 ? Number(v) : null);

// Live listings tagged for event `e` (same visibility as the catalog).
const LISTING_COUNT_SQL = `(SELECT count(*) FROM listings l JOIN users u ON u.id = l.seller_id
  WHERE l.event_id = e.id AND l.is_active = 1 AND l.status = 'active' AND l.is_flagged = 0
    AND u.is_banned = 0 AND u.deleted_at IS NULL) AS listing_count`;

events.get("/", async (c) => {
  const rows = await all(c.env.DB,
    `SELECT ${EVENT_COLUMNS}, ${LISTING_COUNT_SQL}, ${UPCOMING_SQL} AS upcoming
     FROM events e WHERE ${UPCOMING_SQL}
     ORDER BY e.starts_on, e.id LIMIT 50`);
  return c.json(rows.map((e) => ({ ...e, upcoming: !!e.upcoming })));
});

events.get("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: EVENT_NOT_FOUND }, 404);
  const e = await first(c.env.DB,
    `SELECT ${EVENT_COLUMNS}, ${LISTING_COUNT_SQL}, ${UPCOMING_SQL} AS upcoming FROM events e WHERE e.id = ?1`, id);
  if (!e) return c.json({ error: EVENT_NOT_FOUND }, 404);
  return c.json({ ...e, upcoming: !!e.upcoming });
});

export default events;
