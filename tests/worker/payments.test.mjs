// Payments (Bank of Georgia, faked): the REAL Worker app
// against a REAL local D1 (all migrations) and local R2 via getPlatformProxy.
// Test images are generated with sharp (already a dev dependency of the old
// server). Usage: node tests/worker/marketplace.test.mjs  (or npm run test:worker)
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";

const REPO = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), "cosmeo-test-"));
process.on("exit", () => { try { fs.rmSync(STATE, { recursive: true, force: true }); } catch { /* best effort */ } });
const wenv = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" };
const mig = spawnSync(process.execPath, [path.join(REPO, "node_modules/wrangler/bin/wrangler.js"), "d1", "migrations", "apply", "DB", "--local", "--persist-to", STATE], { cwd: REPO, env: wenv, encoding: "utf8" });
if (mig.status !== 0) { console.log(mig.stdout + mig.stderr); process.exit(1); }

const req = createRequire(path.join(REPO, "package.json"));
const imp = (p) => import(pathToFileURL(path.join(REPO, p)).href);
const { getPlatformProxy } = await import(pathToFileURL(req.resolve("wrangler")).href);
const sharp = (await import(pathToFileURL(req.resolve("sharp")).href)).default;
const proxy = await getPlatformProxy({ configPath: path.join(REPO, "wrangler.jsonc"), remoteBindings: false, persist: { path: path.join(STATE, "v3") } });
const { DB, MEDIA } = proxy.env;
const { createApp } = await imp("worker/app.js");
const { hashPassword } = await imp("worker/lib/passwords.js");

const app = createApp();
const SECRET = "test-only-jwt-secret-0123456789abcdef-xyz";
let envExtra = {};
const baseEnv = () => ({ DB, MEDIA, JWT_SECRET: SECRET, CLIENT_URL: "https://www.cosmeo.shop", PUBLIC_LAUNCH: "false", ...envExtra });
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p), passThroughOnException() {} };
let ipN = 1;
async function call(method, p, body, token, opts = {}) {
  const headers = { "CF-Connecting-IP": opts.ip || `10.4.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}` };
  let reqBody;
  if (body instanceof FormData) reqBody = body;
  else if (body !== undefined) { headers["Content-Type"] = "application/json"; reqBody = JSON.stringify(body); }
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await app.fetch(new Request("http://localhost" + p, { method, headers, body: reqBody }), opts.env || baseEnv(), ctx);
  await Promise.allSettled(pending.splice(0));
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, body: json, text, headers: res.headers };
}
const one = (sql, ...b) => DB.prepare(sql).bind(...b).first();
const exec = (sql, ...b) => DB.prepare(sql).bind(...b).run();
async function resetDb() {
  for (const t of ["payments", "blocks", "admin_action_log", "admin_auth_log", "message_attachments", "messages", "reports", "reviews", "favorites", "listing_images", "conversations", "listings", "notifications", "auth_tokens", "account_deletion_log", "waitlist", "invite_codes", "app_settings", "rate_limits", "users"]) await exec(`DELETE FROM ${t}`);
  let cursor;
  do { const l = await MEDIA.list({ cursor }); await Promise.all(l.objects.map((o) => MEDIA.delete(o.key))); cursor = l.truncated ? l.cursor : undefined; } while (cursor);
}
async function newUser(f) {
  const cols = Object.keys(f); const vals = Object.values(f);
  return one(`INSERT INTO users (${cols.join(",")}) VALUES (${cols.map((_, i) => "?" + (i + 1)).join(",")}) RETURNING *`, ...vals);
}
async function userWithToken(username, fields = {}) {
  const pw = "password-" + username;
  const u = await newUser({ username, email: `${username}@example.com`, password_hash: await hashPassword(pw), email_verified: 1, access_status: "VIP", ...fields });
  const t = (await call("POST", "/api/auth/login", { email: `${username}@example.com`, password: pw })).body.token;
  return { ...u, token: t };
}

// ── test images ──────────────────────────────────────────────────────────────
const img = (w, h, fmt = "webp", opts = {}) => {
  const s = sharp({ create: { width: w, height: h, channels: opts.alpha ? 4 : 3, background: { r: 200, g: 80, b: 160, alpha: opts.alpha ? 0.5 : 1 } } });
  return (fmt === "jpeg" ? s.jpeg({ progressive: !!opts.progressive }) : fmt === "png" ? s.png() : s.webp({ lossless: !!opts.lossless })).toBuffer();
};
const fileOf = (buf, type = "image/webp") => new Blob([buf], { type });
async function uploadPhotos(token, n = 1) {
  const f = new FormData();
  for (let i = 0; i < n; i++) { f.append("images", fileOf(await img(640, 480)), "p"); f.append("thumbs", fileOf(await img(300, 225)), "t"); }
  const r = await call("POST", "/api/upload/multiple", f, token);
  assert.equal(r.status, 200, r.text);
  return r.body.urls;
}
const validListing = (images, extra = {}) => ({
  title: "Genshin Raiden cosplay set", description: "Full costume, worn once, very good condition.",
  category: "outfit", is_for_sale: true, is_for_rent: false, price: 120, images, delivery_method: "pickup", ...extra,
});


const results = [];
async function test(id, name, fn) {
  try { await fn(); results.push(true); console.log(`PASS ${id} ${name}`); }
  catch (e) { results.push(false); console.log(`FAIL ${id} ${name}\n     ${String(e.message || e).split("\n").slice(0, 6).join("\n     ")}`); }
}

// ── a pretend bank ───────────────────────────────────────────────────────────
const { webcrypto } = await import("node:crypto");
const pair = await webcrypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const spki = Buffer.from(await webcrypto.subtle.exportKey("spki", pair.publicKey)).toString("base64");
const TEST_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----\n${spki.match(/.{1,64}/g).join("\n")}\n-----END PUBLIC KEY-----`;
const sign = async (text) => Buffer.from(await webcrypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(text))).toString("base64");
const ON = { PAYMENTS_ENABLED: "true", BOG_CLIENT_ID: "test-client", BOG_CLIENT_SECRET: "test-secret", BOG_CALLBACK_PUBLIC_KEY: TEST_PUBLIC_KEY };
const bank = { orders: [], receipts: {}, fail: false, logins: 0 };
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith("https://oauth2.bog.ge/")) {
    bank.logins++;
    assert.equal(init.headers.Authorization, "Basic " + Buffer.from("test-client:test-secret").toString("base64"));
    return new Response(JSON.stringify({ access_token: "tok", token_type: "Bearer", expires_in: 300 }), { status: 200 });
  }
  if (u === "https://api.bog.ge/payments/v1/ecommerce/orders") {
    if (bank.fail) return new Response("{}", { status: 500 });
    assert.equal(init.headers.Authorization, "Bearer tok");
    const order = JSON.parse(init.body); const id = `bog-${bank.orders.length + 1}`;
    bank.orders.push({ id, ...order });
    return new Response(JSON.stringify({ id, _links: { redirect: { href: `https://payment.bog.ge/?order_id=${id}` } } }), { status: 200 });
  }
  if (u.startsWith("https://api.bog.ge/payments/v1/receipt/")) {
    const id = decodeURIComponent(u.split("/").pop());
    return new Response(JSON.stringify(bank.receipts[id] || { order_status: { key: "processing" } }), { status: 200 });
  }
  return realFetch(url, init);
};
// The bank's callback, signed (or not)
async function callback(orderId, key, amount, { badSig = false } = {}) {
  const text = JSON.stringify({ event: "order_payment", zoned_request_time: new Date().toISOString(), body: { order_id: orderId, order_status: { key }, purchase_units: { transfer_amount: String(amount), currency_code: "GEL" } } });
  const sig = badSig ? await sign(text + "x") : await sign(text);
  const res = await app.fetch(new Request("http://localhost/api/payments/callback", { method: "POST", headers: { "Content-Type": "application/json", "Callback-Signature": sig }, body: text }), baseEnv(), ctx);
  await Promise.allSettled(pending.splice(0));
  return res.status;
}
const listingRow = (id) => one("SELECT is_active, awaiting_payment, paid_until, boosted_until FROM listings WHERE id = ?1", id);

await test("Y1", "switched off by default: /api/config says off, start → 503, an 'extra' request over the limit is still refused", async () => {
  await resetDb(); envExtra = {};
  const s = await userWithToken("seller");
  assert.deepEqual((await call("GET", "/api/config")).body.payments, { enabled: false });
  assert.equal((await call("POST", "/api/payments/start", { product: "boost", listing_id: 1 }, s.token)).status, 503);
  envExtra = { PAYMENTS_ENABLED: "true" };
  assert.deepEqual((await call("GET", "/api/config")).body.payments, { enabled: false }, "the switch alone is not enough without the bank keys");
  envExtra = {};
  for (let i = 0; i < 3; i++) await call("POST", "/api/listings", validListing(await uploadPhotos(s.token, 1)), s.token);
  assert.equal((await call("POST", "/api/listings", validListing(await uploadPhotos(s.token, 1), { extra: true }), s.token)).status, 403);
});

await test("Y2", "boost: start sends the right order to the bank; only a correctly signed 'completed' callback for the full amount boosts it, once; catalog shows it first", async () => {
  await resetDb(); envExtra = ON; bank.orders = [];
  const s = await userWithToken("seller"); const other = await userWithToken("other");
  const a = (await call("POST", "/api/listings", validListing(await uploadPhotos(s.token, 1), { title: "First listing here" }), s.token)).body.id;
  const b = (await call("POST", "/api/listings", validListing(await uploadPhotos(s.token, 1), { title: "Second listing here" }), s.token)).body.id;
  assert.equal((await call("GET", "/api/config")).body.payments.enabled, true);
  assert.equal((await call("POST", "/api/payments/start", { product: "boost", listing_id: a }, other.token)).status, 404, "not your listing");
  const r = await call("POST", "/api/payments/start", { product: "boost", listing_id: a }, s.token);
  assert.equal(r.status, 201, r.text); assert.match(r.body.redirect_url, /^https:\/\/payment\.bog\.ge\//);
  const o = bank.orders[0];
  assert.equal(o.callback_url, "https://www.cosmeo.shop/api/payments/callback");
  assert.equal(o.purchase_units.total_amount, 2); assert.equal(o.purchase_units.currency, "GEL");
  assert.equal(o.redirect_urls.success, `https://www.cosmeo.shop/payment/${r.body.payment_id}`);
  assert.equal(o.external_order_id, `cosmeo-${r.body.payment_id}`);
  assert.equal((await call("GET", `/api/payments/${r.body.payment_id}`, undefined, s.token)).body.status, "pending");
  assert.equal((await call("GET", `/api/payments/${r.body.payment_id}`, undefined, other.token)).status, 404, "someone else's payment");
  // forged / wrong callbacks change nothing
  assert.equal(await callback(o.id, "completed", 2, { badSig: true }), 401);
  assert.equal(await callback(o.id, "completed", 1), 200);
  assert.equal((await listingRow(a)).boosted_until, null, "less than the price → not applied");
  // the real one
  assert.equal(await callback(o.id, "completed", 2), 200);
  const until = (await listingRow(a)).boosted_until;
  assert.ok(until && Date.parse(until) > Date.now() + 2.9 * 86400e3, "boosted for 3 days");
  assert.equal(await callback(o.id, "completed", 2), 200, "repeats are fine");
  assert.equal((await listingRow(a)).boosted_until, until, "…and don't add more time");
  assert.equal((await call("GET", `/api/payments/${r.body.payment_id}`, undefined, s.token)).body.status, "paid");
  const cat = (await call("GET", "/api/listings", undefined, other.token)).body;
  assert.equal(cat[0].id, a, "boosted first even though it is older"); assert.equal(cat[0].is_boosted, true); assert.equal(cat[1].is_boosted, false);
  assert.ok(b);
  // a second boost adds 3 more days
  const r2 = await call("POST", "/api/payments/start", { product: "boost", listing_id: a }, s.token);
  await callback(bank.orders[1].id, "completed", 2);
  assert.ok(Date.parse((await listingRow(a)).boosted_until) > Date.parse(until) + 2.9 * 86400e3, "extended");
  assert.ok(r2);
});

await test("Y3", "extra listing: over the free 3, {extra:true} makes it hidden until paid; paying shows it for 30 days; it doesn't block free ones; expiry hides it again", async () => {
  await resetDb(); envExtra = ON; bank.orders = [];
  const s = await userWithToken("seller"); const other = await userWithToken("other");
  for (let i = 0; i < 3; i++) await call("POST", "/api/listings", validListing(await uploadPhotos(s.token, 1)), s.token);
  assert.equal((await call("POST", "/api/listings", validListing(await uploadPhotos(s.token, 1)), s.token)).status, 403, "without 'extra' still refused");
  const x = await call("POST", "/api/listings", validListing(await uploadPhotos(s.token, 1), { extra: true, title: "Extra listing item" }), s.token);
  assert.equal(x.status, 201, x.text); assert.equal(x.body.awaiting_payment, true); assert.equal(x.body.is_active, false);
  const id = x.body.id;
  assert.equal((await call("GET", `/api/listings/${id}`, undefined, other.token)).status, 404, "hidden from others");
  assert.equal((await call("POST", "/api/messages/conversations", { listing_id: id, body: "hi" }, other.token)).status, 404);
  assert.equal((await call("POST", "/api/payments/start", { product: "boost", listing_id: id }, s.token)).status, 400, "can't boost before paying");
  const r = await call("POST", "/api/payments/start", { product: "extra_listing", listing_id: id }, s.token);
  assert.equal(r.status, 201);
  // the callback went missing: the status check asks the bank
  bank.receipts[bank.orders[0].id] = { order_status: { key: "completed" }, purchase_units: { transfer_amount: "2.0" } };
  await exec("UPDATE payments SET updated_at = '2020-01-01T00:00:00.000Z' WHERE id = ?1", r.body.payment_id);
  assert.equal((await call("GET", `/api/payments/${r.body.payment_id}`, undefined, s.token)).body.status, "paid");
  const row = await listingRow(id);
  assert.equal(row.is_active, 1); assert.equal(row.awaiting_payment, 0);
  assert.ok(Date.parse(row.paid_until) > Date.now() + 29 * 86400e3);
  assert.ok((await call("GET", "/api/listings", undefined, other.token)).body.some((l) => l.id === id), "now in the catalog");
  assert.equal((await call("POST", "/api/payments/start", { product: "extra_listing", listing_id: id }, s.token)).status, 400, "already paid");
  // paid listings don't use a free place: selling a free one frees exactly one
  const free = (await call("GET", "/api/listings/me", undefined, s.token)).body.find((l) => l.id !== id);
  await call("PATCH", `/api/listings/${free.id}/sold`, undefined, s.token);
  assert.equal((await call("POST", "/api/listings", validListing(await uploadPhotos(s.token, 1)), s.token)).status, 201);
  // 30 days later
  await exec("UPDATE listings SET paid_until = '2020-01-01T00:00:00.000Z' WHERE id = ?1", id);
  const { expirePaidListings } = await imp("worker/jobs/expirePaidListings.js");
  assert.equal(await expirePaidListings({ DB }), 1);
  const after = await listingRow(id);
  assert.equal(after.is_active, 0); assert.equal(after.awaiting_payment, 1);
  assert.equal((await call("POST", "/api/payments/start", { product: "extra_listing", listing_id: id }, s.token)).status, 201, "can be renewed");
});

await test("Y4", "rejected, refunded, unknown orders and a bank that is down", async () => {
  await resetDb(); envExtra = ON; bank.orders = [];
  const s = await userWithToken("seller");
  const a = (await call("POST", "/api/listings", validListing(await uploadPhotos(s.token, 1)), s.token)).body.id;
  const r = await call("POST", "/api/payments/start", { product: "boost", listing_id: a }, s.token);
  assert.equal(await callback(bank.orders[0].id, "rejected", 0), 200);
  assert.equal((await call("GET", `/api/payments/${r.body.payment_id}`, undefined, s.token)).body.status, "failed");
  assert.equal(await callback(bank.orders[0].id, "completed", 2), 200);
  assert.equal((await listingRow(a)).boosted_until, null, "a failed payment is never applied later");
  const r2 = await call("POST", "/api/payments/start", { product: "boost", listing_id: a }, s.token);
  await callback(bank.orders[1].id, "completed", 2);
  assert.ok((await listingRow(a)).boosted_until);
  await callback(bank.orders[1].id, "refunded", 0);
  assert.equal((await listingRow(a)).boosted_until, null, "refund ends the boost");
  assert.equal((await call("GET", `/api/payments/${r2.body.payment_id}`, undefined, s.token)).body.status, "refunded");
  assert.equal(await callback("not-ours", "completed", 2), 200, "unknown orders are acknowledged and ignored");
  bank.fail = true;
  const down = await call("POST", "/api/payments/start", { product: "boost", listing_id: a }, s.token);
  assert.equal(down.status, 502); assert.match(down.body.error, /isn't answering/);
  bank.fail = false;
  assert.equal((await one("SELECT status FROM payments ORDER BY id DESC LIMIT 1")).status, "failed");
  for (const bad of [{}, { product: "gold", listing_id: a }, { product: "boost", listing_id: "x" }]) {
    assert.equal((await call("POST", "/api/payments/start", bad, s.token)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await call("POST", "/api/payments/start", { product: "boost", listing_id: a })).status, 401, "login needed");
});

await test("Y5", "a boost paid for a listing that was sold or deleted meanwhile is not applied: the member is told and a refund is flagged (as for an extra listing)", async () => {
  await resetDb(); envExtra = ON; bank.orders = [];
  const s = await userWithToken("seller");
  const refundNotes = async () => (await one("SELECT count(*) AS n FROM notifications WHERE user_id = ?1 AND type = 'system'", s.id)).n;
  for (const [i, goAway] of [["sold", (id) => call("PATCH", `/api/listings/${id}/sold`, undefined, s.token)], ["deleted", (id) => call("DELETE", `/api/listings/${id}`, undefined, s.token)]].entries()) {
    const id = (await call("POST", "/api/listings", validListing(await uploadPhotos(s.token, 1), { title: `Boost then ${goAway[0]}` }), s.token)).body.id;
    const r = await call("POST", "/api/payments/start", { product: "boost", listing_id: id }, s.token);
    assert.equal(r.status, 201, r.text);
    assert.equal((await goAway[1](id)).status, 200, `the listing is ${goAway[0]} while the member is on the bank's page`);
    assert.equal(await callback(bank.orders[i].id, "completed", 2), 200);
    assert.equal((await listingRow(id)).boosted_until, null, `a ${goAway[0]} listing is not boosted`);
    assert.equal((await call("GET", `/api/payments/${r.body.payment_id}`, undefined, s.token)).body.status, "paid", "the money did arrive");
    assert.equal(await refundNotes(), i + 1, `the member is told a refund is coming (${goAway[0]})`);
  }
});

envExtra = {};
globalThis.fetch = realFetch;
await proxy.dispose();
const passed = results.filter(Boolean).length;
console.log(`\nPayments tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
