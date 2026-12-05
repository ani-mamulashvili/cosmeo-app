// Shared listing helpers: SQL fragments and response shaping.
//
// D1 returns booleans as 0/1 and JSON-array columns as text; the frontend
// expects the shapes the old PostgreSQL API produced (true/false, arrays,
// numbers), so every listing row goes through shapeListing().
import { bool } from "./db.js";

// Ordered image URLs of listing `l` as a JSON array (always an array).
export const IMAGES_SQL =
  "(SELECT json_group_array(image_url) FROM (SELECT image_url FROM listing_images WHERE listing_id = l.id ORDER BY sort_order, id)) AS images";
export const FAVORITED_COUNT_SQL = "(SELECT count(*) FROM favorites WHERE listing_id = l.id) AS favorited_count";

const BOOLEAN_FIELDS = [
  "is_for_sale", "is_for_rent", "is_active", "is_flagged", "is_featured",
  "seller_is_banned", "seller_is_verified", "is_favorited", "is_boosted", "awaiting_payment",
];

function parseJsonArray(v) {
  if (Array.isArray(v)) return v;
  if (typeof v !== "string") return [];
  try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch { return []; }
}

export function shapeListing(row) {
  if (!row) return row;
  const l = { ...row };
  for (const k of BOOLEAN_FIELDS) if (k in l && l[k] !== null) l[k] = bool(l[k]);
  if ("images" in l) l.images = parseJsonArray(l.images);
  if ("included_items" in l) l.included_items = parseJsonArray(l.included_items);
  if ("favorited_count" in l) l.favorited_count = Number(l.favorited_count) || 0;
  return l;
}

// "Does column `col` contain the search text in parameter `param`?", ignoring
// the case of English letters (like LIKE did). The text is taken literally,
// so % and _ need no escaping. Not LIKE: D1 refuses LIKE patterns over 50
// bytes, and a Georgian letter is 3 bytes, so a two-word Georgian search
// failed (N1, docs/BUG_LIST_2026-12-06.md).
export const containsSql = (col, param) => `instr(lower(${col}), lower(${param})) > 0`;

// Keys created by POST /api/upload*: "<13-digit ms>-<24 hex>.webp|jpg".
export const UPLOAD_KEY_RE = /^\d{13}-[0-9a-f]{24}\.(webp|jpg)$/;
