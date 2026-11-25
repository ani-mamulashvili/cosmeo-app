// /api/admin/events — admins add, edit and delete events (mounted inside the
// admin router, so requireAdmin has already run).
//
//   GET    /                 → all events, newest date first (past ones too)
//   POST   /                 { title, kind, starts_on, ends_on?, place, description? }
//   PATCH  /:id              same body
//   DELETE /:id              listings tagged for it simply lose the tag
//   POST   /:id/cover        multipart "cover" (JPEG/WebP, max 1600×1000)
//
// Every change writes an admin_action_log row in the same transaction.
import { Hono } from "hono";
import { all } from "../lib/db.js";
import { EVENT_COLUMNS, EVENT_NOT_FOUND, eventSchema } from "../lib/events.js";
import { imageInfo } from "../lib/imageInfo.js";
import { randomHex } from "../lib/tokens.js";
import { mediaUrlForKey, mediaKeyFromUrl } from "../lib/media.js";

const COVER_LIMITS = { maxWidth: 1600, maxHeight: 1000, maxBytes: 1536 * 1024 };
const COVER_EXT = { "image/webp": ".webp", "image/jpeg": ".jpg" };
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

const adminEvents = new Hono();
const parseId = (v) => (/^\d{1,15}$/.test(String(v ?? "")) && Number(v) > 0 ? Number(v) : null);

// One audit row, written only while the event exists (?5).
const logStmt = (c, action, id, detail = null) => c.env.DB.prepare(
  `INSERT INTO admin_action_log (admin_id, action, target_type, target_id, detail)
   SELECT ?1, ?2, 'event', ?3, ?4 WHERE EXISTS (SELECT 1 FROM events WHERE id = ?3)`
).bind(c.get("userId"), action, id, detail == null ? null : String(detail).slice(0, 500));

// Only cover files made by this route ("events/…") are ever deleted.
const eventCoverKey = (url) => {
  const key = mediaKeyFromUrl(url);
  return key && key.startsWith("events/") ? key : null;
};
function removeFile(c, url) {
  const key = eventCoverKey(url);
  if (!key) return;
  const job = c.env.MEDIA.delete(key).catch((err) => console.error("[events] cover delete failed:", err?.message || String(err)));
  try { c.executionCtx.waitUntil(job); } catch { return job; }
}

async function readEvent(c) {
  let body = {};
  try { body = (await c.req.json()) || {}; } catch { /* handled by the schema */ }
  const parsed = eventSchema.safeParse(body);
  if (!parsed.success) return { error: parsed.error.errors[0].message };
  return { data: parsed.data };
}

adminEvents.get("/", async (c) => {
  const rows = await all(c.env.DB,
    `SELECT ${EVENT_COLUMNS},
       (SELECT count(*) FROM listings l WHERE l.event_id = e.id AND l.status <> 'deleted') AS listing_count
     FROM events e ORDER BY e.starts_on DESC, e.id DESC LIMIT 200`);
  return c.json(rows);
});

adminEvents.post("/", async (c) => {
  const { data: d, error } = await readEvent(c);
  if (error) return c.json({ error }, 400);
  const db = c.env.DB;
  // One transaction: the event, then its audit row.
  const [created] = await db.batch([
    db.prepare(
      `INSERT INTO events (title, kind, starts_on, ends_on, place, description, created_by)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) RETURNING id`
    ).bind(d.title, d.kind, d.starts_on, d.ends_on ?? null, d.place, d.description, c.get("userId")),
    db.prepare(
      `INSERT INTO admin_action_log (admin_id, action, target_type, target_id, detail)
       VALUES (?1, 'event_create', 'event', last_insert_rowid(), ?2)`
    ).bind(c.get("userId"), d.title.slice(0, 500)),
  ]);
  const id = created.results[0].id;
  const e = await db.prepare(`SELECT ${EVENT_COLUMNS} FROM events e WHERE e.id = ?1`).bind(id).first();
  return c.json(e, 201);
});

adminEvents.patch("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: EVENT_NOT_FOUND }, 404);
  const { data: d, error } = await readEvent(c);
  if (error) return c.json({ error }, 400);
  const db = c.env.DB;
  const results = await db.batch([
    logStmt(c, "event_edit", id, d.title),
    db.prepare(
      `UPDATE events SET title = ?2, kind = ?3, starts_on = ?4, ends_on = ?5, place = ?6, description = ?7, updated_at = ${NOW}
       WHERE id = ?1 RETURNING id`
    ).bind(id, d.title, d.kind, d.starts_on, d.ends_on ?? null, d.place, d.description),
  ]);
  if (!results.at(-1).results?.length) return c.json({ error: EVENT_NOT_FOUND }, 404);
  const e = await db.prepare(`SELECT ${EVENT_COLUMNS} FROM events e WHERE e.id = ?1`).bind(id).first();
  return c.json(e);
});

adminEvents.delete("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: EVENT_NOT_FOUND }, 404);
  const db = c.env.DB;
  // One transaction: log, untag listings, then delete (read from the last result).
  const results = await db.batch([
    logStmt(c, "event_delete", id),
    db.prepare("UPDATE listings SET event_id = NULL WHERE event_id = ?1").bind(id),
    db.prepare("DELETE FROM events WHERE id = ?1 RETURNING cover_url").bind(id),
  ]);
  const gone = results.at(-1).results?.[0];
  if (!gone) return c.json({ error: EVENT_NOT_FOUND }, 404);
  const job = removeFile(c, gone.cover_url);
  if (job) await job;
  return c.json({ success: true });
});

adminEvents.post("/:id/cover", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: EVENT_NOT_FOUND }, 404);
  const db = c.env.DB;
  const event = await db.prepare("SELECT id FROM events WHERE id = ?1").bind(id).first();
  if (!event) return c.json({ error: EVENT_NOT_FOUND }, 404);
  let file;
  try { file = (await c.req.formData()).get("cover"); } catch { return c.json({ error: "No file uploaded" }, 400); }
  if (!file || typeof file === "string") return c.json({ error: "No file uploaded" }, 400);
  if (file.size > COVER_LIMITS.maxBytes) return c.json({ error: "Image is too large after resizing. Please try a different photo." }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = imageInfo(bytes);
  if (!info || !COVER_EXT[info.type]) return c.json({ error: "Unsupported image. Please choose a JPG, PNG, WEBP, AVIF or GIF photo and try again." }, 400);
  if (info.width > COVER_LIMITS.maxWidth || info.height > COVER_LIMITS.maxHeight) {
    return c.json({ error: "Image dimensions are too large. Please refresh the page and try again." }, 400);
  }
  const key = `events/${id}-${Date.now()}-${randomHex(4)}${COVER_EXT[info.type]}`;
  try {
    await c.env.MEDIA.put(key, bytes, {
      httpMetadata: { contentType: info.type },
      customMetadata: { uploaderId: String(c.get("userId")), purpose: "event-cover" },
    });
  } catch (err) {
    console.error("[events] cover storage failed:", err?.message || String(err));
    return c.json({ error: "Storage is temporarily unavailable. Please try again." }, 503);
  }
  const url = mediaUrlForKey(key);
  const [, before, updated] = await db.batch([
    logStmt(c, "event_cover", id),
    db.prepare("SELECT cover_url FROM events WHERE id = ?1").bind(id),
    db.prepare(`UPDATE events SET cover_url = ?2, updated_at = ${NOW} WHERE id = ?1 RETURNING id`).bind(id, url),
  ]);
  if (!updated.results?.length) {
    await c.env.MEDIA.delete(key).catch(() => {});
    return c.json({ error: EVENT_NOT_FOUND }, 404);
  }
  const old = before.results?.[0]?.cover_url;
  if (old && old !== url) { const job = removeFile(c, old); if (job) await job; }
  return c.json({ cover_url: url });
});

export default adminEvents;
