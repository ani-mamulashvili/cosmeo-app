// API response contract (Phase 2, P2.4 part 1): the fields the FRONTEND reads
// from each answer, with their types. Checked against the real Worker by
// tests/worker/leaks.test.mjs (C1 to C3).
//
// A field listed here is one a page or component reads (found in src/ when
// this was written, 2026-12-10). If a field is renamed, removed or changes
// type, C1 fails, so the frontend can't silently break. Extra fields are
// allowed (the leak checks K1 and K2 still apply to them).
//
// Types: "number" "string" "boolean" "array" "object", or "x|null".
// When the frontend stops reading a field, remove it here in the same change.

const LISTING_CARD = {
  id: "number", seller_id: "number", title: "string", images: "array", status: "string",
  price: "number|null", rent_price: "number|null", is_for_sale: "boolean", is_for_rent: "boolean",
  location: "string|null", delivery_method: "string|null", favorited_count: "number", is_favorited: "boolean",
};
const { is_favorited: _heart, ...OWN_LISTING } = LISTING_CARD;
const CATALOG_CARD = {
  ...LISTING_CARD,
  seller_location: "string|null", seller_rating: "number|null", seller_review_count: "number", is_boosted: "boolean",
};
const ITEM_PAGE = {
  ...CATALOG_CARD,
  description: "string", category: "string", condition: "string|null", fandom: "string|null", brand: "string|null",
  size: "string|null", height_range: "string|null", measurements: "string|null", shoe_size: "string|null",
  included_items: "array", care_instructions: "string|null", damage_policy: "string|null",
  deposit_amount: "number|null", rental_duration: "string|null", rental_duration_custom: "string|null",
  views: "number", sold_at: "string|null", is_active: "boolean", boosted_until: "string|null",
  event_id: "number|null", event_title: "string|null", event_starts_on: "string|null", event_ends_on: "string|null",
  seller_username: "string", seller_avatar: "string|null", seller_is_verified: "boolean", seller_account_type: "string",
  seller_created_at: "string", seller_sales: "number", can_review_seller: "boolean",
};
const EVENT_CARD = { id: "number", title: "string", kind: "string", starts_on: "string", ends_on: "string|null", place: "string", cover_url: "string|null" };
const REVIEW = {
  id: "number", rating: "number", comment: "string|null", created_at: "string",
  reviewer_username: "string", reviewer_avatar: "string|null", listing_title: "string|null",
};
const MEMBER_ROW = { id: "number", username: "string", avatar_url: "string|null" };

// Each entry: the frontend call (src/lib/api.js), the Worker route, who asks,
// whether the answer is a list (every item is checked; it must not be empty),
// and the fields. `path` is filled in by the test from its fixtures.
export const CONTRACT = [
  { route: "GET /api/config", as: "visitor", fields: { waitlistEnabled: "boolean", turnstileSiteKey: "string|null", payments: "object" } },
  { route: "GET /api/auth/invite/:code", as: "visitor", fields: { valid: "boolean" } },
  { route: "GET /api/auth/me", as: "carol", fields: {
    id: "number", username: "string", email: "string", bio: "string|null", avatar_url: "string|null", cover_url: "string|null",
    rating: "number|null", review_count: "number", sales_count: "number", email_verified: "boolean", created_at: "string",
    location: "string|null", is_admin: "boolean", is_verified: "boolean", is_banned: "boolean", warning_count: "number",
    access_status: "string", account_type: "string", message_emails: "boolean" } },
  { route: "GET /api/auth/search-user", as: "carol", list: true, fields: MEMBER_ROW },
  { route: "GET /api/listings", as: "carol", list: true, fields: CATALOG_CARD },
  { route: "GET /api/listings/:id", as: "carol", fields: ITEM_PAGE },
  { route: "GET /api/listings/user/:userId", as: "carol", list: true, fields: LISTING_CARD },
  // My listings (MyListings.jsx, Sell.jsx) have their own rows: no heart, so no is_favorited.
  { route: "GET /api/listings/me", as: "alice", list: true, fields: { ...OWN_LISTING, views: "number", awaiting_payment: "boolean", paid_until: "string|null" } },
  { route: "GET /api/listings/:id/buyers", as: "alice", list: true, fields: MEMBER_ROW },
  { route: "GET /api/favorites", as: "carol", list: true, fields: LISTING_CARD },
  { route: "GET /api/events", as: "carol", list: true, fields: EVENT_CARD },
  { route: "GET /api/events/:id", as: "carol", fields: { ...EVENT_CARD, description: "string|null", upcoming: "boolean" } },
  { route: "GET /api/users/:username", as: "carol", fields: {
    id: "number", username: "string", avatar_url: "string|null", cover_url: "string|null", bio: "string|null",
    location: "string|null", account_type: "string", is_verified: "boolean", created_at: "string",
    rating: "number|null", review_count: "number", sales_count: "number", buyer_rating: "number|null",
    buyer_review_count: "number", active_listings: "number", blocked_by_me: "boolean", followers: "number",
    following: "boolean", is_me: "boolean" } },
  { route: "GET /api/reviews/:userId", as: "carol", list: true, fields: REVIEW },
  { route: "GET /api/reviews/buyer/:userId", as: "carol", list: true, fields: REVIEW },
  { route: "GET /api/payments/:id", as: "carol", fields: { id: "number", product: "string", listing_id: "number|null", amount: "number", status: "string" } },
  { route: "GET /api/messages/conversations", as: "carol", list: true, fields: {
    id: "number", listing_id: "number|null", listing_title: "string|null", other_user_id: "number", other_username: "string",
    other_avatar: "string|null", last_message: "string|null", last_message_at: "string", last_message_is_photo: "boolean", last_message_mine: "boolean",
    i_am_seller: "boolean", listing_state: "string", listing_image: "string|null", listing_price: "number|null", listing_rent_price: "number|null",
    listing_is_for_sale: "boolean", listing_is_for_rent: "boolean",
    unread_count: "number", blocked_by_me: "boolean" } },
  { route: "GET /api/messages/conversations/:id", as: "carol", list: true, fields: {
    id: "number", sender_id: "number", recipient_id: "number", body: "string", created_at: "string", is_read: "boolean",
    username: "string", avatar_url: "string|null", attachments: "array" } },
  { route: "GET /api/messages/unread-count", as: "carol", fields: { unread: "number" } },
  { route: "GET /api/follows", as: "carol", list: true, fields: { ...MEMBER_ROW, followed_at: "string" } },
  { route: "GET /api/blocks", as: "carol", list: true, fields: MEMBER_ROW },
  { route: "GET /api/notifications", as: "carol", list: true, fields: {
    id: "number", type: "string", message_en: "string|null", message_ka: "string|null", link: "string|null",
    is_read: "boolean", created_at: "string" } },
];

// Frontend reads with no contract here, and why. C2 fails when src/lib/api.js
// gains a read that is in neither list.
export const NOT_CONTRACTED = {
  "GET /api/admin/waitlist": "admin page; answers checked for secrets by K1",
  "GET /api/admin/stats": "admin page; answers checked for secrets by K1",
  "GET /api/admin/reports": "admin page; answers checked for secrets by K1",
  "GET /api/admin/reports/:id/conversation": "admin page; answers checked for secrets by K1",
  "GET /api/admin/invites": "admin page; answers checked for secrets by K1",
  "GET /api/admin/users": "admin page; answers checked for secrets by K1",
  "GET /api/admin/listings": "admin page; answers checked for secrets by K1",
  "GET /api/admin/events": "admin page; answers checked for secrets by K1",
};

// Checks one answer against a field list; returns the problems found.
export function contractProblems(entry, body) {
  const out = [];
  const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
  const rows = entry.list ? body : [body];
  if (entry.list && (!Array.isArray(body) || body.length === 0)) return [`${entry.route}: expected a non-empty list, got ${JSON.stringify(body)?.slice(0, 80)}`];
  if (!entry.list && (body === null || typeof body !== "object" || Array.isArray(body))) return [`${entry.route}: expected an object`];
  rows.forEach((row, i) => {
    for (const [field, type] of Object.entries(entry.fields)) {
      const where = entry.list ? `${entry.route} [${i}].${field}` : `${entry.route} .${field}`;
      if (!(field in row)) { out.push(`${where}: missing`); continue; }
      if (!type.split("|").includes(typeOf(row[field]))) out.push(`${where}: ${typeOf(row[field])}, expected ${type}`);
    }
  });
  return out;
}

// The frontend's reads (GET calls) in src/lib/api.js, as "GET /api/<path>"
// with every ${…} part as ":". Query strings are left out.
export function frontendReads(apiSource) {
  const lines = apiSource.split(/\r?\n/);
  const reads = new Set();
  lines.forEach((line, n) => {
    const at = line.indexOf("request(");
    if (at < 0 || /function request\(/.test(line)) return;
    let i = at + "request(".length;
    while (line[i] === " ") i++;
    const quote = line[i];
    if (!["`", '"', "'"].includes(quote)) return;
    let p = "";
    for (i++; i < line.length && line[i] !== quote && line[i] !== "?"; i++) {
      if (line[i] === "$" && line[i + 1] === "{") {
        let depth = 0;
        for (; i < line.length; i++) { if (line[i] === "{") depth++; else if (line[i] === "}" && --depth === 0) break; }
        p += ":";
      } else p += line[i];
    }
    // The call's options (this line and the next few, up to its closing ")").
    const tail = lines.slice(n, n + 8).join("\n").slice(at);
    let depth = 0, end = tail.length;
    for (let k = 0; k < tail.length; k++) {
      if (tail[k] === "(") depth++;
      else if (tail[k] === ")" && --depth === 0) { end = k + 1; break; }
    }
    const call = tail.slice(0, end);
    if (/method:\s*["'](?!GET)/.test(call)) return;
    // A ${…} glued to the end of a segment ("/listings${qs}") is a query
    // string, not a path part.
    reads.add(`GET /api${p.replace(/([^/]):$/, "$1")}`);
  });
  return [...reads];
}

// Route keys with their parameter names hidden, so "/listings/:id" and the
// frontend's "/listings/:" compare equal.
export const bareRoute = (key) => key.replace(/:[A-Za-z_]*/g, ":");
