// Link previews ("share cards") for /item/:id and /u/:username.
//
// When a link is pasted into Messenger, Instagram, WhatsApp, Viber or
// Telegram, their robots fetch the page and read the <meta property="og:…">
// tags in its <head>. The app itself is a single page (index.html is the same
// for every address), so for these two kinds of address the Worker takes
// index.html and swaps the block between the "share:start" and "share:end"
// markers for the item's / member's own photo, title and price.
//
// What a preview shows to anyone who has the link (even while the site is
// invite-only): an item's title, price, city and first photo; a member's
// username, avatar and listing count. Nothing else. Hidden, flagged and
// deleted listings, and banned or deleted members, get the general Cosmeo
// preview instead. Opening the page itself still needs a member login.
import { first } from "./db.js";

const START = "<!-- share:start";
const END = "<!-- share:end -->";
const DEFAULT_IMAGE = "/share-card.jpg";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
const clip = (s, n) => {
  const text = String(s ?? "").replace(/\s+/g, " ").trim();
  return text.length > n ? text.slice(0, n - 1).trimEnd() + "…" : text;
};
const lari = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return `${Number.isInteger(n) ? n : n.toFixed(2)} ლ`;
};

export function siteUrl(env) {
  return String(env?.CLIENT_URL || "https://www.cosmeo.shop").replace(/\/+$/, "");
}

// Previews need full addresses; our photos are stored as /api/media/… paths.
function absolute(env, url) {
  if (!url) return null;
  if (/^https:\/\//i.test(url)) return url;
  if (url.startsWith("/")) return siteUrl(env) + url;
  return null;
}

// The <head> block for one preview. Every value is escaped.
export function previewTags(env, { title, description, image, path, large = true }) {
  const img = absolute(env, image) || siteUrl(env) + DEFAULT_IMAGE;
  const url = siteUrl(env) + path;
  return [
    `<title>${esc(title)} — Cosmeo</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<meta property="og:site_name" content="Cosmeo" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:locale" content="ka_GE" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:image" content="${esc(img)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta name="twitter:card" content="${large ? "summary_large_image" : "summary"}" />`,
  ].join("\n    ");
}

// Swap the marked block in index.html; without the markers, change nothing.
export function applyPreview(html, tags) {
  const start = html.indexOf(START);
  const end = html.indexOf(END, start);
  if (start < 0 || end < 0) {
    console.warn("[share-preview] index.html has no share markers; preview skipped");
    return html;
  }
  return html.slice(0, start) + tags + html.slice(end + END.length);
}

// An item that anyone may see: live (or sold), not flagged, seller in good standing.
export async function listingPreview(env, rawId) {
  if (!/^\d{1,15}$/.test(String(rawId ?? ""))) return null;
  const row = await first(env.DB,
    `SELECT l.id, l.title, l.price, l.rent_price, l.is_for_sale, l.is_for_rent, l.status, l.location,
            u.location AS seller_location,
            (SELECT image_url FROM listing_images WHERE listing_id = l.id ORDER BY sort_order, id LIMIT 1) AS image
     FROM listings l JOIN users u ON u.id = l.seller_id
     WHERE l.id = ?1 AND l.is_flagged = 0
       AND (l.status = 'sold' OR (l.status = 'active' AND l.is_active = 1))
       AND u.is_banned = 0 AND u.deleted_at IS NULL`, Number(rawId));
  if (!row) return null;
  const parts = [];
  if (row.status === "sold") parts.push("გაყიდულია");
  else {
    if (row.is_for_sale && lari(row.price)) parts.push(lari(row.price));
    if (row.is_for_rent && lari(row.rent_price)) parts.push(`ქირა ${lari(row.rent_price)} / დღე`);
  }
  const city = clip(row.location || row.seller_location, 40);
  if (city) parts.push(city);
  return {
    title: clip(row.title, 90),
    description: [parts.join(" · "), "ქოსფლეის მარკეტფლეისი Cosmeo"].filter(Boolean).join(" — "),
    image: row.image,
    path: `/item/${row.id}`,
  };
}

// A member page anyone may see: not banned, not deleted.
export async function memberPreview(env, rawName) {
  const name = String(rawName ?? "").trim();
  if (!name || name.length > 30) return null;
  const row = await first(env.DB,
    `SELECT u.username, u.avatar_url, u.bio,
            (SELECT count(*) FROM listings l WHERE l.seller_id = u.id AND l.status = 'active' AND l.is_active = 1 AND l.is_flagged = 0) AS active
     FROM users u
     WHERE u.username = ?1 COLLATE NOCASE AND u.deleted_at IS NULL AND u.is_banned = 0
     LIMIT 1`, name);
  if (!row) return null;
  const count = Number(row.active) || 0;
  const listingsText = count > 0 ? `${count} განცხადება Cosmeo-ზე` : "Cosmeo-ს წევრი";
  return {
    title: `@${row.username}`,
    description: [listingsText, clip(row.bio, 140)].filter(Boolean).join(" — "),
    image: row.avatar_url,
    path: `/u/${encodeURIComponent(row.username)}`,
    large: !row.avatar_url,
  };
}

// Route handler: index.html with the right preview (or the general one).
export function sharePage(lookup, param) {
  return async (c) => {
    const env = c.env;
    if (!env?.ASSETS) return c.text("Not found", 404);
    const page = await env.ASSETS.fetch(new Request(new URL("/", c.req.url).toString()));
    if (!page.ok) return page;
    let html = await page.text();
    // An item / member nobody may see (or that doesn't exist) still gets the
    // app (a signed-in seller may still open their own hidden listing), but
    // with status 404, so search engines don't list empty pages.
    let status = 200;
    try {
      const preview = await lookup(env, c.req.param(param));
      if (preview) html = applyPreview(html, previewTags(env, preview));
      else status = 404;
    } catch (err) {
      // A database hiccup must never stop the page from loading.
      console.error("[share-preview] lookup failed:", err?.message || String(err));
    }
    const headers = new Headers(page.headers);
    for (const h of ["content-length", "etag", "last-modified"]) headers.delete(h);
    headers.set("Content-Type", "text/html; charset=utf-8");
    headers.set("Cache-Control", "no-cache");
    return new Response(html, { status, headers });
  };
}
