// /api/favorites — a user's saved listings (port of server/routes/favorites.js).
// Behind apiGate (logged-in VIP/ADMIN, or anyone once PUBLIC_LAUNCH=true).
// Changes: listing_id is validated and must be a visible, live listing (the old
// server hit a database error → 500 for unknown ids); favourites of hidden
// (banned/deleted) sellers are left out of the list.
import { Hono } from "hono";
import { IMAGES_SQL, FAVORITED_COUNT_SQL, shapeListing } from "../lib/listings.js";

const favorites = new Hono();
const parseId = (v) => (Number.isSafeInteger(v) && v > 0 ? v : /^\d{1,15}$/.test(String(v ?? "")) && Number(v) > 0 ? Number(v) : null);

// GET /api/favorites
favorites.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT l.*,
            u.username AS seller_username, u.avatar_url AS seller_avatar,
            u.rating AS seller_rating, u.review_count AS seller_review_count,
            u.location AS seller_location,
            1 AS is_favorited,
            ${IMAGES_SQL}, ${FAVORITED_COUNT_SQL}
     FROM favorites f
     JOIN listings l ON l.id = f.listing_id
     JOIN users u ON u.id = l.seller_id
     WHERE f.user_id = ?1 AND u.is_banned = 0 AND u.deleted_at IS NULL
       AND l.is_flagged = 0 AND l.awaiting_payment = 0
       -- live listings, and sold ones too (shown as "sold" instead of vanishing)
       AND ((l.status = 'active' AND l.is_active = 1) OR l.status = 'sold')
     ORDER BY f.created_at DESC, f.id DESC`
  ).bind(c.get("userId")).all();
  return c.json(results.map(shapeListing));
});

// POST /api/favorites  { listing_id }
favorites.post("/", async (c) => {
  let body = {};
  try { body = (await c.req.json()) || {}; } catch { /* handled below */ }
  const listingId = parseId(body.listing_id);
  if (!listingId) return c.json({ error: "listing_id required" }, 400);
  const row = await c.env.DB.prepare(
    `INSERT INTO favorites (user_id, listing_id)
     SELECT ?1, l.id FROM listings l JOIN users u ON u.id = l.seller_id
     WHERE l.id = ?2 AND l.status <> 'deleted' AND l.awaiting_payment = 0 AND u.is_banned = 0 AND u.deleted_at IS NULL
     ON CONFLICT DO NOTHING
     RETURNING id`
  ).bind(c.get("userId"), listingId).first();
  if (!row) {
    const exists = await c.env.DB.prepare("SELECT 1 AS ok FROM favorites WHERE user_id = ?1 AND listing_id = ?2").bind(c.get("userId"), listingId).first();
    if (!exists) return c.json({ error: "Listing not found" }, 404);
  }
  return c.json({ success: true }, 201);
});

// DELETE /api/favorites/:listingId
favorites.delete("/:listingId", async (c) => {
  const listingId = parseId(c.req.param("listingId"));
  if (!listingId) return c.json({ error: "Invalid listing id" }, 400);
  await c.env.DB.prepare("DELETE FROM favorites WHERE user_id = ?1 AND listing_id = ?2").bind(c.get("userId"), listingId).run();
  return c.json({ success: true });
});

export default favorites;
