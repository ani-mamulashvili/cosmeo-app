// /api/messages — buyer ↔ seller chat (port of server/routes/messages.js).
//
// Behind apiGate (logged-in VIP/ADMIN, or everyone once PUBLIC_LAUNCH=true;
// banned and deleted accounts are refused there). Routes and response shapes
// are unchanged for the frontend (src/lib/api.js → api.messages).
//
// Changes compared with the old Express server:
//   - A chat photo must be a chat upload made by the SENDER (R2 metadata
//     uploaderId + purpose "chat", set by POST /api/upload/chat-image). The
//     old server accepted any URL, including other people's photos or
//     outside websites. The thumbnail URL is derived on the server.
//   - A photo can be attached to one message only.
//   - Messages are limited to MAX_MESSAGE_LENGTH characters.
//   - Sending is rate limited per account (messages and new conversations).
//   - New conversations need a live listing whose seller is not banned or
//     deleted; messages to a banned or deleted participant are refused.
//   - Conversation + message + photo are written all-or-nothing (D1 batch),
//     and a buyer never gets two conversations for the same listing.
//   - The inbox is sorted by the latest message (the old query sorted by id).
//   - unread_count is a number (PostgreSQL returned it as text).
//   - No messages either way between two members when one blocked the other
//     (worker/routes/blocks.js); the inbox marks people you blocked.
import { Hono } from "hono";
import { bool, first, all, salesCountSql } from "../lib/db.js";
import { hitLimit } from "../lib/rateLimit.js";
import { mediaKeyFromUrl, mediaUrlForKey } from "../lib/media.js";
import { UPLOAD_KEY_RE } from "../lib/listings.js";
import { blockedBetween } from "../lib/blocks.js";
import { emailAboutMessage } from "../lib/messageEmail.js";

// "You have a new message" email, after the response (never slows the chat).
function emailLater(c, message) {
  const job = emailAboutMessage(c.env, message);
  try { c.executionCtx.waitUntil(job); } catch { /* no execution context (tests): runs on its own */ }
}

export const MAX_MESSAGE_LENGTH = 2000;
export const MAX_MESSAGES_RETURNED = 1000; // newest N messages of a conversation
const MESSAGES_PER_HOUR = 120;
const NEW_CONVERSATIONS_PER_HOUR = 20;
const HOUR = 60 * 60 * 1000;
const PHOTO_PREVIEW = "📷 Photo";
const UNAVAILABLE = "This user is no longer available.";
const NOT_AVAILABLE = "This item is no longer available.";

const messages = new Hono();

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

function parseJsonArray(v) {
  if (Array.isArray(v)) return v;
  try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch { return []; }
}

// D1 row → the shape the frontend expects (booleans, attachments array).
export function shapeMessage(row, attachments) {
  const m = { ...row };
  if ("is_read" in m) m.is_read = bool(m.is_read);
  m.attachments = attachments ?? parseJsonArray(m.attachments);
  return m;
}

async function limited(c, name, max) {
  const r = await hitLimit(c, `${name}:${c.get("userId")}`, HOUR, max);
  if (!r.limited) return null;
  c.header("Retry-After", String(r.retryAfter));
  return c.json({ error: "You are sending messages too quickly. Please try again later." }, 429);
}

// Validates the request body of a new message.
// Returns { error } or { body: string|null, image: { url, thumbUrl } | null }.
async function readMessage(c, data) {
  if (data.body != null && typeof data.body !== "string") return { error: "Invalid message" };
  const body = typeof data.body === "string" ? data.body.trim() : "";
  if (body.length > MAX_MESSAGE_LENGTH) {
    return { error: `Message is too long (maximum ${MAX_MESSAGE_LENGTH} characters).` };
  }

  let image = null;
  if (data.image_url != null && data.image_url !== "") {
    const key = mediaKeyFromUrl(data.image_url);
    if (!key || !UPLOAD_KEY_RE.test(key)) return { error: "Invalid image URL" };
    const thumbUrl = mediaUrlForKey(`thumb-${key}`);
    if (data.thumb_url != null && data.thumb_url !== "" && data.thumb_url !== thumbUrl) return { error: "Invalid image URL" };
    const obj = await c.env.MEDIA.head(key);
    const meta = obj?.customMetadata || {};
    if (!obj || meta.uploaderId !== String(c.get("userId")) || meta.purpose !== "chat") {
      return { error: "The photo could not be found. Please upload it again." };
    }
    const used = await first(c.env.DB, "SELECT 1 AS used FROM message_attachments WHERE image_url = ?1 LIMIT 1", data.image_url);
    if (used) return { error: "This photo was already sent. Please upload it again." };
    image = { url: data.image_url, thumbUrl };
  }

  if (!body && !image) return { error: "A message needs text or an image" };
  return { body: body || null, image };
}

// Statement that attaches the photo to the message inserted just before it
// in the same batch (a D1 batch runs as one transaction).
const attachStatement = (db, image) =>
  db.prepare(
    `INSERT INTO message_attachments (message_id, image_url, thumb_url)
     VALUES (last_insert_rowid(), ?1, ?2)
     RETURNING id, image_url AS url, thumb_url AS thumbUrl`
  ).bind(image.url, image.thumbUrl);

// ── GET /api/messages/conversations — the inbox ──────────────────────────────
messages.get("/conversations", async (c) => {
  const rows = await all(
    c.env.DB,
    `SELECT c.id, c.listing_id, c.created_at,
            l.title AS listing_title,
            c.seller_id = ?1 AS i_am_seller,
            l.status AS l_status, l.is_active AS l_active, l.is_flagged AS l_flagged, l.awaiting_payment AS l_awaiting,
            su.is_banned AS l_seller_banned, su.deleted_at AS l_seller_deleted,
            l.price AS l_price, l.rent_price AS l_rent_price, l.is_for_sale AS l_for_sale, l.is_for_rent AS l_for_rent,
            (SELECT li.image_url FROM listing_images li WHERE li.listing_id = l.id
              ORDER BY li.sort_order, li.id LIMIT 1) AS l_image,
            CASE WHEN c.buyer_id = ?1 THEN c.seller_id ELSE c.buyer_id END AS other_user_id,
            CASE WHEN ou.deleted_at IS NOT NULL THEN 'Deleted User' ELSE ou.username END AS other_username,
            CASE WHEN ou.deleted_at IS NOT NULL THEN NULL ELSE ou.avatar_url END AS other_avatar,
            ou.created_at AS other_created_at, ${salesCountSql("ou")} AS other_sales,
            lm.body AS last_body,
            lm.created_at AS last_message_at,
            lm.sender_id = ?1 AS last_mine,
            EXISTS (SELECT 1 FROM message_attachments ma WHERE ma.message_id = lm.id) AS last_has_photo,
            (SELECT count(*) FROM messages m
              WHERE m.conversation_id = c.id AND m.recipient_id = ?1 AND m.is_read = 0) AS unread_count,
            EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = ?1 AND b.blocked_id = ou.id) AS blocked_by_me
     FROM conversations c
     JOIN listings l ON l.id = c.listing_id
     JOIN users su ON su.id = l.seller_id
     JOIN users ou ON ou.id = CASE WHEN c.buyer_id = ?1 THEN c.seller_id ELSE c.buyer_id END
     LEFT JOIN messages lm ON lm.id = (
       SELECT m2.id FROM messages m2 WHERE m2.conversation_id = c.id
       ORDER BY m2.created_at DESC, m2.id DESC LIMIT 1)
     WHERE c.buyer_id = ?1 OR c.seller_id = ?1
     ORDER BY COALESCE(lm.created_at, c.created_at) DESC, c.id DESC`,
    c.get("userId")
  );
  return c.json(
    rows.map(({ last_body, last_has_photo, last_mine, l_status, l_active, l_flagged, l_awaiting, l_seller_banned, l_seller_deleted, l_price, l_rent_price, l_for_sale, l_for_rent, l_image, ...r }) => {
      // The item this chat is about (P24, P25), with the item page's own
      // visibility rule: a listing that is waiting for payment, hidden by
      // moderation, switched off by its seller (sold stays visible) or whose
      // seller is suspended or deleted is "unavailable", and only its seller
      // still gets the photo and price. A deleted listing shows nothing.
      const iAmSeller = bool(r.i_am_seller);
      const deleted = l_status === "deleted";
      const hidden = deleted || bool(l_awaiting) || bool(l_flagged) || (!bool(l_active) && l_status !== "sold") ||
        bool(l_seller_banned) || Boolean(l_seller_deleted);
      const showItem = !deleted && (!hidden || iAmSeller);
      return {
        ...r,
        i_am_seller: iAmSeller,
        listing_state: hidden ? "unavailable" : l_status === "sold" ? "sold" : "available",
        listing_image: showItem ? l_image ?? null : null,
        listing_price: showItem ? l_price ?? null : null,
        listing_rent_price: showItem ? l_rent_price ?? null : null,
        listing_is_for_sale: bool(l_for_sale),
        listing_is_for_rent: bool(l_for_rent),
        last_message: last_body || (bool(last_has_photo) ? PHOTO_PREVIEW : null),
        // A photo-only last message: the app shows its own translated label.
        last_message_is_photo: !last_body && bool(last_has_photo),
        // Did I send the last message? The inbox then shows "You: …" (P23).
        last_message_mine: bool(last_mine),
        unread_count: Number(r.unread_count) || 0,
        blocked_by_me: bool(r.blocked_by_me),
      };
    })
  );
});

// ── GET /api/messages/unread-count — for the badge on the Messages tab ───────
// { unread }: messages addressed to me that I haven't read, in all chats.
// Much cheaper than loading the whole inbox every time the badge refreshes.
messages.get("/unread-count", async (c) => {
  const row = await first(c.env.DB,
    "SELECT count(*) AS n FROM messages WHERE recipient_id = ?1 AND is_read = 0", c.get("userId"));
  return c.json({ unread: Number(row?.n) || 0 });
});

// ── GET /api/messages/conversations/:id — messages of one conversation ───────
// Marks the messages addressed to the caller as read (after reading them, as
// before: the response still shows them as unread once).
// ?after=<message id>: only messages newer than that one (the open chat page
// asks for these every few seconds to show new messages as they arrive).
messages.get("/conversations/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Not found" }, 404);
  const userId = c.get("userId");
  const conv = await first(c.env.DB, "SELECT id FROM conversations WHERE id = ?1 AND (buyer_id = ?2 OR seller_id = ?2)", id, userId);
  if (!conv) return c.json({ error: "Not found" }, 404);
  const after = c.req.query("after") != null ? parseId(c.req.query("after")) : null;
  if (c.req.query("after") != null && !after) return c.json({ error: "Invalid message id" }, 400);

  const rows = await all(
    c.env.DB,
    `SELECT * FROM (
       SELECT m.*,
              CASE WHEN u.deleted_at IS NOT NULL THEN 'Deleted User' ELSE u.username END AS username,
              CASE WHEN u.deleted_at IS NOT NULL THEN NULL ELSE u.avatar_url END AS avatar_url,
              (SELECT json_group_array(json_object('id', ma.id, 'url', ma.image_url, 'thumbUrl', ma.thumb_url))
                 FROM (SELECT id, image_url, thumb_url FROM message_attachments
                        WHERE message_id = m.id ORDER BY id) ma) AS attachments
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.conversation_id = ?1 AND m.id > ?2
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT ${MAX_MESSAGES_RETURNED})
     ORDER BY created_at ASC, id ASC`,
    id, after ?? 0
  );
  // Nothing new while polling: nothing to mark as read either.
  if (!after || rows.length) {
    await c.env.DB.prepare("UPDATE messages SET is_read = 1 WHERE conversation_id = ?1 AND recipient_id = ?2 AND is_read = 0")
      .bind(id, userId).run();
  }
  return c.json(rows.map((r) => shapeMessage(r)));
});

// ── POST /api/messages/conversations — first message about a listing ────────
// { listing_id, body?, image_url?, thumb_url? } → 201 { conversation_id, message }
// Reuses the buyer's existing conversation for that listing.
messages.post("/conversations", async (c) => {
  const db = c.env.DB;
  const userId = c.get("userId");
  const refused = (await limited(c, "msg-new-conv", NEW_CONVERSATIONS_PER_HOUR)) || (await limited(c, "msg-send", MESSAGES_PER_HOUR));
  if (refused) return refused;

  const data = await readJson(c);
  const listingId = parseId(data.listing_id);
  if (!listingId) return c.json({ error: "listing_id required" }, 400);
  const msg = await readMessage(c, data);
  if (msg.error) return c.json({ error: msg.error }, 400);

  const listing = await first(
    db,
    `SELECT l.id, l.seller_id,
            (l.status = 'active' AND l.is_active = 1 AND l.is_flagged = 0) AS available,
            EXISTS (SELECT 1 FROM conversations WHERE listing_id = l.id AND buyer_id = ?2) AS has_chat
     FROM listings l JOIN users u ON u.id = l.seller_id
     WHERE l.id = ?1 AND l.status <> 'deleted' AND l.awaiting_payment = 0 AND u.is_banned = 0 AND u.deleted_at IS NULL`,
    listingId, userId
  );
  if (!listing) return c.json({ error: "Listing not found" }, 404);
  if (listing.seller_id === userId) return c.json({ error: "Cannot message yourself" }, 400);
  // A sold, hidden or flagged listing can't start a new chat; a chat that
  // already exists about it carries on.
  if (!bool(listing.available) && !bool(listing.has_chat)) return c.json({ error: NOT_AVAILABLE }, 409);
  const blocked = await blockedBetween(db, userId, listing.seller_id);
  if (blocked) return c.json({ error: blocked }, 403);

  const statements = [
    // Creates the conversation only if this buyer has none for the listing.
    db.prepare(
      `INSERT INTO conversations (listing_id, buyer_id, seller_id)
       SELECT ?1, ?2, ?3
       WHERE NOT EXISTS (SELECT 1 FROM conversations WHERE listing_id = ?1 AND buyer_id = ?2)`
    ).bind(listingId, userId, listing.seller_id),
    db.prepare(
      `INSERT INTO messages (conversation_id, sender_id, recipient_id, body)
       SELECT id, ?2, seller_id, ?3 FROM conversations
       WHERE listing_id = ?1 AND buyer_id = ?2 ORDER BY id LIMIT 1
       RETURNING *`
    ).bind(listingId, userId, msg.body),
  ];
  if (msg.image) statements.push(attachStatement(db, msg.image));
  const results = await db.batch(statements);
  const message = results[1].results[0];
  const attachments = msg.image ? results[2].results : [];
  emailLater(c, message);
  return c.json({ conversation_id: message.conversation_id, message: shapeMessage(message, attachments) }, 201);
});

// ── POST /api/messages/conversations/:id — reply in a conversation ───────────
// { body?, image_url?, thumb_url? } → 201 message
messages.post("/conversations/:id", async (c) => {
  const db = c.env.DB;
  const userId = c.get("userId");
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Not found" }, 404);
  const refused = await limited(c, "msg-send", MESSAGES_PER_HOUR);
  if (refused) return refused;

  const conv = await first(
    db,
    `SELECT c.id, ou.id AS other_id, ou.deleted_at AS other_deleted, ou.is_banned AS other_banned
     FROM conversations c
     JOIN users ou ON ou.id = CASE WHEN c.buyer_id = ?2 THEN c.seller_id ELSE c.buyer_id END
     WHERE c.id = ?1 AND (c.buyer_id = ?2 OR c.seller_id = ?2)`,
    id, userId
  );
  if (!conv) return c.json({ error: "Not found" }, 404);
  if (conv.other_deleted || bool(conv.other_banned)) return c.json({ error: UNAVAILABLE }, 403);
  const blocked = await blockedBetween(db, userId, conv.other_id);
  if (blocked) return c.json({ error: blocked }, 403);

  const msg = await readMessage(c, await readJson(c));
  if (msg.error) return c.json({ error: msg.error }, 400);

  const statements = [
    db.prepare(
      "INSERT INTO messages (conversation_id, sender_id, recipient_id, body) VALUES (?1, ?2, ?3, ?4) RETURNING *"
    ).bind(id, userId, conv.other_id, msg.body),
  ];
  if (msg.image) statements.push(attachStatement(db, msg.image));
  const results = await db.batch(statements);
  emailLater(c, results[0].results[0]);
  return c.json(shapeMessage(results[0].results[0], msg.image ? results[1].results : []), 201);
});

export default messages;
