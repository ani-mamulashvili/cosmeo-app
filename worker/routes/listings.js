// /api/listings — marketplace listings (port of server/routes/listings.js).
//
// Behind apiGate: every route needs a logged-in VIP/ADMIN account (or any
// account once PUBLIC_LAUNCH=true), exactly like the old server's gate.
// Response shapes match the old API (booleans, arrays, numbers restored from
// D1's 0/1 and JSON text). Changes from the old server:
//   - Photos: a new listing may only use photos ITS SELLER uploaded (R2
//     metadata) that no other listing uses — the old server accepted any
//     /api/media URL, so deleting such a listing deleted someone else's photo.
//   - The 3-active-listing beta limit is enforced atomically in the INSERT /
//     UPDATE itself (no race), and ADMIN accounts are exempt everywhere.
//   - Listings of banned or deleted sellers are hidden from other users.
//   - Ids, paging and search input validated; LIKE wildcards escaped.
import { Hono } from "hono";
import { z } from "zod";
import { validateListingTitle } from "../../shared/titleValidation.js";
import { hasTooManyDecimals } from "../../shared/price.js";
import { bool, salesCountSql } from "../lib/db.js";
import { viewerIsAdmin } from "../middleware/auth.js";
import { IMAGES_SQL, FAVORITED_COUNT_SQL, shapeListing, containsSql, UPLOAD_KEY_RE } from "../lib/listings.js";
import { mediaKeyFromUrl, deleteMediaUrl } from "../lib/media.js";
import { MAX_IMAGES_PER_LISTING } from "./upload.js";
import { notBlockedBy } from "../lib/blocks.js";
import { paymentsEnabled } from "../lib/bog.js";
import { notifyFollowers } from "../lib/follows.js";
import { checkListingEvent } from "../lib/events.js";

const BETA_ACTIVE_LISTING_LIMIT = 3;
// Only free listings count toward the 3: paid extra listings have paid_until set.
const FREE_ACTIVE = "is_active = 1 AND paid_until IS NULL";
// A boosted listing is shown first in the catalog while boosted_until is ahead.
const IS_BOOSTED_SQL = "(l.boosted_until IS NOT NULL AND l.boosted_until > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";
const RENTAL_DURATIONS = ["1_day", "3_days", "1_week", "custom"];
const DELIVERY_METHODS = ["pickup", "shipping", "both"];
const INCLUDED_ITEM_OPTIONS = ["costume", "wig", "shoes", "props", "armor", "accessories", "other"];
const CATEGORIES = ["outfit", "wig", "shoes", "prop", "crafting", "accessories", "collectibles"];
const MONEY_MAX = 1_000_000;
// P17: at most two decimals (lari and tetri); the sell form checks the same.
const TWO_DECIMALS = [(v) => v == null || !hasTooManyDecimals(v), "Prices can have at most 2 decimal places"];

// Same rules and messages as the old server (zod), plus upper bounds on free
// text so one request can't store megabytes.
const createListingSchema = z.object({
  title: z.string().superRefine((val, ctx) => {
    const error = validateListingTitle(val);
    if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, message: error });
  }),
  description: z.string().min(10, "Description must be at least 10 characters").max(5000, "Description must be 5000 characters or fewer"),
  category: z.enum(CATEGORIES, { errorMap: () => ({ message: "Select a valid category" }) }),
  is_for_sale: z.boolean(),
  is_for_rent: z.boolean(),
  price: z.number().positive("Sale price must be greater than 0").max(MONEY_MAX).nullable().optional().refine(...TWO_DECIMALS),
  rent_price: z.number().positive("Rental price must be greater than 0").max(MONEY_MAX).nullable().optional().refine(...TWO_DECIMALS),
  fandom: z.string().max(100, "Fandom must be 100 characters or fewer").optional().default(""),
  brand: z.string().max(255, "Brand must be 255 characters or fewer").optional().default(""),
  size: z.string().max(50).optional().default(""),
  condition: z.string().max(50).optional().default(""),
  location: z.string().max(150, "Location must be 150 characters or fewer").optional().default(""),
  images: z.array(z.string().max(300)).min(1, "At least one image is required").max(MAX_IMAGES_PER_LISTING, `Maximum ${MAX_IMAGES_PER_LISTING} images per listing`),
  deposit_amount: z.number().positive("Security deposit must be greater than 0").max(MONEY_MAX).nullable().optional().refine(...TWO_DECIMALS),
  rental_duration: z.enum(RENTAL_DURATIONS).nullable().optional(),
  rental_duration_custom: z.string().max(100).optional().default(""),
  height_range: z.string().max(100).optional().default(""),
  measurements: z.string().max(1000).optional().default(""),
  shoe_size: z.string().max(20).optional().default(""),
  included_items: z.array(z.enum(INCLUDED_ITEM_OPTIONS)).max(INCLUDED_ITEM_OPTIONS.length).optional().default([]),
  care_instructions: z.string().max(2000).optional().default(""),
  delivery_method: z.enum(DELIVERY_METHODS).nullable().optional(),
  damage_policy: z.string().max(2000).optional().default(""),
  // Optional "for event X" tag (an upcoming event; see lib/events.js).
  event_id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable().optional().default(null),
})
  .refine((d) => d.is_for_sale || d.is_for_rent, { message: "Must be listed for sale or for rent (or both)" })
  .refine((d) => !d.is_for_sale || (d.price != null && d.price > 0), { message: "Sale price required when listing for sale", path: ["price"] })
  .refine((d) => !d.is_for_rent || (d.rent_price != null && d.rent_price > 0), { message: "Daily rental price required when listing for rent", path: ["rent_price"] })
  .refine((d) => !d.is_for_rent || (d.deposit_amount != null && d.deposit_amount > 0), { message: "Refundable security deposit is required for rental listings", path: ["deposit_amount"] })
  .refine((d) => !d.is_for_rent || !!d.rental_duration, { message: "Rental duration is required for rental listings", path: ["rental_duration"] })
  .refine((d) => !d.is_for_rent || d.rental_duration !== "custom" || d.rental_duration_custom.trim().length > 0, { message: "Please specify the custom rental duration", path: ["rental_duration_custom"] })
  // Every listing says how it is handed over: pickup, shipping, or both. How the
  // two people then arrange delivery and payment is up to them.
  .refine((d) => !!d.delivery_method, { message: "Please choose how the buyer gets the item: pickup, shipping, or both.", path: ["delivery_method"] });

// Catalog filters: standard sizes and brand codes (src/pages/marketplace/sell/sellOptions.js).
const FILTER_SIZES = ["XS", "S", "M", "L", "XL", "2XL"];

const listings = new Hono();

// ── helpers ──────────────────────────────────────────────────────────────────

// "Did the viewer (?n) heart listing l?" as a 0/1 column named is_favorited.
const isFavoritedSql = (param) =>
  `EXISTS (SELECT 1 FROM favorites fv WHERE fv.user_id = ?${param} AND fv.listing_id = l.id) AS is_favorited`;

const parseId = (raw) => (/^\d{1,15}$/.test(raw || "") && Number(raw) > 0 ? Number(raw) : null);

function paging(c, { def = 20, max = 100 } = {}) {
  const limit = Number.parseInt(c.req.query("limit") ?? String(def), 10);
  const offset = Number.parseInt(c.req.query("offset") ?? "0", 10);
  return {
    limit: Number.isFinite(limit) ? Math.min(Math.max(limit, 1), max) : def,
    offset: Number.isFinite(offset) ? Math.min(Math.max(offset, 0), 100000) : 0,
  };
}

async function readJson(c) {
  try {
    const body = await c.req.json();
    return body && typeof body === "object" ? body : {};
  } catch {
    return {};
  }
}

const all = async (db, sql, ...params) => (await db.prepare(sql).bind(...params).all()).results;
const first = (db, sql, ...params) => db.prepare(sql).bind(...params).first();

// Public visibility of a seller's listings to OTHER users.
const SELLER_VISIBLE = "u.is_banned = 0 AND u.deleted_at IS NULL";

async function isAdminUser(db, userId) {
  const u = await first(db, "SELECT access_status FROM users WHERE id = ?1", userId);
  return u?.access_status === "ADMIN";
}

// ── browsing ─────────────────────────────────────────────────────────────────

// GET /api/listings?search&category&filter&size&brand&city&max_price&ships&event&sort&limit&offset
listings.get("/", async (c) => {
  const search = (c.req.query("search") || "").trim().slice(0, 100);
  const category = c.req.query("category") || "";
  const filter = c.req.query("filter") || "";
  const { limit, offset } = paging(c);
  // Listings hidden by moderation (is_flagged) never show in the catalog.
  const where = ["l.is_active = 1", "l.status = 'active'", "l.is_flagged = 0", SELLER_VISIBLE];
  const params = [];
  if (search) {
    params.push(search);
    const p = `?${params.length}`;
    where.push(`(${containsSql("l.title", p)} OR ${containsSql("l.fandom", p)} OR ${containsSql("l.description", p)})`);
  }
  if (category) { params.push(category.slice(0, 50)); where.push(`l.category = ?${params.length}`); }
  // Listings of members the viewer blocked are hidden from them.
  if (c.get("userId")) { params.push(c.get("userId")); where.push(notBlockedBy(params.length)); }
  // "Ships across Georgia" filter. Listings from before this option existed count as meet-in-person.
  if (c.req.query("ships") === "1") where.push("l.delivery_method IN ('shipping', 'both')");
  // Size (XS–2XL) and brand filters.
  const size = c.req.query("size") || "";
  if (FILTER_SIZES.includes(size)) { params.push(size); where.push(`l.size = ?${params.length}`); }
  const brand = (c.req.query("brand") || "").slice(0, 50);
  if (/^[a-z_]+$/.test(brand)) { params.push(brand); where.push(`l.brand = ?${params.length}`); }
  // City and maximum price (the catalog's filter sheet). Done here, not in the
  // browser, so they apply to every listing and not just the loaded page. The
  // city is the listing's own; the seller's profile city only when it has none.
  const city = (c.req.query("city") || "").trim().slice(0, 100);
  if (city) {
    params.push(city);
    where.push(`lower(coalesce(nullif(trim(l.location), ''), u.location, '')) = lower(?${params.length})`);
  }
  const maxPrice = Number(c.req.query("max_price"));
  if (c.req.query("max_price") && Number.isFinite(maxPrice) && maxPrice >= 0) {
    params.push(Math.min(maxPrice, MONEY_MAX));
    where.push(`coalesce(l.price, l.rent_price, 0) <= ?${params.length}`);
  }
  // Listings tagged for one event (the event page).
  const eventId = parseId(c.req.query("event"));
  if (eventId) { params.push(eventId); where.push(`l.event_id = ?${params.length}`); }
  // Browse sends "rentals" / "sale" / "under50"; old display values still accepted.
  if (filter === "rentals" || filter === "Rentals") where.push("l.is_for_rent = 1");
  else if (filter === "sale" || filter === "For Sale") where.push("l.is_for_sale = 1");
  else if (filter === "under50" || filter === "Under $50") where.push("l.is_for_sale = 1 AND l.price < 50");
  // Sorting: newest (boosted first), or by price — a listing's price is its
  // sale price, or its rental price per day when it's only for rent.
  const sort = c.req.query("sort") || "";
  const PRICE = "coalesce(l.price, l.rent_price)";
  const order = sort === "price_asc" ? `${PRICE} ASC, l.id DESC`
    : sort === "price_desc" ? `${PRICE} DESC, l.id DESC`
    : `${IS_BOOSTED_SQL} DESC, l.is_featured DESC, l.created_at DESC, l.id DESC`;
  // Has the viewer hearted each listing? (so the card's heart shows filled)
  params.push(c.get("userId") ?? 0);
  const viewerParam = params.length;
  params.push(limit, offset);
  const rows = await all(c.env.DB,
    `SELECT l.*,
            u.username AS seller_username, u.avatar_url AS seller_avatar, u.rating AS seller_rating,
            u.review_count AS seller_review_count, u.location AS seller_location,
            u.is_verified AS seller_is_verified, u.account_type AS seller_account_type,
            ${IMAGES_SQL}, ${FAVORITED_COUNT_SQL}, ${IS_BOOSTED_SQL} AS is_boosted,
            ${isFavoritedSql(viewerParam)}
     FROM listings l JOIN users u ON u.id = l.seller_id
     WHERE ${where.join(" AND ")}
     ORDER BY ${order}
     LIMIT ?${params.length - 1} OFFSET ?${params.length}`, ...params);
  return c.json(rows.map(shapeListing));
});

// GET /api/listings/me — the seller's own listings (all statuses except deleted).
listings.get("/me", async (c) => {
  const rows = await all(c.env.DB,
    `SELECT l.*, ${IMAGES_SQL}, ${FAVORITED_COUNT_SQL}, ${IS_BOOSTED_SQL} AS is_boosted
     FROM listings l
     WHERE l.seller_id = ?1 AND l.status <> 'deleted'
     ORDER BY l.created_at DESC, l.id DESC`, c.get("userId"));
  return c.json(rows.map(shapeListing));
});

// GET /api/listings/user/:userId — a seller's listings for their public page:
// others see live and sold listings only (never switched-off or flagged ones);
// the seller sees all of their own except deleted.
listings.get("/user/:userId", async (c) => {
  const sellerId = parseId(c.req.param("userId"));
  if (!sellerId) return c.json([]);
  const self = sellerId === c.get("userId");
  const rows = await all(c.env.DB,
    `SELECT l.*, u.is_verified AS seller_is_verified, u.account_type AS seller_account_type, ${IMAGES_SQL}, ${FAVORITED_COUNT_SQL},
            ${isFavoritedSql(2)}
     FROM listings l JOIN users u ON u.id = l.seller_id
     WHERE l.seller_id = ?1 AND l.status <> 'deleted'
       ${self ? "" : `AND ${SELLER_VISIBLE} AND l.is_flagged = 0 AND (l.status = 'sold' OR l.is_active = 1)`}
     ORDER BY l.created_at DESC, l.id DESC`, sellerId, c.get("userId") ?? 0);
  return c.json(rows.map(shapeListing));
});

// GET /api/listings/:id/buyers — users who messaged about the listing (seller only).
listings.get("/:id/buyers", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Listing not found" }, 404);
  const userId = c.get("userId");
  const listing = await first(c.env.DB, "SELECT seller_id FROM listings WHERE id = ?1", id);
  if (!listing || listing.seller_id !== userId) return c.json({ error: "Not authorized" }, 403);
  const rows = await all(c.env.DB,
    `SELECT DISTINCT u.id, u.username, u.avatar_url
     FROM conversations c JOIN users u ON u.id = c.buyer_id
     WHERE c.listing_id = ?1 AND c.buyer_id <> ?2 AND u.deleted_at IS NULL
     ORDER BY u.username`, id, userId);
  return c.json(rows);
});

// GET /api/listings/:id — one listing (+ is_favorited); counts a view.
listings.get("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Listing not found" }, 404);
  const userId = c.get("userId");
  const db = c.env.DB;
  const row = await first(db,
    `SELECT l.*,
            u.username AS seller_username, u.avatar_url AS seller_avatar, u.rating AS seller_rating,
            u.review_count AS seller_review_count, u.bio AS seller_bio, ${salesCountSql("u")} AS seller_sales, u.created_at AS seller_created_at,
            u.location AS seller_location, u.is_verified AS seller_is_verified, u.account_type AS seller_account_type,
            u.is_banned AS seller_is_banned, u.deleted_at AS seller_deleted_at,
            ${IMAGES_SQL}, ${FAVORITED_COUNT_SQL}, ${IS_BOOSTED_SQL} AS is_boosted,
            EXISTS (SELECT 1 FROM favorites WHERE user_id = ?2 AND listing_id = l.id) AS is_favorited,
            ev.title AS event_title, ev.starts_on AS event_starts_on, ev.ends_on AS event_ends_on
     FROM listings l JOIN users u ON u.id = l.seller_id
     LEFT JOIN events ev ON ev.id = l.event_id
     WHERE l.id = ?1 AND l.status <> 'deleted'`, id, userId ?? 0);
  if (!row) return c.json({ error: "Listing not found" }, 404);
  const isOwner = row.seller_id === userId;
  // Admins may look at everything below (to check reports); members may not.
  const isAdmin = !isOwner && viewerIsAdmin(c);
  const hidden =
    bool(row.awaiting_payment) ||                       // waiting to be paid for
    bool(row.is_flagged) ||                             // hidden by moderation
    (!bool(row.is_active) && row.status !== "sold") ||  // switched off by its seller (sold stays visible)
    bool(row.seller_is_banned) || Boolean(row.seller_deleted_at); // suspended / deleted seller
  if (hidden && !isOwner && !isAdmin) return c.json({ error: "Listing not found" }, 404);
  // Views count real visitors only (not the seller, not admins).
  if (!isOwner && !isAdmin) {
    const views = db.prepare("UPDATE listings SET views = views + 1 WHERE id = ?1").bind(id).run()
      .catch((err) => console.error("[listings] view count failed:", err?.message));
    try { c.executionCtx.waitUntil(views); } catch { await views; }
  }
  // May this viewer rate the seller? Same rule as POST /api/reviews: a
  // conversation about this listing in which both of them wrote.
  let canReview = false;
  if (userId && !isOwner) {
    canReview = Boolean(await first(db,
      `SELECT 1 AS ok FROM conversations cv
       WHERE cv.listing_id = ?1 AND cv.buyer_id = ?2 AND cv.seller_id = ?3
         AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = cv.id AND m.sender_id = cv.buyer_id)
         AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = cv.id AND m.sender_id = cv.seller_id)
       LIMIT 1`, id, userId, row.seller_id));
  }
  const { seller_deleted_at: _omit, ...listing } = row;
  return c.json({ ...shapeListing(listing), can_review_seller: canReview });
});

// ── create ───────────────────────────────────────────────────────────────────

// Every photo must be a fresh upload by THIS seller, used by no other listing.
async function checkImages(c, urls) {
  const userId = String(c.get("userId"));
  if (new Set(urls).size !== urls.length) return "The same photo was added twice.";
  for (const url of urls) {
    const key = mediaKeyFromUrl(url);
    if (!key || !UPLOAD_KEY_RE.test(key)) return "Please upload at least one photo before publishing.";
    const obj = await c.env.MEDIA.head(key);
    if (!obj || obj.customMetadata?.uploaderId !== userId) return "One of the photos could not be found. Please upload it again.";
  }
  const used = await first(c.env.DB,
    `SELECT count(*) AS n FROM listing_images WHERE image_url IN (${urls.map((_, i) => `?${i + 1}`).join(",")})`, ...urls);
  if (used.n > 0) return "One of the photos is already used by another listing. Please upload it again.";
  return null;
}

// The listing's columns in a fixed order (create and edit). Rental-only fields
// are stored only for rentals; the handover method for every listing.
const LISTING_COLUMNS = [
  "title", "description", "price", "rent_price", "is_for_rent", "is_for_sale",
  "category", "fandom", "brand", "size", "condition", "location",
  "deposit_amount", "rental_duration", "rental_duration_custom",
  "height_range", "measurements", "shoe_size", "included_items",
  "care_instructions", "delivery_method", "damage_policy", "event_id",
];
function columnValues(d) {
  const rent = d.is_for_rent;
  return [
    d.title.trim(), d.description, d.is_for_sale ? d.price : null, rent ? d.rent_price : null,
    rent ? 1 : 0, d.is_for_sale ? 1 : 0, d.category, d.fandom, d.brand, d.size, d.condition, d.location,
    rent ? d.deposit_amount : null, rent ? d.rental_duration : null,
    rent && d.rental_duration === "custom" ? d.rental_duration_custom : null,
    rent ? (d.height_range || null) : null, rent ? (d.measurements || null) : null, rent ? (d.shoe_size || null) : null,
    JSON.stringify(rent ? d.included_items : []),
    rent ? (d.care_instructions || null) : null, d.delivery_method, rent ? (d.damage_policy || null) : null,
    d.event_id ?? null,
  ];
}

// POST /api/listings
listings.post("/", async (c) => {
  const db = c.env.DB;
  const userId = c.get("userId");
  const me = await first(db, "SELECT email_verified, access_status FROM users WHERE id = ?1", userId);
  if (!bool(me?.email_verified)) return c.json({ error: "email_not_verified" }, 403);
  const isAdmin = me.access_status === "ADMIN";
  const body = await readJson(c);
  // Over the free limit, { extra: true } creates it hidden until the extra
  // listing is paid for (only while payments are switched on).
  const extra = body.extra === true && paymentsEnabled(c.env) && !isAdmin;
  if (!isAdmin && !extra) {
    const n = await first(db, `SELECT count(*) AS n FROM listings WHERE seller_id = ?1 AND ${FREE_ACTIVE}`, userId);
    if (n.n >= BETA_ACTIVE_LISTING_LIMIT) return c.json({ error: "listing_limit_reached" }, 403);
  }

  const parsed = createListingSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.errors[0];
    return c.json({ error: firstIssue.message, details: parsed.error.errors }, 400);
  }
  const d = parsed.data;
  const imageError = await checkImages(c, d.images);
  if (imageError) return c.json({ error: imageError }, 400);
  const eventError = await checkListingEvent(db, d.event_id);
  if (eventError) return c.json({ error: eventError }, 400);

  // An "extra" request under the free limit simply makes a normal listing.
  const freeCount = (await first(db, `SELECT count(*) AS n FROM listings WHERE seller_id = ?1 AND ${FREE_ACTIVE}`, userId)).n;
  const needsPayment = extra && freeCount >= BETA_ACTIVE_LISTING_LIMIT;
  const values = [userId, ...columnValues(d), isAdmin ? 1 : 0, BETA_ACTIVE_LISTING_LIMIT, needsPayment ? 1 : 0];
  // ?1 = seller, ?2… = LISTING_COLUMNS, then admin / limit / needs-payment.
  const n = LISTING_COLUMNS.length;
  const [ADMIN, LIMIT, PAY] = [n + 2, n + 3, n + 4].map((i) => `?${i}`);
  const marks = LISTING_COLUMNS.map((_, i) => `?${i + 2}`).join(", ");
  // The beta limit is re-checked INSIDE the insert, so two parallel requests
  // can't both slip under it.
  const inserted = await first(db,
    `INSERT INTO listings (seller_id, ${LISTING_COLUMNS.join(", ")}, is_active, awaiting_payment)
     SELECT ?1, ${marks}, 1 - ${PAY}, ${PAY}
     WHERE ${ADMIN} = 1 OR ${PAY} = 1 OR (SELECT count(*) FROM listings WHERE seller_id = ?1 AND ${FREE_ACTIVE}) < ${LIMIT}
     RETURNING id`, ...values);
  if (!inserted) return c.json({ error: "listing_limit_reached" }, 403);

  // Claim the photos atomically: each one is stored only if no listing uses it
  // yet (checked inside the same transaction). Two requests racing with the
  // same photos — e.g. a double-clicked "Publish" — can then never both get
  // them; the loser's half-made listing is removed again.
  const removeDraft = () => db.batch([
    db.prepare("DELETE FROM listing_images WHERE listing_id = ?1").bind(inserted.id),
    db.prepare("DELETE FROM listings WHERE id = ?1").bind(inserted.id),
  ]);
  let claimed;
  try {
    const results = await db.batch(d.images.map((url, i) =>
      db.prepare(
        `INSERT INTO listing_images (listing_id, image_url, sort_order)
         SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM listing_images WHERE image_url = ?2)`
      ).bind(inserted.id, url, i)));
    claimed = results.reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
  } catch (err) {
    await removeDraft().catch(() => {});
    throw err;
  }
  if (claimed !== d.images.length) {
    await removeDraft();
    return c.json({ error: PHOTO_TAKEN }, 409);
  }

  // Followers hear about it (a listing waiting for payment: once it's paid).
  if (!needsPayment) {
    const job = notifyFollowers(c.env, userId, inserted.id);
    try { c.executionCtx.waitUntil(job); } catch { await job; }
  }
  const full = await first(db,
    `SELECT l.*, u.username AS seller_username, u.location AS seller_location,
            u.rating AS seller_rating, u.review_count AS seller_review_count, ${IMAGES_SQL}
     FROM listings l JOIN users u ON u.id = l.seller_id WHERE l.id = ?1`, inserted.id);
  return c.json(shapeListing(full), 201);
});

// ── seller actions ───────────────────────────────────────────────────────────

const PHOTO_TAKEN = "One of the photos is already used by another listing. Please upload it again.";

// PATCH /api/listings/:id — the seller edits their listing, with the same
// rules as creating one. The photo list replaces the old one: kept photos
// stay, new ones must be the seller's own unused uploads, removed ones are
// deleted from storage afterwards. Deleted listings can't be edited; a listing
// under moderator review stays under review.
listings.patch("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Not found or not authorized" }, 404);
  const db = c.env.DB;
  const userId = c.get("userId");
  const own = await first(db, "SELECT id, event_id FROM listings WHERE id = ?1 AND seller_id = ?2 AND status <> 'deleted'", id, userId);
  if (!own) return c.json({ error: "Not found or not authorized" }, 404);

  const parsed = createListingSchema.safeParse(await readJson(c));
  if (!parsed.success) {
    const firstIssue = parsed.error.errors[0];
    return c.json({ error: firstIssue.message, details: parsed.error.errors }, 400);
  }
  const d = parsed.data;
  if (new Set(d.images).size !== d.images.length) return c.json({ error: "The same photo was added twice." }, 400);
  const eventError = await checkListingEvent(db, d.event_id, own.event_id);
  if (eventError) return c.json({ error: eventError }, 400);
  const oldUrls = (await all(db, "SELECT image_url FROM listing_images WHERE listing_id = ?1", id)).map((r) => r.image_url);
  const added = d.images.filter((u) => !oldUrls.includes(u));
  if (added.length) {
    const imageError = await checkImages(c, added);
    if (imageError) return c.json({ error: imageError }, 400);
  }

  const values = columnValues(d);
  const set = LISTING_COLUMNS.map((col, i) => `${col} = ?${i + 2}`).join(", ");
  try {
    // One transaction: update, swap the photo list, then a guard that undoes
    // everything if a new photo was taken by another listing in the meantime
    // (abs() of the smallest integer raises an error, rolling the batch back).
    await db.batch([
      db.prepare(`UPDATE listings SET ${set} WHERE id = ?1 AND status <> 'deleted'`).bind(id, ...values),
      db.prepare("DELETE FROM listing_images WHERE listing_id = ?1").bind(id),
      ...d.images.map((url, i) => db.prepare(
        `INSERT INTO listing_images (listing_id, image_url, sort_order)
         SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM listing_images WHERE image_url = ?2)`
      ).bind(id, url, i)),
      db.prepare(
        "SELECT CASE WHEN (SELECT count(*) FROM listing_images WHERE listing_id = ?1) <> ?2 THEN abs(-9223372036854775808) ELSE 0 END"
      ).bind(id, d.images.length),
    ]);
  } catch (err) {
    if (/overflow/i.test(String(err?.message))) return c.json({ error: PHOTO_TAKEN }, 409);
    throw err;
  }

  // Photos taken out of the listing are deleted from storage (not blocking).
  const removed = oldUrls.filter((u) => !d.images.includes(u));
  if (removed.length) {
    const cleanup = Promise.allSettled(removed.map((u) => deleteMediaUrl(c.env, u)));
    try { c.executionCtx.waitUntil(cleanup); } catch { await cleanup; }
  }
  const full = await first(db,
    `SELECT l.*, u.username AS seller_username, u.location AS seller_location,
            u.rating AS seller_rating, u.review_count AS seller_review_count, ${IMAGES_SQL}
     FROM listings l JOIN users u ON u.id = l.seller_id WHERE l.id = ?1`, id);
  return c.json(shapeListing(full));
});

// DELETE /api/listings/:id — the seller's soft delete; photos removed afterwards.
listings.delete("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Not found or not authorized" }, 404);
  const userId = c.get("userId");
  const db = c.env.DB;
  const urls = (await all(db,
    `SELECT li.image_url FROM listing_images li JOIN listings l ON l.id = li.listing_id
     WHERE l.id = ?1 AND l.seller_id = ?2 AND l.status <> 'deleted'`, id, userId)).map((r) => r.image_url);
  // One transaction; the image rows go only if this request deletes the listing.
  const results = await db.batch([
    db.prepare(`DELETE FROM listing_images WHERE listing_id = ?1
                AND EXISTS (SELECT 1 FROM listings WHERE id = ?1 AND seller_id = ?2 AND status <> 'deleted')`).bind(id, userId),
    db.prepare(`UPDATE listings SET is_active = 0, is_featured = 0, status = 'deleted'
                WHERE id = ?1 AND seller_id = ?2 AND status <> 'deleted' RETURNING id`).bind(id, userId),
  ]);
  if (!results.at(-1).results?.length) return c.json({ error: "Not found or not authorized" }, 404);
  const cleanup = Promise.allSettled(urls.map((u) => deleteMediaUrl(c.env, u)));
  try { c.executionCtx.waitUntil(cleanup); } catch { await cleanup; }
  return c.json({ success: true });
});

// When a seller's own listing can't change because moderators flagged it, say
// so — "Not found or not authorized" about their own listing was confusing.
const UNDER_REVIEW = "This listing is being checked by our moderators and can't be changed right now.";
async function refusalFor(db, id, userId) {
  const own = await first(db, "SELECT is_flagged FROM listings WHERE id = ?1 AND seller_id = ?2 AND status <> 'deleted'", id, userId);
  return own && bool(own.is_flagged) ? { body: { error: UNDER_REVIEW }, status: 409 } : { body: { error: "Not found or not authorized" }, status: 404 };
}

// PATCH /api/listings/:id/sold — only a live, unflagged listing can be sold.
// The seller's sales count is worked out from the listings when it is shown
// (salesCountSql in lib/db.js), so there is no counter to keep up to date.
listings.patch("/:id/sold", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Not found or not authorized" }, 404);
  const row = await first(c.env.DB,
    `UPDATE listings SET status = 'sold', is_active = 0, sold_at = ?3
     WHERE id = ?1 AND seller_id = ?2 AND status = 'active' AND is_active = 1 AND is_flagged = 0
     RETURNING id`, id, c.get("userId"), new Date().toISOString());
  if (!row) { const r = await refusalFor(c.env.DB, id, c.get("userId")); return c.json(r.body, r.status); }
  return c.json({ success: true, status: "sold" });
});

// PATCH /api/listings/:id/available — back on sale (sold → active only),
// within the beta limit (checked atomically).
listings.patch("/:id/available", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Not found or not authorized" }, 404);
  const userId = c.get("userId");
  const db = c.env.DB;
  const isAdmin = await isAdminUser(db, userId);
  if (!isAdmin) {
    const n = await first(db, `SELECT count(*) AS n FROM listings WHERE seller_id = ?1 AND ${FREE_ACTIVE}`, userId);
    if (n.n >= BETA_ACTIVE_LISTING_LIMIT) return c.json({ error: "listing_limit_reached" }, 403);
  }
  const row = await first(db,
    `UPDATE listings SET status = 'active', is_active = 1, sold_at = NULL
     WHERE id = ?1 AND seller_id = ?2 AND status = 'sold' AND is_flagged = 0
       AND (?3 = 1 OR paid_until IS NOT NULL OR (SELECT count(*) FROM listings WHERE seller_id = ?2 AND ${FREE_ACTIVE}) < ?4)
     RETURNING id`, id, userId, isAdmin ? 1 : 0, BETA_ACTIVE_LISTING_LIMIT);
  if (!row) { const r = await refusalFor(db, id, userId); return c.json(r.body, r.status); }
  return c.json({ success: true, status: "active" });
});

export default listings;
