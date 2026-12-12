// /api/reports — members report a user and/or a listing (port of the member
// part of server/routes/reports.js). Admins review reports through
// /api/admin/reports (worker/routes/admin.js); the old /api/reports/admin*
// routes are not ported because the frontend no longer uses them.
//
// Behind apiGate (logged-in VIP/ADMIN, or everyone once PUBLIC_LAUNCH=true).
//
// Changes compared with the old Express server:
//   - The reported user and listing must exist (the old server stored any id).
//   - A conversation can only be attached by one of its two participants, so
//     a report can never point an admin at someone else's private chat; if a
//     user is reported too, they must be the other participant.
//   - You cannot report yourself or your own listing.
//   - Per-account rate limit.
import { Hono } from "hono";
import { z } from "zod";
import { first } from "../lib/db.js";
import { hitLimit } from "../lib/rateLimit.js";

export const VALID_REASONS = [
  "report_reason_scam",
  "report_reason_fake_listing",
  "report_reason_offplatform",
  "report_reason_harassment",
  "report_reason_counterfeit",
  "report_reason_other",
];
const REPORTS_PER_HOUR = 20;
// Open reports from this many different members hide a listing until a
// moderator approves (unhides) or deletes it in the admin dashboard.
export const AUTO_HIDE_REPORTS = 3;
const HOUR = 60 * 60 * 1000;

const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const createReportSchema = z.object({
  reported_user_id: id.nullable().optional(),
  listing_id:       id.nullable().optional(),
  conversation_id:  id.nullable().optional(),
  reason:           z.enum(VALID_REASONS),
  detail:           z.string().max(500).optional().default(""),
});

const reports = new Hono();

async function readJson(c) {
  try {
    const body = await c.req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : {};
  } catch {
    return {};
  }
}

// POST /api/reports → 201 { id, status, created_at }
reports.post("/", async (c) => {
  const db = c.env.DB;
  const me = c.get("userId");
  const limit = await hitLimit(c, `report:${me}`, HOUR, REPORTS_PER_HOUR);
  if (limit.limited) {
    c.header("Retry-After", String(limit.retryAfter));
    return c.json({ error: "Too many reports. Please try again later." }, 429);
  }

  const parsed = createReportSchema.safeParse(await readJson(c));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || "Invalid payload" }, 400);
  const { reason } = parsed.data;
  const reportedUserId = parsed.data.reported_user_id ?? null;
  const listingId = parsed.data.listing_id ?? null;
  const conversationId = parsed.data.conversation_id ?? null;
  const detail = parsed.data.detail.trim();

  if (!reportedUserId && !listingId) return c.json({ error: "Must supply reported_user_id or listing_id" }, 400);
  if (reportedUserId === me) return c.json({ error: "Cannot report yourself" }, 400);

  if (reportedUserId) {
    const u = await first(db, "SELECT id FROM users WHERE id = ?1", reportedUserId);
    if (!u) return c.json({ error: "User not found" }, 404);
  }
  if (listingId) {
    const l = await first(db, "SELECT seller_id FROM listings WHERE id = ?1", listingId);
    if (!l) return c.json({ error: "Listing not found" }, 404);
    if (l.seller_id === me) return c.json({ error: "Cannot report your own listing" }, 400);
  }
  if (conversationId) {
    const cv = await first(db, "SELECT buyer_id, seller_id FROM conversations WHERE id = ?1", conversationId);
    const isParticipant = cv && (cv.buyer_id === me || cv.seller_id === me);
    if (!isParticipant) return c.json({ error: "Conversation not found" }, 404);
    const other = cv.buyer_id === me ? cv.seller_id : cv.buyer_id;
    if (reportedUserId && reportedUserId !== other) {
      return c.json({ error: "The reported user is not part of this conversation" }, 400);
    }
  }

  const dupe = await first(
    db,
    `SELECT id FROM reports
     WHERE reporter_id = ?1 AND status = 'open'
       AND ((?2 IS NOT NULL AND reported_user_id = ?2) OR (?3 IS NOT NULL AND listing_id = ?3))
     LIMIT 1`,
    me, reportedUserId, listingId
  );
  if (dupe) return c.json({ error: "You already have an open report for this target" }, 409);

  // The duplicate check is repeated INSIDE the insert, so a double-clicked
  // "Report" can't file two identical open reports. In the same transaction,
  // a listing reported by AUTO_HIDE_REPORTS different members (open reports)
  // is hidden from the catalog until a moderator looks at it (is_flagged).
  const [inserted] = await db.batch([
    db.prepare(
      `INSERT INTO reports (reporter_id, reported_user_id, listing_id, conversation_id, reason, detail)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6
       WHERE NOT EXISTS (
         SELECT 1 FROM reports
         WHERE reporter_id = ?1 AND status = 'open'
           AND ((?2 IS NOT NULL AND reported_user_id = ?2) OR (?3 IS NOT NULL AND listing_id = ?3)))
       RETURNING id, status, created_at`
    ).bind(me, reportedUserId, listingId, conversationId, reason, detail),
    db.prepare(
      `UPDATE listings SET is_flagged = 1
       WHERE ?1 IS NOT NULL AND id = ?1 AND is_flagged = 0 AND status <> 'deleted'
         AND (SELECT count(DISTINCT reporter_id) FROM reports WHERE listing_id = ?1 AND status = 'open') >= ?2`
    ).bind(listingId, AUTO_HIDE_REPORTS),
  ]);
  const row = inserted.results?.[0];
  if (!row) return c.json({ error: "You already have an open report for this target" }, 409);
  return c.json(row, 201);
});

export default reports;
