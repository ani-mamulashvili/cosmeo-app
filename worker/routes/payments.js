// /api/payments — paid extras through Bank of Georgia online payments.
//
//   POST /api/payments/start     { product: "boost" | "extra_listing", listing_id }
//        → { payment_id, redirect_url }  (the member pays on the bank's page)
//   POST /api/payments/callback  the bank's signed message (public; the
//        signature is checked before anything is read)
//   GET  /api/payments/:id       the member's own payment status (asks the
//        bank directly if its message hasn't arrived after 20 seconds)
//
// Switched off unless PAYMENTS_ENABLED="true" and both bank keys are set
// (worker/lib/bog.js). An extra is switched on only by a "completed" status
// from the bank for the full amount, exactly once (applyStatus).
import { Hono } from "hono";
import { first } from "../lib/db.js";
import { hitLimit } from "../lib/rateLimit.js";
import { paymentsEnabled, createOrder, getOrder, verifyCallback, BankError } from "../lib/bog.js";
import { notifyFollowers } from "../lib/follows.js";

// What can be bought, for how much (lari) and for how long.
export const PRODUCTS = {
  boost:         { amount: 2, days: 3,  description: "Cosmeo boost (3 days)" },
  extra_listing: { amount: 2, days: 30, description: "Cosmeo extra listing (30 days)" },
};

export const PAYMENTS_OFF = "Payments are not available yet.";
const BANK_DOWN = "The payment service isn't answering. Please try again in a moment.";
const STARTS_PER_HOUR = 20;
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

const payments = new Hono();
const parseId = (v) => (/^\d{1,15}$/.test(String(v ?? "")) && Number(v) > 0 ? Number(v) : null);
const siteUrl = (env) => String(env?.CLIENT_URL || "https://www.cosmeo.shop").replace(/\/+$/, "");

export function paymentsConfig(env) {
  const on = paymentsEnabled(env);
  return on ? { enabled: true, products: PRODUCTS } : { enabled: false };
}

// Apply the bank's status to a payment. Safe to call many times (callback
// retries, status checks): the extra is switched on only while the payment is
// still unpaid, in the same transaction that marks it paid.
export async function applyStatus(db, payment, bankStatus, paidAmount, env = null) {
  const id = payment.id;
  if (bankStatus === "completed") {
    if (!(Number(paidAmount) + 0.001 >= Number(payment.amount))) {
      console.error(`[payments] payment ${id}: paid ${paidAmount} < expected ${payment.amount}; not applied`);
      return "amount_mismatch";
    }
    const unpaid = "EXISTS (SELECT 1 FROM payments WHERE id = ?2 AND status IN ('created', 'pending'))";
    // A boost only applies to a listing that is still live (the same rule as
    // when the payment starts). If it was sold, deleted or hidden while the
    // member was paying, nothing changes here and the "paid but not applied"
    // branch below tells the member and logs that a refund is needed.
    const effect = payment.product === "boost"
      ? db.prepare(
          `UPDATE listings SET boosted_until = strftime('%Y-%m-%dT%H:%M:%fZ',
             max(coalesce(boosted_until, ''), ${NOW}), '+${PRODUCTS.boost.days} days')
           WHERE id = ?1 AND status = 'active' AND is_active = 1 AND is_flagged = 0 AND ${unpaid}`).bind(payment.listing_id, id)
      : db.prepare(
          `UPDATE listings SET awaiting_payment = 0, is_active = 1, created_at = ${NOW},
             paid_until = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+${PRODUCTS.extra_listing.days} days')
           WHERE id = ?1 AND status = 'active' AND ${unpaid}`).bind(payment.listing_id, id);
    const results = await db.batch([
      effect,
      db.prepare(`UPDATE payments SET status = 'paid', paid_at = coalesce(paid_at, ${NOW}), updated_at = ${NOW}
                  WHERE id = ?1 AND status IN ('created', 'pending')`).bind(id),
    ]);
    // Nothing changed: already paid (a repeat) or already failed/refunded.
    const paidNow = (results[1].meta?.changes ?? 0) > 0;
    // Paid, but the extra could not be switched on (the listing was sold or
    // deleted while the member was paying): never stay silent about money.
    if (paidNow && (results[0].meta?.changes ?? 0) === 0) {
      console.error(`[payments] payment ${id} (${payment.product}) paid but NOT applied: listing ${payment.listing_id} is no longer live — refund needed`);
      await db.prepare(
        `INSERT INTO notifications (user_id, type, message_en, message_ka)
         VALUES (?1, 'system', ?2, ?3)`
      ).bind(payment.user_id,
        "Your payment went through, but the listing is no longer live, so the extra couldn't be switched on. We'll refund you — or write to hello@cosmeo.shop.",
        "გადახდა შესრულდა, მაგრამ განცხადება აღარ არის აქტიური, ამიტომ სერვისი ვერ ჩაირთო. თანხას დაგიბრუნებთ — ან მოგვწერე: hello@cosmeo.shop."
      ).run().catch(() => {});
      return "paid_not_applied";
    }
    if (paidNow && payment.product === "extra_listing" && env) {
      const seller = await first(db, "SELECT seller_id FROM listings WHERE id = ?1", payment.listing_id);
      if (seller) await notifyFollowers(env, seller.seller_id, payment.listing_id);
    }
    return paidNow ? "paid" : "already_settled";
  }
  if (bankStatus === "rejected") {
    await db.prepare(`UPDATE payments SET status = 'failed', updated_at = ${NOW} WHERE id = ?1 AND status IN ('created', 'pending')`).bind(id).run();
    return "failed";
  }
  if (bankStatus === "refunded" || bankStatus === "refunded_partially") {
    // A refund ends the extra.
    const end = payment.product === "boost"
      ? db.prepare(`UPDATE listings SET boosted_until = NULL WHERE id = ?1 AND EXISTS (SELECT 1 FROM payments WHERE id = ?2 AND status = 'paid')`).bind(payment.listing_id, id)
      : db.prepare(`UPDATE listings SET is_active = 0, awaiting_payment = 1, paid_until = NULL WHERE id = ?1 AND status = 'active' AND EXISTS (SELECT 1 FROM payments WHERE id = ?2 AND status = 'paid')`).bind(payment.listing_id, id);
    await db.batch([end, db.prepare(`UPDATE payments SET status = 'refunded', updated_at = ${NOW} WHERE id = ?1`).bind(id)]);
    return "refunded";
  }
  return "unchanged"; // created / processing / others: wait
}

// ── start a checkout ─────────────────────────────────────────────────────────
payments.post("/start", async (c) => {
  if (!paymentsEnabled(c.env)) return c.json({ error: PAYMENTS_OFF }, 503);
  const db = c.env.DB;
  const userId = c.get("userId");
  const limit = await hitLimit(c, `pay-start:${userId}`, 60 * 60 * 1000, STARTS_PER_HOUR);
  if (limit.limited) return c.json({ error: "Too many attempts. Please try again later." }, 429);

  let body = {};
  try { body = (await c.req.json()) || {}; } catch { /* handled below */ }
  const product = PRODUCTS[body.product] ? body.product : null;
  const listingId = parseId(body.listing_id);
  if (!product || !listingId) return c.json({ error: "Invalid payment request" }, 400);

  const listing = await first(db,
    `SELECT id, title, status, is_active, is_flagged, awaiting_payment FROM listings
     WHERE id = ?1 AND seller_id = ?2 AND status = 'active'`, listingId, userId);
  if (!listing || listing.is_flagged) return c.json({ error: "Listing not found" }, 404);
  if (product === "boost" && !listing.is_active) return c.json({ error: "Only a live listing can be boosted." }, 400);
  if (product === "extra_listing" && !listing.awaiting_payment) return c.json({ error: "This listing doesn't need paying for." }, 400);

  const { amount, description } = PRODUCTS[product];
  const row = await first(db,
    "INSERT INTO payments (user_id, listing_id, product, amount) VALUES (?1, ?2, ?3, ?4) RETURNING id",
    userId, listingId, product, amount);
  const back = `${siteUrl(c.env)}/payment/${row.id}`;
  try {
    const order = await createOrder(c.env, {
      externalId: `cosmeo-${row.id}`,
      productId: product,
      description,
      amount,
      callbackUrl: `${siteUrl(c.env)}/api/payments/callback`,
      successUrl: back,
      failUrl: back,
      lang: body.lang === "en" ? "en" : "ka",
    });
    await db.prepare(`UPDATE payments SET bank_order_id = ?2, status = 'pending', updated_at = ${NOW} WHERE id = ?1`)
      .bind(row.id, order.orderId).run();
    return c.json({ payment_id: row.id, redirect_url: order.redirectUrl }, 201);
  } catch (err) {
    console.error("[payments] start failed:", err instanceof BankError ? err.message : String(err?.message || err));
    await db.prepare(`UPDATE payments SET status = 'failed', updated_at = ${NOW} WHERE id = ?1`).bind(row.id).run();
    return c.json({ error: BANK_DOWN }, 502);
  }
});

// ── the bank's signed message ────────────────────────────────────────────────
payments.post("/callback", async (c) => {
  const raw = await c.req.text();
  // Signature first, before reading anything from the body.
  if (!(await verifyCallback(c.env, raw, c.req.header("Callback-Signature")))) {
    console.warn("[payments] callback with a missing or wrong signature refused");
    return c.json({ error: "Invalid signature" }, 401);
  }
  let msg;
  try { msg = JSON.parse(raw); } catch { return c.json({ error: "Invalid body" }, 400); }
  const order = msg?.body || {};
  const orderId = order.order_id ? String(order.order_id) : null;
  const payment = orderId ? await first(c.env.DB, "SELECT * FROM payments WHERE bank_order_id = ?1", orderId) : null;
  if (!payment) {
    // Not ours (or already gone): acknowledge so the bank stops retrying.
    console.warn("[payments] callback for an unknown order");
    return c.json({ ok: true });
  }
  const result = await applyStatus(c.env.DB, payment, order.order_status?.key, order.purchase_units?.transfer_amount, c.env);
  console.log(`[payments] payment ${payment.id} (${payment.product}): ${result}`);
  return c.json({ ok: true });
});

// ── the member's own payment ─────────────────────────────────────────────────
payments.get("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Not found" }, 404);
  const db = c.env.DB;
  let p = await first(db, "SELECT * FROM payments WHERE id = ?1 AND user_id = ?2", id, c.get("userId"));
  if (!p) return c.json({ error: "Not found" }, 404);
  // The bank's message is late: ask the bank directly.
  const waited = Date.now() - Date.parse(p.updated_at || p.created_at);
  if (p.status === "pending" && p.bank_order_id && waited > 20_000 && paymentsEnabled(c.env)) {
    try {
      const o = await getOrder(c.env, p.bank_order_id);
      await applyStatus(db, p, o.order_status?.key, o.purchase_units?.transfer_amount, c.env);
      p = await first(db, "SELECT * FROM payments WHERE id = ?1", id);
    } catch (err) {
      console.error("[payments] status check failed:", String(err?.message || err));
    }
  }
  return c.json({ id: p.id, product: p.product, listing_id: p.listing_id, amount: p.amount, status: p.status });
});

export default payments;
