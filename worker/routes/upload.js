// /api/upload — image uploads into R2 (port of server/routes/upload.js).
//
// Workers can't run an image library such as sharp, so the BROWSER now does
// the resizing (src/lib/imageUtils.js → encodeUploadPair): every photo arrives
// as two files encoded the same way the old server produced them — a full
// image (max 1600 px wide) and a thumbnail (max 600 px wide), WebP, or JPEG on
// browsers that can't encode WebP. This route only VERIFIES them:
//   - real WebP/JPEG bytes (header parsed, not just the declared type),
//   - full and thumb in the same format, within the pixel and byte limits,
// and stores them as /api/media/<key> and /api/media/thumb-<key>, tagged with
// the uploader's id (R2 custom metadata) so a listing can only use photos its
// own seller uploaded. Response shapes are unchanged.
//
// Behind apiGate: a logged-in VIP/ADMIN account (or everyone once
// PUBLIC_LAUNCH=true). Avatars use POST /api/auth/avatar instead.
import { Hono } from "hono";
import { imageInfo } from "../lib/imageInfo.js";
import { hitLimit } from "../lib/rateLimit.js";
import { randomHex } from "../lib/tokens.js";
import { mediaUrlForKey } from "../lib/media.js";
import { checkImage, IMAGE_REFUSED } from "../lib/imageCheck.js";

export const MAX_IMAGES_PER_LISTING = 5;
const LIMITS = {
  full:  { maxWidth: 1600, maxHeight: 4800, maxBytes: 4 * 1024 * 1024 },
  thumb: { maxWidth: 600,  maxHeight: 1800, maxBytes: 1 * 1024 * 1024 },
};
const UPLOADS_PER_HOUR = 60; // requests per user
const HOUR = 60 * 60 * 1000;
const EXT = { "image/webp": "webp", "image/jpeg": "jpg" };
const FORMAT_ERROR = "Unsupported image. Please choose a JPG, PNG, WEBP, AVIF or GIF photo and try again.";

const upload = new Hono();

async function readForm(c) {
  try { return await c.req.formData(); } catch { return null; }
}
const isFile = (v) => v && typeof v === "object" && typeof v.arrayBuffer === "function";

// Validates one full+thumb pair. Returns { error } or { full, thumb, type }.
async function checkPair(fullFile, thumbFile) {
  if (!isFile(fullFile) || !isFile(thumbFile)) return { error: "No file uploaded" };
  if (fullFile.size > LIMITS.full.maxBytes || thumbFile.size > LIMITS.thumb.maxBytes) {
    return { error: "Image is too large after resizing. Please try a different photo." };
  }
  const full = new Uint8Array(await fullFile.arrayBuffer());
  const thumb = new Uint8Array(await thumbFile.arrayBuffer());
  const fi = imageInfo(full);
  const ti = imageInfo(thumb);
  if (!fi || !ti || fi.type !== ti.type) return { error: FORMAT_ERROR };
  if (fi.width > LIMITS.full.maxWidth || fi.height > LIMITS.full.maxHeight ||
      ti.width > LIMITS.thumb.maxWidth || ti.height > LIMITS.thumb.maxHeight) {
    return { error: "Image dimensions are too large. Please refresh the page and try again." };
  }
  return { full, thumb, type: fi.type };
}

// Stores a verified pair; on a partial failure removes what was written.
async function storePair(c, pair, purpose) {
  const key = `${Date.now()}-${randomHex(12)}.${EXT[pair.type]}`;
  const meta = { httpMetadata: { contentType: pair.type }, customMetadata: { uploaderId: String(c.get("userId")), purpose } };
  try {
    await c.env.MEDIA.put(key, pair.full, meta);
    await c.env.MEDIA.put(`thumb-${key}`, pair.thumb, meta);
  } catch (err) {
    await Promise.allSettled([c.env.MEDIA.delete(key), c.env.MEDIA.delete(`thumb-${key}`)]);
    console.error("[upload] storage failed:", err?.message || String(err));
    throw Object.assign(new Error("Storage is temporarily unavailable. Please try again."), { storage: true });
  }
  return { url: mediaUrlForKey(key), thumbUrl: mediaUrlForKey(`thumb-${key}`) };
}

async function limited(c) {
  const r = await hitLimit(c, `upload:${c.get("userId")}`, HOUR, UPLOADS_PER_HOUR);
  if (!r.limited) return null;
  c.header("Retry-After", String(r.retryAfter));
  return c.json({ error: "Too many uploads. Please try again later." }, 429);
}

// Automatic picture check (worker/lib/imageCheck.js) on BOTH files of a pair:
// the browser makes the thumbnail itself, so checking only one of them would
// let a modified app upload a harmless thumbnail next to an explicit photo.
async function pairAllowed(env, pair, what) {
  const [full, thumb] = await Promise.all([checkImage(env, pair.full, what), checkImage(env, pair.thumb, `${what} (small)`)]);
  return full.allowed && thumb.allowed;
}

// Single image (+ thumb): POST /api/upload/chat-image.
function single(purpose) {
  return async (c) => {
    const refused = await limited(c);
    if (refused) return refused;
    const form = await readForm(c);
    if (!form) return c.json({ error: "No file uploaded" }, 400);
    const pair = await checkPair(form.get("image"), form.get("thumb"));
    if (pair.error) return c.json({ error: pair.error }, 400);
    if (!(await pairAllowed(c.env, pair, `${purpose} photo`))) return c.json({ error: IMAGE_REFUSED }, 400);
    try {
      return c.json(await storePair(c, pair, purpose));
    } catch (err) {
      return c.json({ error: err.message }, 503);
    }
  };
}

upload.post("/chat-image", single("chat"));

// POST /api/upload/multiple — up to 5 listing photos: fields "images" and
// "thumbs" (same count, same order). All are checked before any is stored.
upload.post("/multiple", async (c) => {
  const refused = await limited(c);
  if (refused) return refused;
  const form = await readForm(c);
  if (!form) return c.json({ error: "No files uploaded" }, 400);
  const fulls = form.getAll("images");
  const thumbs = form.getAll("thumbs");
  if (!fulls.length) return c.json({ error: "No files uploaded" }, 400);
  if (fulls.length > MAX_IMAGES_PER_LISTING) return c.json({ error: `Too many images. Maximum ${MAX_IMAGES_PER_LISTING} per listing.` }, 400);
  if (thumbs.length !== fulls.length) return c.json({ error: "Each image needs its thumbnail. Please refresh the page and try again." }, 400);
  const pairs = [];
  for (let i = 0; i < fulls.length; i++) {
    const pair = await checkPair(fulls[i], thumbs[i]);
    if (pair.error) return c.json({ error: pair.error }, 400);
    pairs.push(pair);
  }
  // Automatic picture check on every photo, full size and small (pairAllowed),
  // two photos at a time to keep the wait short.
  for (let i = 0; i < pairs.length; i += 2) {
    const ok = await Promise.all(pairs.slice(i, i + 2).map((pair) => pairAllowed(c.env, pair, "listing photo")));
    if (ok.includes(false)) return c.json({ error: IMAGE_REFUSED }, 400);
  }
  const stored = [];
  try {
    for (const pair of pairs) stored.push(await storePair(c, pair, "listing"));
  } catch (err) {
    // All-or-nothing for the request: remove the photos already stored.
    await Promise.allSettled(stored.flatMap((s) => [s.url, s.thumbUrl]).map((u) => c.env.MEDIA.delete(u.replace("/api/media/", ""))));
    return c.json({ error: err.message }, 503);
  }
  return c.json({ urls: stored.map((s) => s.url), thumbUrls: stored.map((s) => s.thumbUrl) });
});

export default upload;
