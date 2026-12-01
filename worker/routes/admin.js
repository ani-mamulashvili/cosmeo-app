// /api/admin — admin-only API (port of server/routes/admin.js).
//
// Access: every route needs an ADMIN-SCOPED session (issued only by
// POST /api/auth/admin/login, valid 8 hours) AND the full admin definition
// re-checked in D1 on every request (requireAdmin). Requests reach this router
// only after apiGate has also checked the session.
//
// Audit: every change writes one admin_action_log row IN THE SAME D1 BATCH as
// the change itself (all-or-nothing), so nothing happens without a log entry.
//
// Safety rules added in the port:
//   - Warn / suspend / ban / unban refuse admin accounts (no admin can lock
//     out another admin, or themselves, from the dashboard).
//   - Deleted (anonymised) accounts are treated as not found.
//   - Waitlist emails are only marked as sent when an email was really sent
//     (in production without RESEND_API_KEY the action is refused instead).
//   - Ids, paging and filters are validated; LIKE wildcards in searches are
//     escaped.
// Responses keep the shapes the dashboard already uses, with D1's 0/1 turned
// back into true/false.
// Not ported: POST /storage/cleanup (bulk R2 deletion; not used by the
// dashboard — to be re-added deliberately later, if needed).
import { Hono } from "hono";
import { requireAdmin } from "../middleware/auth.js";
import { bool, shapeUser, salesCountSql } from "../lib/db.js";
import { isDev } from "../lib/env.js";
import { deleteMediaUrl } from "../lib/media.js";
import { shapeListing, likePattern, IMAGES_SQL } from "../lib/listings.js";
import { sendWaitlistLinkEmail, sendWaitlistVipInvite } from "../lib/email.js";
import { linkedAccounts } from "../lib/accountSignals.js";
import adminEvents from "./adminEvents.js";
import { shapeMessage, MAX_MESSAGES_RETURNED } from "./messages.js";

const admin = new Hono();

// Router-wide: nothing below runs without a valid admin session.
admin.use("*", requireAdmin);

// ── helpers ──────────────────────────────────────────────────────────────────

const REPORT_STATUSES = new Set(["open", "reviewed", "resolved", "dismissed", "ignored"]);
const ADMIN_TARGET_REFUSED = "Admin accounts can't be moderated from the dashboard.";

function parseId(c) {
  const raw = c.req.param("id");
  if (!/^\d{1,15}$/.test(raw || "")) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
const invalidId = (c) => c.json({ error: "Invalid id" }, 400);

function paging(c) {
  const limit = Number.parseInt(c.req.query("limit") ?? "50", 10);
  const offset = Number.parseInt(c.req.query("offset") ?? "0", 10);
  return {
    limit: Number.isFinite(limit) ? Math.min(Math.max(limit, 1), 100) : 50,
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

function shapeReport(row) {
  if (!row) return row;
  return { ...row, reported_is_banned: row.reported_is_banned == null ? row.reported_is_banned : bool(row.reported_is_banned) };
}

function shapeWaitlist(row) {
  if (!row) return row;
  return { ...row, link_sent: bool(row.link_sent), vip_invited: bool(row.vip_invited) };
}

// One audit row, as a prepared statement to put in the same batch as the
// change. `onlyIf` (SQL + params, starting at ?6) makes it conditional.
// Pattern used below: a D1 batch is ONE transaction, so the guarded log /
// notification statements go FIRST, followed by the change itself (whose
// RETURNING row is read from the LAST result). All conditions are evaluated
// against the same consistent state, so a request that loses a race changes
// nothing and logs nothing.
function logStmt(c, { action, targetType, targetId, detail = null, onlyIf = null }) {
  const sql = `INSERT INTO admin_action_log (admin_id, action, target_type, target_id, detail)
               SELECT ?1, ?2, ?3, ?4, ?5${onlyIf ? ` WHERE ${onlyIf.sql}` : ""}`;
  const params = [c.get("userId"), action, targetType, targetId, detail == null ? null : String(detail).slice(0, 500), ...(onlyIf?.params || [])];
  return c.env.DB.prepare(sql).bind(...params);
}

// Loads a moderation target; null when missing or deleted.
const loadUser = (c, id) =>
  c.env.DB.prepare("SELECT id, username, is_admin, access_status, deleted_at FROM users WHERE id = ?1").bind(id).first()
    .then((u) => (u && !u.deleted_at ? u : null));
const isAdminRow = (u) => bool(u.is_admin) || u.access_status === "ADMIN";

// ── stats ────────────────────────────────────────────────────────────────────

// GET /api/admin/stats — dashboard counters in one D1 round trip.
admin.get("/stats", async (c) => {
  const db = c.env.DB;
  const [users, listings, active, reports, waitlist] = await db.batch([
    db.prepare("SELECT count(*) AS n FROM users WHERE deleted_at IS NULL"),
    db.prepare("SELECT count(*) AS n FROM listings WHERE status <> 'deleted'"),
    db.prepare("SELECT count(*) AS n FROM listings WHERE is_active = 1 AND status = 'active'"),
    db.prepare("SELECT count(*) AS n FROM reports WHERE status = 'open'"),
    db.prepare("SELECT count(*) AS n FROM waitlist"),
  ]);
  const n = (r) => Number(r.results?.[0]?.n ?? 0);
  return c.json({
    totalUsers: n(users),
    totalListings: n(listings),
    activeListings: n(active),
    openReports: n(reports),
    waitlistCount: n(waitlist),
  });
});

// ── waitlist ─────────────────────────────────────────────────────────────────

// GET /api/admin/waitlist
admin.get("/waitlist", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM waitlist ORDER BY created_at DESC, id DESC").all();
  return c.json(results.map(shapeWaitlist));
});

// Sends one waitlist email, then (only if it really went out) marks the row
// and logs the action in one batch.
async function emailWaitlistEntry(c, { send, column, action, detail }) {
  const id = parseId(c);
  if (!id) return invalidId(c);
  const db = c.env.DB;
  const row = await db.prepare("SELECT * FROM waitlist WHERE id = ?1").bind(id).first();
  if (!row) return c.json({ error: "Not found" }, 404);
  let result;
  try {
    result = await send(row.email);
  } catch {
    return c.json({ error: "The email could not be sent. Nothing was changed." }, 502);
  }
  if (result?.devMode && !isDev(c.env)) {
    return c.json({ error: "Email sending is not configured yet (RESEND_API_KEY). Nothing was sent or changed." }, 503);
  }
  const now = new Date().toISOString();
  const results = await db.batch([
    logStmt(c, { action, targetType: "waitlist", targetId: id, detail, onlyIf: { sql: "EXISTS (SELECT 1 FROM waitlist WHERE id = ?6)", params: [id] } }),
    db.prepare(`UPDATE waitlist SET ${column} = 1, ${column}_at = ?2 WHERE id = ?1 RETURNING *`).bind(id, now),
  ]);
  const updated = results.at(-1).results[0];
  if (!updated) return c.json({ error: "Not found" }, 404);
  return c.json(shapeWaitlist(updated));
}

// POST /api/admin/waitlist/:id/send-link — "we're live" email.
admin.post("/waitlist/:id/send-link", (c) =>
  emailWaitlistEntry(c, {
    send: (email) => sendWaitlistLinkEmail(c.env, email),
    column: "link_sent",
    action: "waitlist_send_link",
  })
);

// Invite codes: 10 characters without look-alikes (no 0/O, 1/I/L).
const INVITE_ALPHABET = [..."ABCDEFGHJKMNPQRSTUVWXYZ23456789"];
function newInviteCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join("");
}
const PERSONAL_INVITE_DAYS = 30;

// POST /api/admin/waitlist/:id/send-vip-invite — emails an invite link
// (/invite/<code>). By default a PERSONAL code is made for this person: one
// sign-up, valid 30 days (a forwarded link can't open the site to everyone).
// Body { inviteCode } sends an existing shared code instead.
admin.post("/waitlist/:id/send-vip-invite", async (c) => {
  const id = parseId(c);
  if (!id) return invalidId(c);
  const db = c.env.DB;
  const body = await readJson(c);
  const requested = typeof body.inviteCode === "string" ? body.inviteCode.trim().toUpperCase() : "";
  if (requested) {
    const codeRow = await db.prepare(
      "SELECT code FROM invite_codes WHERE code = ?1 AND is_active = 1 AND (expires_at IS NULL OR expires_at > ?2) AND (max_uses IS NULL OR uses < max_uses)"
    ).bind(requested, new Date().toISOString()).first();
    if (!codeRow) return c.json({ error: "That invite code doesn't exist or is inactive." }, 400);
    return emailWaitlistEntry(c, {
      send: (email) => sendWaitlistVipInvite(c.env, email, codeRow.code),
      column: "vip_invited", action: "waitlist_send_vip_invite",
      // The code itself is never logged (it is a credential for VIP sign-up).
      detail: "chosen_code",
    });
  }
  if (!(await db.prepare("SELECT id FROM waitlist WHERE id = ?1").bind(id).first())) return c.json({ error: "Not found" }, 404);
  const code = newInviteCode();
  const expires = new Date(Date.now() + PERSONAL_INVITE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const created = await db.prepare(
    "INSERT INTO invite_codes (code, max_uses, expires_at, note) VALUES (?1, 1, ?2, ?3) RETURNING id"
  ).bind(code, expires, `waitlist #${id}`).first();
  const res = await emailWaitlistEntry(c, {
    send: (email) => sendWaitlistVipInvite(c.env, email, code),
    column: "vip_invited", action: "waitlist_send_vip_invite",
    detail: `personal_code #${created.id}`,
  });
  // Not sent → the new code is removed again (nobody has it).
  if (res.status >= 400) await db.prepare("DELETE FROM invite_codes WHERE id = ?1 AND uses = 0").bind(created.id).run();
  return res;
});

// ── invite codes ─────────────────────────────────────────────────────────────

const shapeInvite = (r) => r && ({ ...r, is_active: bool(r.is_active) });

// GET /api/admin/invites — every invite code with how often it was used.
admin.get("/invites", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT id, code, is_active, max_uses, uses, expires_at, note, created_at FROM invite_codes ORDER BY created_at DESC, id DESC LIMIT 300"
  ).all();
  return c.json(results.map(shapeInvite));
});

// POST /api/admin/invites — body { max_uses?, expires_days?, note? }: a new
// code (made here, so it can't be guessed). max_uses empty = unlimited.
admin.post("/invites", async (c) => {
  const body = await readJson(c);
  const maxUses = body.max_uses == null || body.max_uses === "" ? null : Number(body.max_uses);
  if (maxUses !== null && !(Number.isInteger(maxUses) && maxUses >= 1 && maxUses <= 10000)) {
    return c.json({ error: "Number of sign-ups must be a whole number from 1 to 10000 (or empty for no limit)." }, 400);
  }
  const days = body.expires_days == null || body.expires_days === "" ? null : Number(body.expires_days);
  if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= 365)) {
    return c.json({ error: "Days must be a whole number from 1 to 365 (or empty for no end)." }, 400);
  }
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 200) : "";
  const expires = days ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString() : null;
  const db = c.env.DB;
  const row = await db.prepare(
    "INSERT INTO invite_codes (code, max_uses, expires_at, note) VALUES (?1, ?2, ?3, ?4) RETURNING id, code, is_active, max_uses, uses, expires_at, note, created_at"
  ).bind(newInviteCode(), maxUses, expires, note || null).first();
  // Logged without the code itself (a credential).
  await logStmt(c, { action: "invite_create", targetType: "waitlist", targetId: row.id, detail: `max_uses=${maxUses ?? "∞"} days=${days ?? "∞"} ${note}` }).run();
  return c.json(shapeInvite(row), 201);
});

// POST /api/admin/invites/:id/deactivate — the code stops working at once.
admin.post("/invites/:id/deactivate", async (c) => {
  const id = parseId(c);
  if (!id) return invalidId(c);
  const db = c.env.DB;
  const results = await db.batch([
    logStmt(c, { action: "invite_deactivate", targetType: "waitlist", targetId: id, onlyIf: { sql: "EXISTS (SELECT 1 FROM invite_codes WHERE id = ?6 AND is_active = 1)", params: [id] } }),
    db.prepare("UPDATE invite_codes SET is_active = 0 WHERE id = ?1 RETURNING id, code, is_active, max_uses, uses, expires_at, note, created_at").bind(id),
  ]);
  const row = results.at(-1).results[0];
  if (!row) return c.json({ error: "Not found" }, 404);
  return c.json(shapeInvite(row));
});

// ── listings ─────────────────────────────────────────────────────────────────

// GET /api/admin/listings?filter=all|pending|reported&limit&offset
// Deleted listings are never shown. ("pending" is kept for the dashboard's
// filter; D1 has no pending status, so it returns nothing.)
admin.get("/listings", async (c) => {
  const filter = c.req.query("filter") || "all";
  if (!["all", "pending", "reported"].includes(filter)) return c.json({ error: "Invalid filter" }, 400);
  const { limit, offset } = paging(c);
  const conditions = ["l.status <> 'deleted'"];
  if (filter === "pending") conditions.push("l.status = 'pending'");
  // "Reported": a member reported it (an open report about this listing), or
  // it was flagged. Nothing on the site sets is_flagged any more, so on its own
  // this filter was always empty.
  if (filter === "reported") {
    conditions.push("(l.is_flagged = 1 OR EXISTS (SELECT 1 FROM reports r WHERE r.listing_id = l.id AND r.status = 'open'))");
  }
  const { results } = await c.env.DB.prepare(
    `SELECT l.*,
            s.username   AS seller_username,
            s.avatar_url AS seller_avatar,
            s.is_banned  AS seller_is_banned,
            ${IMAGES_SQL}
     FROM listings l
     LEFT JOIN users s ON s.id = l.seller_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY l.created_at DESC, l.id DESC
     LIMIT ?1 OFFSET ?2`
  ).bind(limit, offset).all();
  return c.json(results.map(shapeListing));
});

// POST /api/admin/listings/:id/feature — toggles "Featured Spotlight".
admin.post("/listings/:id/feature", async (c) => {
  const id = parseId(c);
  if (!id) return invalidId(c);
  const db = c.env.DB;
  const results = await db.batch([
    logStmt(c, {
      action: "listing_feature_toggle", targetType: "listing", targetId: id,
      onlyIf: { sql: "EXISTS (SELECT 1 FROM listings WHERE id = ?6 AND status <> 'deleted')", params: [id] },
    }),
    db.prepare("UPDATE listings SET is_featured = 1 - is_featured WHERE id = ?1 AND status <> 'deleted' RETURNING id, title, is_featured").bind(id),
  ]);
  const listing = results.at(-1).results[0];
  if (!listing) return c.json({ error: "Listing not found" }, 404);
  return c.json({ success: true, listing: shapeListing(listing) });
});

// Why a moderator hid or removed a listing — told to the seller in their
// language. Body { reason } of the hide and delete routes; default "other".
export const MODERATION_REASONS = {
  scam: ["it looks like a scam or a misleading offer", "ის თაღლითობას ან შეცდომაში შემყვან შეთავაზებას ჰგავს"],
  prohibited: ["it offers an item that isn't allowed on Cosmeo", "მასში Cosmeo-ზე აკრძალული ნივთია"],
  photos: ["its photos are not real photos of the item (stock or someone else's photos)", "მისი ფოტოები ნივთის რეალური ფოტოები არ არის (ინტერნეტიდან ან სხვისი ფოტოებია)"],
  duplicate: ["it repeats another listing", "ის სხვა განცხადებას იმეორებს"],
  other: ["it breaks the marketplace rules", "ის მარკეტფლეისის წესებს არღვევს"],
};
async function readReason(c) {
  const { reason } = await readJson(c);
  return Object.hasOwn(MODERATION_REASONS, reason) ? reason : "other";
}

// GET /api/admin/listings/:id — one listing in ANY state (hidden, waiting for
// payment, banned seller, deleted), with its seller and open reports, so a
// moderator can check a report. Reading is not logged; changes are.
admin.get("/listings/:id", async (c) => {
  const id = parseId(c);
  if (!id) return invalidId(c);
  const row = await c.env.DB.prepare(
    `SELECT l.*, s.username AS seller_username, s.avatar_url AS seller_avatar, s.is_banned AS seller_is_banned,
            ${IMAGES_SQL},
            (SELECT count(*) FROM reports r WHERE r.listing_id = l.id AND r.status = 'open') AS open_reports
     FROM listings l LEFT JOIN users s ON s.id = l.seller_id WHERE l.id = ?1`
  ).bind(id).first();
  if (!row) return c.json({ error: "Listing not found" }, 404);
  return c.json(shapeListing(row));
});

// POST /api/admin/listings/:id/hide — body { reason }: hides a listing from
// everyone but its seller while it is checked (is_flagged). The seller is told why.
admin.post("/listings/:id/hide", async (c) => {
  const id = parseId(c);
  if (!id) return invalidId(c);
  const reason = await readReason(c);
  const db = c.env.DB;
  const listing = await db.prepare("SELECT id, title, seller_id FROM listings WHERE id = ?1 AND status <> 'deleted'").bind(id).first();
  if (!listing) return c.json({ error: "Listing not found" }, 404);
  const visible = "EXISTS (SELECT 1 FROM listings WHERE id = ?6 AND status <> 'deleted' AND is_flagged = 0)";
  const [en, ka] = MODERATION_REASONS[reason];
  const results = await db.batch([
    logStmt(c, { action: "listing_hide", targetType: "listing", targetId: id, detail: reason, onlyIf: { sql: visible, params: [id] } }),
    db.prepare(
      `INSERT INTO notifications (user_id, type, message_en, message_ka, link)
       SELECT ?1, 'listing_hidden', ?2, ?3, ?4
       WHERE EXISTS (SELECT 1 FROM users WHERE id = ?1 AND deleted_at IS NULL)
         AND EXISTS (SELECT 1 FROM listings WHERE id = ?5 AND status <> 'deleted' AND is_flagged = 0)`
    ).bind(
      listing.seller_id,
      `Your listing "${listing.title}" is hidden while our moderators check it, because ${en}. Other members can't see it for now.`,
      `შენი განცხადება „${listing.title}“ დროებით დამალულია, სანამ მოდერატორები შეამოწმებენ, რადგან ${ka}. ჯერჯერობით სხვები მას ვერ ხედავენ.`,
      `/item/${id}`, id
    ),
    db.prepare("UPDATE listings SET is_flagged = 1 WHERE id = ?1 AND status <> 'deleted' RETURNING id, title, is_flagged").bind(id),
  ]);
  const updated = results.at(-1).results[0];
  if (!updated) return c.json({ error: "Listing not found" }, 404);
  return c.json({ success: true, listing: shapeListing(updated) });
});

// POST /api/admin/listings/:id/approve — "this listing is fine": shows it
// again (clears the moderation flag) and closes the open reports about it as
// "ignored", so it leaves the moderation queue and they can't hide it again
// straight away. Its own status (live / sold / waiting for payment) is left
// as it is.
admin.post("/listings/:id/approve", async (c) => {
  const id = parseId(c);
  if (!id) return invalidId(c);
  const db = c.env.DB;
  const live = "EXISTS (SELECT 1 FROM listings WHERE id = ?6 AND status <> 'deleted')";
  const results = await db.batch([
    logStmt(c, { action: "listing_approve", targetType: "listing", targetId: id, onlyIf: { sql: live, params: [id] } }),
    // "ignored": one of the statuses the admin Reports tab can filter by.
    db.prepare(
      `UPDATE reports SET status = 'ignored', resolution_note = 'Listing checked and approved by a moderator.',
              reviewed_at = ?2, reviewed_by = ?3
       WHERE listing_id = ?1 AND status = 'open' AND EXISTS (SELECT 1 FROM listings WHERE id = ?1 AND status <> 'deleted')`
    ).bind(id, new Date().toISOString(), c.get("userId")),
    db.prepare("UPDATE listings SET is_flagged = 0 WHERE id = ?1 AND status <> 'deleted' RETURNING *").bind(id),
  ]);
  const listing = results.at(-1).results[0];
  if (!listing) return c.json({ error: "Listing not found" }, 404);
  return c.json({ success: true, listing: shapeListing(listing) });
});

// DELETE /api/admin/listings/:id — SOFT delete (conversations and their
// messages are kept). Photos are removed from storage afterwards (best
// effort) and the seller is notified, in the same batch as the delete.
admin.delete("/listings/:id", async (c) => {
  const id = parseId(c);
  if (!id) return invalidId(c);
  const db = c.env.DB;
  const reason = await readReason(c);
  const listing = await db.prepare("SELECT id, title, seller_id FROM listings WHERE id = ?1 AND status <> 'deleted'").bind(id).first();
  if (!listing) return c.json({ error: "Listing not found" }, 404);
  const imageUrls = (await db.prepare("SELECT image_url FROM listing_images WHERE listing_id = ?1").bind(id).all()).results.map((r) => r.image_url);
  const [reasonEn, reasonKa] = MODERATION_REASONS[reason];

  // One transaction: every guarded statement runs only while the listing is
  // still undeleted, then the delete itself goes last (see logStmt).
  const live = "EXISTS (SELECT 1 FROM listings WHERE id = ?6 AND status <> 'deleted')";
  const statements = [
    logStmt(c, { action: "listing_delete", targetType: "listing", targetId: id, detail: `${reason}: ${listing.title}`, onlyIf: { sql: live, params: [id] } }),
    db.prepare("DELETE FROM listing_images WHERE listing_id = ?1 AND EXISTS (SELECT 1 FROM listings WHERE id = ?1 AND status <> 'deleted')").bind(id),
  ];
  if (listing.seller_id) {
    statements.push(db.prepare(
      `INSERT INTO notifications (user_id, type, message_en, message_ka)
       SELECT ?1, 'listing_removed', ?2, ?3
       WHERE EXISTS (SELECT 1 FROM users WHERE id = ?1 AND deleted_at IS NULL)
         AND EXISTS (SELECT 1 FROM listings WHERE id = ?4 AND status <> 'deleted')`
    ).bind(
      listing.seller_id,
      `Your listing "${listing.title}" was removed by our moderators, because ${reasonEn}. If you think this is a mistake, write to hello@cosmeo.shop.`,
      `შენი განცხადება „${listing.title}“ მოდერატორებმა წაშალეს, რადგან ${reasonKa}. თუ ფიქრობ, რომ შეცდომაა, მოგვწერე: hello@cosmeo.shop.`,
      id
    ));
  }
  // Open reports about it are settled by the removal.
  statements.push(db.prepare(
    `UPDATE reports SET status = 'resolved', resolution_note = 'Listing removed', reviewed_at = ?2, reviewed_by = ?3
     WHERE listing_id = ?1 AND status = 'open' AND EXISTS (SELECT 1 FROM listings WHERE id = ?1 AND status <> 'deleted')`
  ).bind(id, new Date().toISOString(), c.get("userId")));
  statements.push(db.prepare("UPDATE listings SET status = 'deleted', is_active = 0, is_featured = 0 WHERE id = ?1 AND status <> 'deleted' RETURNING id").bind(id));
  const results = await db.batch(statements);
  if ((results.at(-1).results?.length ?? 0) !== 1) return c.json({ error: "Listing not found" }, 404);

  const cleanup = Promise.allSettled(imageUrls.map((u) => deleteMediaUrl(c.env, u)));
  try { c.executionCtx.waitUntil(cleanup); } catch { await cleanup; }
  return c.json({ success: true });
});

// ── users ────────────────────────────────────────────────────────────────────

// GET /api/admin/users?search&limit&offset — deleted accounts are hidden.
admin.get("/users", async (c) => {
  const search = (c.req.query("search") || "").trim().slice(0, 100);
  const { limit, offset } = paging(c);
  const where = ["u.deleted_at IS NULL"];
  const params = [];
  if (search) {
    params.push(likePattern(search));
    where.push(`(u.username LIKE ?${params.length} ESCAPE '\\' OR u.email LIKE ?${params.length} ESCAPE '\\')`);
  }
  params.push(limit, offset);
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.username, u.email, u.avatar_url, u.is_admin, u.is_verified, u.is_banned,
            u.warning_count, ${salesCountSql("u")} AS sales_count, u.rating, u.review_count, u.created_at, u.access_status, u.account_type, u.ban_reason, u.banned_until,
            (SELECT count(*) FROM listings WHERE seller_id = u.id AND status <> 'deleted') AS listings_count
     FROM users u
     WHERE ${where.join(" AND ")}
     ORDER BY u.created_at DESC, u.id DESC
     LIMIT ?${params.length - 1} OFFSET ?${params.length}`
  ).bind(...params).all();
  // "Maybe the same person": other accounts on the same device / network.
  const links = await linkedAccounts(c.env.DB, results.map((r) => r.id));
  return c.json(results.map((r) => ({ ...shapeUser(r), linked_accounts: links[r.id] || [] })));
});

// POST /api/admin/users/:id/verify — toggles the "Verified Creator" badge.
admin.post("/users/:id/verify", async (c) => {
  const id = parseId(c);
  if (!id) return invalidId(c);
  if (!(await loadUser(c, id))) return c.json({ error: "User not found" }, 404);
  const db = c.env.DB;
  const results = await db.batch([
    logStmt(c, { action: "user_verify_toggle", targetType: "user", targetId: id, onlyIf: { sql: "EXISTS (SELECT 1 FROM users WHERE id = ?6 AND deleted_at IS NULL)", params: [id] } }),
    db.prepare("UPDATE users SET is_verified = 1 - is_verified WHERE id = ?1 AND deleted_at IS NULL RETURNING id, username, is_verified").bind(id),
  ]);
  const user = results.at(-1).results[0];
  if (!user) return c.json({ error: "User not found" }, 404);
  return c.json({ success: true, user: shapeUser(user) });
});

// Punitive actions: never on admin accounts or deleted accounts. The SQL
// repeats the guard so a concurrent promotion can't slip through.
const NOT_ADMIN_SQL = "deleted_at IS NULL AND is_admin = 0 AND access_status <> 'ADMIN'";

// `set` may use ?2, ?3… bound from `setParams`; `detail` goes to the audit log.
async function moderateUser(c, { action, set, setParams = [], detail = null, notify = null }) {
  const id = parseId(c);
  if (!id) return invalidId(c);
  const target = await loadUser(c, id);
  if (!target) return c.json({ error: "User not found" }, 404);
  if (isAdminRow(target)) return c.json({ error: ADMIN_TARGET_REFUSED }, 403);
  const db = c.env.DB;
  const statements = [
    logStmt(c, { action, targetType: "user", targetId: id, detail, onlyIf: { sql: `EXISTS (SELECT 1 FROM users WHERE id = ?6 AND ${NOT_ADMIN_SQL})`, params: [id] } }),
  ];
  if (notify) {
    statements.push(db.prepare(
      `INSERT INTO notifications (user_id, type, message_en, message_ka)
       SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM users WHERE id = ?1 AND ${NOT_ADMIN_SQL})`
    ).bind(id, notify.type, notify.en, notify.ka));
  }
  statements.push(db.prepare(`UPDATE users SET ${set} WHERE id = ?1 AND ${NOT_ADMIN_SQL} RETURNING id, username, warning_count, is_banned, ban_reason, banned_until, access_status`).bind(id, ...setParams));
  const results = await db.batch(statements);
  const user = results.at(-1).results[0];
  if (!user) return c.json({ error: ADMIN_TARGET_REFUSED }, 403);
  return c.json({ success: true, user: shapeUser(user) });
}

// POST /api/admin/users/:id/warn — +1 warning and an in-app notification.
admin.post("/users/:id/warn", (c) =>
  moderateUser(c, {
    action: "user_warn",
    set: "warning_count = warning_count + 1",
    notify: {
      type: "warning",
      en: "You have received a warning from our moderation team for violating our community marketplace guidelines. Please review our Terms & Safety policy.",
      ka: "მოდერაციისგან გაფრთხილება მიიღე, რადგან საზოგადოების წესებს არღვევდი. გადახედე ჩვენს წესებს და უსაფრთხოების რჩევებს.",
    },
  })
);
// Suspend (for N days) and ban (until lifted) both set is_banned; body
// { reason?, days? }. The reason is shown to the member when they try to sign
// in; a suspension ends by itself when its time is up (daily job, or at the
// next sign-in). The DB trigger revokes the member's sessions immediately.
async function readBan(c, { defaultDays }) {
  const body = await readJson(c);
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
  const days = body.days == null || body.days === "" ? defaultDays : Number(body.days);
  if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= 365)) {
    return { error: "Days must be a whole number from 1 to 365." };
  }
  const until = days ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString() : null;
  return { reason: reason || null, until, days };
}
const banRoute = (action, defaultDays) => async (c) => {
  const ban = await readBan(c, { defaultDays });
  if (ban.error) return c.json({ error: ban.error }, 400);
  return moderateUser(c, {
    action,
    set: "is_banned = 1, ban_reason = ?2, banned_until = ?3",
    setParams: [ban.reason, ban.until],
    detail: `${ban.days ? `${ban.days} days` : "until lifted"}${ban.reason ? `: ${ban.reason}` : ""}`,
  });
};
admin.post("/users/:id/suspend", banRoute("user_suspend", 7));
admin.post("/users/:id/ban", banRoute("user_ban", null));
admin.post("/users/:id/unban", (c) => moderateUser(c, { action: "user_unban", set: "is_banned = 0, ban_reason = NULL, banned_until = NULL" }));

// POST /api/admin/users/:id/grant-access — a waitlisted account gets full
// access (VIP) and is told so in the app.
admin.post("/users/:id/grant-access", (c) =>
  moderateUser(c, {
    action: "user_grant_access",
    set: "access_status = 'VIP'",
    notify: {
      type: "system",
      en: "Welcome! You now have full access to Cosmeo — you can browse, message and sell.",
      ka: "მოგესალმებით! ახლა Cosmeo-ზე სრული წვდომა გაქვს — შეგიძლია დაათვალიერო, მისწერო და გაყიდო.",
    },
  })
);

// ── reports ──────────────────────────────────────────────────────────────────

// GET /api/admin/reports?status&reason&limit&offset
admin.get("/reports", async (c) => {
  const status = c.req.query("status") || "";
  const reason = (c.req.query("reason") || "").slice(0, 100);
  if (status && !REPORT_STATUSES.has(status)) return c.json({ error: "Invalid status" }, 400);
  const { limit, offset } = paging(c);
  const where = [];
  const params = [];
  if (status) { params.push(status); where.push(`r.status = ?${params.length}`); }
  if (reason) { params.push(reason); where.push(`r.reason = ?${params.length}`); }
  params.push(limit, offset);
  const { results } = await c.env.DB.prepare(
    `SELECT r.*,
            reporter.id            AS reporter_id,
            reporter.username      AS reporter_username,
            reporter.avatar_url    AS reporter_avatar,
            reported.id            AS reported_id,
            reported.username      AS reported_username,
            reported.avatar_url    AS reported_avatar,
            reported.is_banned     AS reported_is_banned,
            reported.warning_count AS reported_warning_count,
            reviewer.username      AS reviewed_by_username,
            l.title                AS listing_title
     FROM reports r
     LEFT JOIN users reporter ON reporter.id = r.reporter_id
     LEFT JOIN users reported ON reported.id = r.reported_user_id
     LEFT JOIN users reviewer ON reviewer.id = r.reviewed_by
     LEFT JOIN listings l     ON l.id = r.listing_id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT ?${params.length - 1} OFFSET ?${params.length}`
  ).bind(...params).all();
  return c.json(results.map(shapeReport));
});

// GET /api/admin/reports/reasons — distinct reasons for the filter dropdown.
admin.get("/reports/reasons", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT DISTINCT reason FROM reports ORDER BY reason").all();
  return c.json(results.map((r) => r.reason));
});

// PATCH /api/admin/reports/:id — body { status: "resolved"|"ignored", resolution_note? }
admin.patch("/reports/:id", async (c) => {
  const id = parseId(c);
  if (!id) return invalidId(c);
  const { status, resolution_note: note = "" } = await readJson(c);
  if (status !== "resolved" && status !== "ignored") return c.json({ error: "Status must be resolved or ignored" }, 400);
  if (typeof note !== "string" || note.length > 1000) return c.json({ error: "Resolution note must be text of at most 1000 characters" }, 400);
  const db = c.env.DB;
  const results = await db.batch([
    logStmt(c, { action: `report_${status}`, targetType: "report", targetId: id, onlyIf: { sql: "EXISTS (SELECT 1 FROM reports WHERE id = ?6)", params: [id] } }),
    db.prepare("UPDATE reports SET status = ?2, resolution_note = ?3, reviewed_at = ?4, reviewed_by = ?5 WHERE id = ?1 RETURNING *")
      .bind(id, status, note, new Date().toISOString(), c.get("userId")),
  ]);
  const report = results.at(-1).results[0];
  if (!report) return c.json({ error: "Report not found" }, 404);
  return c.json(report);
});

// GET /api/admin/reports/:id/conversation — read-only view of the chat a
// report is about (audit SEC-14). Only conversations that were reported can
// be read this way, and every look is written to admin_action_log
// (report_conversation_view, with the conversation id) in the same batch
// that reads the messages. Reading marks nothing as read.
admin.get("/reports/:id/conversation", async (c) => {
  const id = parseId(c);
  if (!id) return invalidId(c);
  const db = c.env.DB;
  const report = await db.prepare("SELECT id, conversation_id FROM reports WHERE id = ?1").bind(id).first();
  if (!report?.conversation_id) return c.json({ error: "Conversation not found" }, 404);
  const convId = report.conversation_id;
  const [, convRes, msgRes] = await db.batch([
    logStmt(c, { action: "report_conversation_view", targetType: "report", targetId: id, detail: `conversation ${convId}`,
      onlyIf: { sql: "EXISTS (SELECT 1 FROM conversations WHERE id = ?6)", params: [convId] } }),
    db.prepare(
      `SELECT cv.id, cv.listing_id, cv.created_at, l.title AS listing_title,
              cv.buyer_id,  CASE WHEN b.deleted_at IS NOT NULL THEN 'Deleted User' ELSE b.username END AS buyer_username,
              cv.seller_id, CASE WHEN s.deleted_at IS NOT NULL THEN 'Deleted User' ELSE s.username END AS seller_username
       FROM conversations cv
       LEFT JOIN users b ON b.id = cv.buyer_id
       LEFT JOIN users s ON s.id = cv.seller_id
       LEFT JOIN listings l ON l.id = cv.listing_id
       WHERE cv.id = ?1`
    ).bind(convId),
    db.prepare(
      `SELECT * FROM (
         SELECT m.id, m.conversation_id, m.sender_id, m.body, m.created_at,
                CASE WHEN u.deleted_at IS NOT NULL THEN 'Deleted User' ELSE u.username END AS username,
                (SELECT json_group_array(json_object('id', ma.id, 'url', ma.image_url, 'thumbUrl', ma.thumb_url))
                   FROM (SELECT id, image_url, thumb_url FROM message_attachments WHERE message_id = m.id ORDER BY id) ma) AS attachments
         FROM messages m JOIN users u ON u.id = m.sender_id
         WHERE m.conversation_id = ?1
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT ${MAX_MESSAGES_RETURNED})
       ORDER BY created_at ASC, id ASC`
    ).bind(convId),
  ]);
  const conversation = convRes.results[0];
  if (!conversation) return c.json({ error: "Conversation not found" }, 404);
  return c.json({ report_id: id, conversation, messages: msgRes.results.map((r) => shapeMessage(r)) });
});

// ── events (worker/routes/adminEvents.js) ────────────────────────────────────
admin.route("/events", adminEvents);

// Anything else under /api/admin: JSON 404, reached only AFTER requireAdmin,
// so non-admins can't map which admin routes exist.
admin.all("*", (c) => c.json({ error: "Not found" }, 404));

export default admin;
