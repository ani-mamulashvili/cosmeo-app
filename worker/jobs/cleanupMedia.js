// Scheduled clean-up of abandoned uploaded photos in R2 (Phase 5).
//
// Photos are uploaded BEFORE they are used (POST /api/upload*), so some are
// never used: a listing form abandoned, a chat photo removed before sending.
// This job finds them and — only when explicitly enabled — deletes them.
//
// Safety rules:
//   - Only keys created by the upload routes are considered:
//     "<13-digit ms>-<24 hex>.webp|jpg" and their "thumb-" twins. Avatars
//     ("avatars/…") and any other key are never touched.
//   - A photo must be older than GRACE_MS (48 h), judged by BOTH the time in
//     its key and R2's upload time.
//   - A photo is kept if its URL appears in listing_images, message_attachments
//     or users.avatar_url.
//   - Mode comes from the MEDIA_CLEANUP setting:
//       unset / "dry-run" → only count and log (the default — nothing deleted)
//       "delete"          → delete the abandoned photos
//       "off"             → do nothing
//   - Bounded work per run (MAX_SCANNED objects, MAX_DELETED deletions).
import { UPLOAD_KEY_RE } from "../lib/listings.js";
import { mediaUrlForKey } from "../lib/media.js";

export const GRACE_MS = 48 * 60 * 60 * 1000;
export const MAX_SCANNED = 5000;
export const MAX_DELETED = 500;
const SQL_CHUNK = 30; // URLs per reference query (3 bound uses each; D1 allows 100 parameters)

// "thumb-<key>" → "<key>"; returns null for keys this job must never touch.
export function uploadBaseKey(key) {
  const base = key.startsWith("thumb-") ? key.slice(6) : key;
  return UPLOAD_KEY_RE.test(base) ? base : null;
}

// Set of base keys (among `baseKeys`) whose URL is used anywhere.
async function referencedKeys(db, baseKeys) {
  const used = new Set();
  for (let i = 0; i < baseKeys.length; i += SQL_CHUNK) {
    const chunk = baseKeys.slice(i, i + SQL_CHUNK);
    const urls = chunk.map(mediaUrlForKey);
    const marks = urls.map((_, j) => `?${j + 1}`).join(",");
    const { results } = await db.prepare(
      `SELECT image_url AS url FROM listing_images WHERE image_url IN (${marks})
       UNION SELECT image_url FROM message_attachments WHERE image_url IN (${marks})
       UNION SELECT avatar_url FROM users WHERE avatar_url IN (${marks})`
    ).bind(...urls).all();
    for (const r of results) used.add(r.url.slice("/api/media/".length));
  }
  return used;
}

export function cleanupMode(env) {
  const m = String(env?.MEDIA_CLEANUP || "dry-run").trim().toLowerCase();
  return m === "delete" || m === "off" ? m : "dry-run";
}

// Returns a summary; `now` can be injected for tests.
export async function cleanupMedia(env, { now = Date.now() } = {}) {
  const mode = cleanupMode(env);
  const summary = { mode, scanned: 0, candidates: 0, deleted: 0, kept_in_use: 0, kept_recent: 0, skipped_other: 0, truncated: false };
  if (mode === "off" || !env?.MEDIA || !env?.DB) return summary;

  // 1. Collect old upload objects (bounded).
  const old = []; // { key, base }
  let cursor;
  do {
    const page = await env.MEDIA.list({ cursor, limit: 1000 });
    for (const obj of page.objects) {
      if (summary.scanned >= MAX_SCANNED) { summary.truncated = true; break; }
      summary.scanned++;
      const base = uploadBaseKey(obj.key);
      if (!base) { summary.skipped_other++; continue; }
      const keyTime = Number(base.slice(0, 13));
      const uploaded = obj.uploaded instanceof Date ? obj.uploaded.getTime() : keyTime;
      if (now - keyTime < GRACE_MS || now - uploaded < GRACE_MS) { summary.kept_recent++; continue; }
      old.push({ key: obj.key, base });
    }
    cursor = page.truncated && !summary.truncated ? page.cursor : undefined;
  } while (cursor);

  // 2. Keep everything still referenced.
  const used = await referencedKeys(env.DB, [...new Set(old.map((o) => o.base))]);
  const abandoned = [];
  for (const o of old) {
    if (used.has(o.base)) summary.kept_in_use++;
    else abandoned.push(o.key);
  }
  summary.candidates = abandoned.length;

  // 3. Delete (only in "delete" mode), bounded.
  if (mode === "delete") {
    const batch = abandoned.slice(0, MAX_DELETED);
    if (abandoned.length > MAX_DELETED) summary.truncated = true;
    for (let i = 0; i < batch.length; i += 100) {
      const part = batch.slice(i, i + 100);
      await env.MEDIA.delete(part);
      summary.deleted += part.length;
    }
  }

  console.log(`[media-cleanup] ${JSON.stringify(summary)}`);
  return summary;
}
