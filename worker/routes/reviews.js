// /api/reviews — seller and buyer reviews (port of server/routes/reviews.js).
//
// Behind apiGate (logged-in VIP/ADMIN, or everyone once PUBLIC_LAUNCH=true).
// Routes and response shapes are unchanged for the frontend (api.reviews).
//
// Changes compared with the old Express server:
//   - Only people who actually talked about the listing may review each
//     other: there must be a conversation between them about that listing in
//     which BOTH sides sent at least one message (before, a buyer could open a
//     conversation and immediately review a seller who never replied).
//   - Deleted accounts cannot be reviewed; reviews written by deleted
//     accounts show "Deleted User" and no avatar.
//   - Comments are limited to MAX_COMMENT_LENGTH characters.
//   - Saving the review and recalculating the average rating happen
//     all-or-nothing (D1 batch).
//   - Per-account rate limit; invalid user ids → 400 (the old server → 500).
import { Hono } from "hono";
import { first, all } from "../lib/db.js";
import { hitLimit } from "../lib/rateLimit.js";

export const MAX_COMMENT_LENGTH = 1000;
const REVIEWS_PER_HOUR = 30;
const HOUR = 60 * 60 * 1000;
const NOT_ELIGIBLE = "You can only review people you dealt with on this listing.";

const reviews = new Hono();

const parseId = (v) =>
  Number.isSafeInteger(v) && v > 0 ? v : /^\d{1,15}$/.test(String(v ?? "")) && Number(v) > 0 ? Number(v) : null;

async function readJson(c) {
  try {
    const body = await c.req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : {};
  } catch {
    return {};
  }
}

const LIST_SQL = (where) => `
  SELECT r.*,
         CASE WHEN u.deleted_at IS NOT NULL THEN 'Deleted User' ELSE u.username END AS reviewer_username,
         CASE WHEN u.deleted_at IS NOT NULL THEN NULL ELSE u.avatar_url END AS reviewer_avatar,
         l.title AS listing_title, l.id AS listing_id
  FROM reviews r
  JOIN users u ON u.id = r.reviewer_id
  LEFT JOIN listings l ON l.id = r.listing_id
  WHERE ${where}
  ORDER BY r.created_at DESC, r.id DESC`;

// GET /api/reviews/buyer/:userId — reviews this user received as a BUYER.
reviews.get("/buyer/:userId", async (c) => {
  const userId = parseId(c.req.param("userId"));
  if (!userId) return c.json({ error: "Invalid user id" }, 400);
  return c.json(await all(c.env.DB, LIST_SQL("r.buyer_id = ?1 AND r.review_type = 'buyer'"), userId));
});

// GET /api/reviews/:userId — reviews this user received as a SELLER.
reviews.get("/:userId", async (c) => {
  const userId = parseId(c.req.param("userId"));
  if (!userId) return c.json({ error: "Invalid user id" }, 400);
  return c.json(await all(c.env.DB, LIST_SQL("r.seller_id = ?1 AND r.review_type = 'seller'"), userId));
});

// POST /api/reviews
// { listing_id, rating 1–5, comment?, review_type: "seller" (default) + seller_id
//   | review_type: "buyer" + buyer_id }
// A second review of the same listing by the same person replaces the first.
reviews.post("/", async (c) => {
  const db = c.env.DB;
  const me = c.get("userId");
  const limit = await hitLimit(c, `review:${me}`, HOUR, REVIEWS_PER_HOUR);
  if (limit.limited) {
    c.header("Retry-After", String(limit.retryAfter));
    return c.json({ error: "Too many reviews. Please try again later." }, 429);
  }

  const data = await readJson(c);
  const reviewType = data.review_type ?? "seller";
  if (reviewType !== "seller" && reviewType !== "buyer") {
    return c.json({ error: "review_type must be 'seller' or 'buyer'" }, 400);
  }
  const rating = data.rating;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return c.json({ error: "rating must be a whole number from 1 to 5" }, 400);
  }
  if (data.comment != null && typeof data.comment !== "string") return c.json({ error: "Invalid comment" }, 400);
  const comment = typeof data.comment === "string" ? data.comment.trim() : "";
  if (comment.length > MAX_COMMENT_LENGTH) {
    return c.json({ error: `Comment is too long (maximum ${MAX_COMMENT_LENGTH} characters).` }, 400);
  }
  const listingId = parseId(data.listing_id);
  if (!listingId) return c.json({ error: "listing_id required" }, 400);

  // Seller review: I (the buyer) rate the seller. Buyer review: I (the seller) rate the buyer.
  let sellerId, buyerId, otherId;
  if (reviewType === "seller") {
    sellerId = parseId(data.seller_id);
    if (!sellerId) return c.json({ error: "seller_id required" }, 400);
    buyerId = me;
    otherId = sellerId;
  } else {
    buyerId = parseId(data.buyer_id);
    if (!buyerId) return c.json({ error: "buyer_id required" }, 400);
    sellerId = me;
    otherId = buyerId;
  }
  if (otherId === me) return c.json({ error: "Cannot review yourself" }, 400);

  const listing = await first(db, "SELECT seller_id FROM listings WHERE id = ?1", listingId);
  if (!listing) return c.json({ error: "Listing not found" }, 404);
  if (listing.seller_id !== sellerId) return c.json({ error: NOT_ELIGIBLE }, 403);

  // Both sides must have written in a conversation about this listing, and
  // the reviewed account must still exist.
  const eligible = await first(
    db,
    `SELECT 1 AS ok FROM conversations cv
     JOIN users other ON other.id = ?4
     WHERE cv.listing_id = ?1 AND cv.buyer_id = ?2 AND cv.seller_id = ?3
       AND other.deleted_at IS NULL
       AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = cv.id AND m.sender_id = cv.buyer_id)
       AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = cv.id AND m.sender_id = cv.seller_id)
     LIMIT 1`,
    listingId, buyerId, sellerId, otherId
  );
  if (!eligible) return c.json({ error: NOT_ELIGIBLE }, 403);

  const now = new Date().toISOString();
  const upsert = db.prepare(
    `INSERT INTO reviews (listing_id, reviewer_id, seller_id, buyer_id, rating, comment, review_type, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
     ON CONFLICT (listing_id, reviewer_id, review_type)
       DO UPDATE SET rating = excluded.rating, comment = excluded.comment, created_at = excluded.created_at
     RETURNING *`
  ).bind(listingId, me, sellerId, reviewType === "seller" ? null : buyerId, rating, comment || null, reviewType, now);

  const stats = reviewType === "seller"
    ? db.prepare(
        `UPDATE users SET
           rating       = (SELECT round(avg(rating), 2) FROM reviews WHERE seller_id = ?1 AND review_type = 'seller'),
           review_count = (SELECT count(*) FROM reviews WHERE seller_id = ?1 AND review_type = 'seller')
         WHERE id = ?1
         RETURNING rating, review_count`
      ).bind(sellerId)
    : db.prepare(
        `UPDATE users SET
           buyer_rating       = (SELECT round(avg(rating), 2) FROM reviews WHERE buyer_id = ?1 AND review_type = 'buyer'),
           buyer_review_count = (SELECT count(*) FROM reviews WHERE buyer_id = ?1 AND review_type = 'buyer')
         WHERE id = ?1
         RETURNING buyer_rating AS rating, buyer_review_count AS review_count`
      ).bind(buyerId);

  const [saved, updated] = await db.batch([upsert, stats]);
  const review = saved.results[0];
  const s = updated.results[0];
  return c.json(
    reviewType === "seller"
      ? { review, seller_rating: Number(s.rating), seller_review_count: Number(s.review_count) }
      : { review, buyer_rating: Number(s.rating), buyer_review_count: Number(s.review_count) },
    201
  );
});

export default reviews;
