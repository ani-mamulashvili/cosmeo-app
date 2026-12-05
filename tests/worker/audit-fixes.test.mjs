// Fixes from the 26 Nov 2026 audit (batch 1): sign-up validation and email
// limits, waitlisted accounts, sales count, reports hiding listings, admin
// moderation (hide / reasons / evidence), catalog filters on the server,
// live chat, review eligibility, favourites, picture checks, security
// headers. The REAL Worker app against a REAL local D1 (all migrations) and
// local R2 via getPlatformProxy; nothing is sent to Cloudflare or Resend.
// Usage: node tests/worker/audit-fixes.test.mjs
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import crypto from "node:crypto";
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
const { BASE_HEADERS, STATIC_HEADER_NAMES, API_CSP, pageCsp } = await imp("worker/lib/securityHeaders.js");
const { AUTO_HIDE_REPORTS } = await imp("worker/routes/reports.js");
const { WAITLIST_EMAILS_PER_DAY } = await imp("worker/routes/waitlist.js");

const app = createApp();
const SECRET = "test-only-jwt-secret-0123456789abcdef-xyz";
const baseEnv = () => ({ DB, MEDIA, JWT_SECRET: SECRET, CLIENT_URL: "https://www.cosmeo.shop", PUBLIC_LAUNCH: "false" });
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p), passThroughOnException() {} };
let ipN = 1;
async function call(method, p, body, token, opts = {}) {
  const headers = { "CF-Connecting-IP": opts.ip || `10.9.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}` };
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
const rows = async (sql, ...b) => (await DB.prepare(sql).bind(...b).all()).results;
const exec = (sql, ...b) => DB.prepare(sql).bind(...b).run();
async function resetDb() {
  for (const t of ["follows", "blocks", "admin_action_log", "admin_auth_log", "message_emails", "message_attachments", "messages", "reports", "reviews", "favorites", "listing_images", "conversations", "listings", "notifications", "auth_tokens", "account_signals", "account_deletion_log", "waitlist", "invite_codes", "app_settings", "rate_limits", "users"]) await exec(`DELETE FROM ${t}`);
  let cursor;
  do { const l = await MEDIA.list({ cursor }); await Promise.all(l.objects.map((o) => MEDIA.delete(o.key))); cursor = l.truncated ? l.cursor : undefined; } while (cursor);
}
async function newUser(f) {
  const cols = Object.keys(f);
  return one(`INSERT INTO users (${cols.join(",")}) VALUES (${cols.map((_, i) => "?" + (i + 1)).join(",")}) RETURNING *`, ...Object.values(f));
}
async function userWithToken(username, fields = {}) {
  const pw = "password-" + username;
  const u = await newUser({ username, email: `${username}@example.com`, password_hash: await hashPassword(pw), email_verified: 1, access_status: "VIP", ...fields });
  const t = (await call("POST", "/api/auth/login", { email: `${username}@example.com`, password: pw })).body.token;
  return { ...u, token: t };
}
// A full admin with an ADMIN-scoped session (the admin gate).
async function adminWithToken(username = "boss") {
  const pw = "admin-password-" + username;
  const u = await newUser({ username, email: `${username}@example.com`, password_hash: await hashPassword(pw), email_verified: 1, access_status: "ADMIN", is_admin: 1 });
  const r = await call("POST", "/api/auth/admin/login", { email: `${username}@example.com`, password: pw });
  assert.equal(r.status, 200, r.text);
  return { ...u, token: r.body.token };
}
const listingOf = (seller, fields = {}) => {
  const f = { seller_id: seller.id, title: "Raiden Shogun cosplay", description: "desc", is_for_sale: 1, price: 50, ...fields };
  const cols = Object.keys(f);
  return one(`INSERT INTO listings (${cols.join(",")}) VALUES (${cols.map((_, i) => "?" + (i + 1)).join(",")}) RETURNING *`, ...Object.values(f));
};
async function chat(buyer, seller, listing, { reply = true } = {}) {
  const r = await call("POST", "/api/messages/conversations", { listing_id: listing.id, body: "Is this available?" }, buyer.token);
  assert.equal(r.status, 201, r.text);
  if (reply) assert.equal((await call("POST", `/api/messages/conversations/${r.body.conversation_id}`, { body: "Yes!" }, seller.token)).status, 201);
  return r.body.conversation_id;
}
const img = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 80, b: 160 } } }).webp().toBuffer();
const fileOf = (buf) => new Blob([buf], { type: "image/webp" });

const results = [];
async function test(id, name, fn) {
  try { await fn(); results.push(true); console.log(`PASS ${id} ${name}`); }
  catch (e) { results.push(false); console.log(`FAIL ${id} ${name}\n     ${String(e.message || e).split("\n").slice(0, 6).join("\n     ")}`); }
}

// ═══ Sign-up and account ═════════════════════════════════════════════════════
await test("F1", "sign-up refuses a non-email and an over-long email (400, not a server error); bio over 200 characters refused at sign-up and in Settings", async () => {
  await resetDb();
  const base = { username: "newbie", password: "secret123" };
  for (const email of ["not-an-email", "a@b", "x".repeat(250) + "@example.com"]) {
    const r = await call("POST", "/api/auth/register", { ...base, email });
    assert.equal(r.status, 400, `${email.slice(0, 20)}: ${r.text}`); assert.equal(r.body.error, "Please enter a valid email address.");
  }
  const long = await call("POST", "/api/auth/register", { ...base, email: "newbie@example.com", bio: "b".repeat(201) });
  assert.equal(long.status, 400); assert.match(long.body.error, /^Bio must be 200 characters or fewer$/);
  assert.equal((await one("SELECT count(*) AS n FROM users")).n, 0, "nothing created");
  const ok = await call("POST", "/api/auth/register", { ...base, email: "newbie@example.com", bio: "b".repeat(200) });
  assert.equal(ok.status, 201, ok.text);
  const patch = await call("PATCH", "/api/auth/me", { bio: "c".repeat(201) }, ok.body.token);
  assert.equal(patch.status, 400);
  const fine = await call("PATCH", "/api/auth/me", { bio: "Cosplayer from Tbilisi" }, ok.body.token);
  assert.equal(fine.status, 200, fine.text); assert.equal(fine.body.bio, "Cosplayer from Tbilisi");
  assert.equal(fine.body.sales_count, 0); assert.equal(fine.body.password_hash, undefined); assert.equal(fine.body.session_version, undefined);
});

await test("F2", "resend-verification: 3 per account per hour, then 429 with Retry-After (protects the shared daily email allowance)", async () => {
  await resetDb();
  const u = await userWithToken("unverified", { email_verified: 0 });
  for (let i = 0; i < 3; i++) assert.equal((await call("POST", "/api/auth/resend-verification", undefined, u.token)).status, 200);
  const r = await call("POST", "/api/auth/resend-verification", undefined, u.token);
  assert.equal(r.status, 429); assert.ok(Number(r.headers.get("Retry-After")) > 0);
  assert.equal(r.body.error, "Too many emails requested. Please wait a while and try again.");
});

await test("F3", "invite-code check: 20 per hour per network, then 429 (no guessing codes)", async () => {
  await resetDb();
  for (let i = 0; i < 20; i++) assert.equal((await call("GET", `/api/auth/invite/GUESS${i}`, undefined, null, { ip: "10.250.0.1" })).status, 200);
  assert.equal((await call("GET", "/api/auth/invite/GUESS99", undefined, null, { ip: "10.250.0.1" })).status, 429);
  assert.equal((await call("GET", "/api/auth/invite/OTHER", undefined, null, { ip: "10.250.0.2" })).status, 200, "other networks unaffected");
});

await test("F4", "waitlisted accounts can't upload a profile picture or cover or search members (403 waitlist_pending); VIP can search", async () => {
  await resetDb();
  const w = await userWithToken("waiter", { access_status: "WAITLIST" });
  const v = await userWithToken("vipuser");
  const f = new FormData(); f.append("avatar", fileOf(await img(200, 200)), "a");
  const av = await call("POST", "/api/auth/avatar", f, w.token);
  assert.equal(av.status, 403); assert.equal(av.body.error, "waitlist_pending");
  const g = new FormData(); g.append("cover", fileOf(await img(600, 300)), "c");
  assert.equal((await call("POST", "/api/auth/cover", g, w.token)).status, 403);
  assert.equal((await call("GET", "/api/auth/search-user?q=vi", undefined, w.token)).status, 403);
  const s = await call("GET", "/api/auth/search-user?q=wa", undefined, v.token);
  assert.equal(s.status, 200); assert.deepEqual(s.body.map((x) => x.username), ["waiter"]);
  assert.equal((await MEDIA.list()).objects.length, 0, "nothing stored");
  // Waitlisted members can still see their own profile and change their bio.
  assert.equal((await call("GET", "/api/auth/me", undefined, w.token)).status, 200);
});

// N1: username search is a "starts with" search; long input (over D1's 50-byte
// LIKE limit) used to fail with 500.
await test("F4b", "member search: starts-with, case-insensitive, _ and % literal, long input → empty list (not an error)", async () => {
  await resetDb();
  const v = await userWithToken("vipuser");
  await userWithToken("cosplayer_ani"); await userWithToken("anime.fan");
  const q = async (text) => {
    const r = await call("GET", "/api/auth/search-user?q=" + encodeURIComponent(text), undefined, v.token);
    assert.equal(r.status, 200, `"${text.slice(0, 20)}": status`);
    return r.body.map((x) => x.username).sort();
  };
  assert.deepEqual(await q("an"), ["anime.fan"], "starts with");
  assert.deepEqual(await q("COSPLAYER_"), ["cosplayer_ani"], "upper case, _ as a letter");
  assert.deepEqual(await q("ani"), ["anime.fan"], "only names that START with it");
  assert.deepEqual(await q("c_s"), [], "_ is not a wildcard");
  assert.deepEqual(await q("%"), [], "% is not a wildcard");
  assert.deepEqual(await q("vipuser"), [], "never yourself");
  assert.deepEqual(await q("x".repeat(60)), [], "long input");
  assert.deepEqual(await q("ქ".repeat(20)), [], "long Georgian input");
});

await test("F5", "waitlist: over the daily cap of confirmation emails the sign-up still succeeds, but no email is sent", async () => {
  await resetDb();
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { if (String(url).includes("api.resend.com")) { sent.push(url); return new Response(JSON.stringify({ id: "x" }), { status: 200 }); } return realFetch(url, init); };
  try {
    const env = { ...baseEnv(), RESEND_API_KEY: "test-only-key" };
    assert.equal((await call("POST", "/api/waitlist", { email: "first@example.com" }, null, { env })).status, 200);
    assert.equal(sent.length, 1);
    await exec("UPDATE rate_limits SET count = ?1 WHERE key = 'waitlist-emails:day'", WAITLIST_EMAILS_PER_DAY);
    const r = await call("POST", "/api/waitlist", { email: "second@example.com" }, null, { env });
    assert.equal(r.status, 200); assert.equal(r.body.success, true);
    assert.equal(sent.length, 1, "no second email");
    assert.equal((await one("SELECT count(*) AS n FROM waitlist")).n, 2);
  } finally {
    globalThis.fetch = realFetch;
  }
});

// ═══ Sales count ═════════════════════════════════════════════════════════════
await test("F6", "sales count: counted from listings marked sold (item page, member page, chat inbox, /me, admin users); back on sale → not counted", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer");
  const admin = await adminWithToken();
  const l = await listingOf(seller); const l2 = await listingOf(seller, { title: "Wig for Raiden cosplay" });
  await chat(buyer, seller, l2);
  assert.equal((await call("PATCH", `/api/listings/${l.id}/sold`, undefined, seller.token)).status, 200);
  assert.equal((await call("GET", `/api/listings/${l2.id}`, undefined, buyer.token)).body.seller_sales, 1);
  assert.equal((await call("GET", "/api/users/seller", undefined, buyer.token)).body.sales_count, 1);
  assert.equal((await call("GET", "/api/auth/me", undefined, seller.token)).body.sales_count, 1);
  assert.equal((await call("GET", "/api/messages/conversations", undefined, buyer.token)).body[0].other_sales, 1);
  const au = await call("GET", "/api/admin/users?search=seller", undefined, admin.token);
  assert.equal(au.body.find((u) => u.username === "seller").sales_count, 1);
  // A sold listing deleted later still counts as a sale.
  assert.equal((await call("DELETE", `/api/listings/${l.id}`, undefined, seller.token)).status, 200);
  assert.equal((await call("GET", "/api/auth/me", undefined, seller.token)).body.sales_count, 1);
  // Back on sale → no longer a sale.
  assert.equal((await call("PATCH", `/api/listings/${l2.id}/sold`, undefined, seller.token)).status, 200);
  assert.equal((await call("GET", "/api/auth/me", undefined, seller.token)).body.sales_count, 2);
  assert.equal((await call("PATCH", `/api/listings/${l2.id}/available`, undefined, seller.token)).status, 200);
  assert.equal((await call("GET", "/api/auth/me", undefined, seller.token)).body.sales_count, 1);
});

// ═══ Reports hide listings; admin moderation ═════════════════════════════════
await test("F7", `${AUTO_HIDE_REPORTS} reports from different members hide a listing (catalog, item page, favourites) until an admin shows it again; approving closes the open reports`, async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const admin = await adminWithToken();
  const reporters = await Promise.all(["r1", "r2", "r3"].map((n) => userWithToken(n)));
  const l = await listingOf(seller);
  assert.equal((await call("POST", "/api/favorites", { listing_id: l.id }, reporters[0].token)).status, 201);
  for (const [i, r] of reporters.entries()) {
    const rep = await call("POST", "/api/reports", { listing_id: l.id, reason: "report_reason_scam" }, r.token);
    assert.equal(rep.status, 201, rep.text);
    const flagged = (await one("SELECT is_flagged FROM listings WHERE id = ?1", l.id)).is_flagged;
    assert.equal(flagged, i + 1 >= AUTO_HIDE_REPORTS ? 1 : 0, `after ${i + 1} reports`);
  }
  assert.equal((await call("GET", "/api/listings", undefined, reporters[0].token)).body.length, 0, "not in the catalog");
  assert.equal((await call("GET", `/api/listings/${l.id}`, undefined, reporters[0].token)).status, 404, "hidden from members");
  assert.equal((await call("GET", "/api/favorites", undefined, reporters[0].token)).body.length, 0, "not in favourites");
  assert.equal((await call("GET", `/api/listings/${l.id}`, undefined, seller.token)).status, 200, "the seller still sees it");
  assert.equal((await call("GET", `/api/listings/${l.id}`, undefined, admin.token)).status, 200, "admins can open it");
  const reported = await call("GET", "/api/admin/listings?filter=reported", undefined, admin.token);
  assert.deepEqual(reported.body.map((x) => x.id), [l.id]);
  const ap = await call("POST", `/api/admin/listings/${l.id}/approve`, undefined, admin.token);
  assert.equal(ap.status, 200, ap.text); assert.equal(ap.body.listing.is_flagged, false);
  assert.equal((await one("SELECT count(*) AS n FROM reports WHERE listing_id = ?1 AND status = 'ignored'", l.id)).n, 3);
  assert.equal((await call("GET", "/api/listings", undefined, reporters[0].token)).body.length, 1, "back in the catalog");
  // A new report after approval does not hide it again on its own.
  const r4 = await userWithToken("r4");
  assert.equal((await call("POST", "/api/reports", { listing_id: l.id, reason: "report_reason_other" }, r4.token)).status, 201);
  assert.equal((await one("SELECT is_flagged FROM listings WHERE id = ?1", l.id)).is_flagged, 0);
  // Approving keeps a listing's own state (e.g. waiting for payment stays hidden).
  const paid = await listingOf(seller, { title: "Extra listing waiting", awaiting_payment: 1, is_active: 0, is_flagged: 1 });
  await call("POST", `/api/admin/listings/${paid.id}/approve`, undefined, admin.token);
  const after = await one("SELECT is_active, awaiting_payment, is_flagged FROM listings WHERE id = ?1", paid.id);
  assert.deepEqual({ ...after }, { is_active: 0, awaiting_payment: 1, is_flagged: 0 });
});

await test("F8", "admin hide / delete with a reason: the seller is told that reason in both languages; logged; members can't use these routes", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const admin = await adminWithToken(); const member = await userWithToken("member");
  const l = await listingOf(seller); const l2 = await listingOf(seller, { title: "Second listing here" });
  assert.equal((await call("POST", `/api/admin/listings/${l.id}/hide`, { reason: "photos" }, member.token)).status, 403);
  const h = await call("POST", `/api/admin/listings/${l.id}/hide`, { reason: "photos" }, admin.token);
  assert.equal(h.status, 200, h.text); assert.equal(h.body.listing.is_flagged, true);
  const n = await one("SELECT * FROM notifications WHERE user_id = ?1 AND type = 'listing_hidden'", seller.id);
  assert.match(n.message_en, /not real photos of the item/); assert.match(n.message_ka, /რეალური ფოტოები არ არის/); assert.equal(n.link, `/item/${l.id}`);
  assert.equal((await call("POST", `/api/admin/listings/${l.id}/hide`, { reason: "photos" }, admin.token)).status, 200, "hiding twice is harmless");
  assert.equal((await one("SELECT count(*) AS n FROM notifications WHERE type = 'listing_hidden'")).n, 1, "told once");
  const one1 = await call("GET", `/api/admin/listings/${l.id}`, undefined, admin.token);
  assert.equal(one1.status, 200); assert.equal(one1.body.is_flagged, true);
  const d = await call("DELETE", `/api/admin/listings/${l2.id}`, { reason: "scam" }, admin.token);
  assert.equal(d.status, 200, d.text);
  const dn = await one("SELECT * FROM notifications WHERE user_id = ?1 AND type = 'listing_removed'", seller.id);
  assert.match(dn.message_en, /scam/); assert.doesNotMatch(dn.message_en, /Real Photos Only/);
  const log = (await rows("SELECT action, detail FROM admin_action_log ORDER BY id")).map((r) => `${r.action}:${r.detail}`);
  assert.deepEqual(log, ["listing_hide:photos", `listing_delete:scam: ${l2.title}`]);
  // No reason given → a general one.
  const l3 = await listingOf(seller, { title: "Third listing here" });
  assert.equal((await call("DELETE", `/api/admin/listings/${l3.id}`, undefined, admin.token)).status, 200);
  assert.match((await one("SELECT message_en FROM notifications WHERE type = 'listing_removed' ORDER BY id DESC LIMIT 1")).message_en, /breaks the marketplace rules/);
});

await test("F9", "admin reads the conversation a report points at (logged); members can't; reports without a chat → 404", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer"); const admin = await adminWithToken();
  const l = await listingOf(seller);
  const conv = await chat(buyer, seller, l);
  const rep = await call("POST", "/api/reports", { reported_user_id: seller.id, conversation_id: conv, reason: "report_reason_harassment" }, buyer.token);
  assert.equal(rep.status, 201, rep.text);
  assert.equal((await call("GET", `/api/admin/reports/${rep.body.id}/conversation`, undefined, buyer.token)).status, 403);
  assert.equal((await call("GET", `/api/chat/${conv}`, undefined, admin.token)).status, 404, "(sanity) no such member route");
  const r = await call("GET", `/api/admin/reports/${rep.body.id}/conversation`, undefined, admin.token);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.conversation.buyer_username, "buyer"); assert.equal(r.body.conversation.seller_username, "seller");
  assert.deepEqual(r.body.messages.map((m) => m.body), ["Is this available?", "Yes!"]);
  const log = await one("SELECT action, target_type, target_id, detail FROM admin_action_log WHERE action = 'report_conversation_view'");
  assert.deepEqual({ ...log }, { action: "report_conversation_view", target_type: "report", target_id: rep.body.id, detail: `conversation ${conv}` });
  const noChat = await call("POST", "/api/reports", { listing_id: l.id, reason: "report_reason_other" }, buyer.token);
  assert.equal((await call("GET", `/api/admin/reports/${noChat.body.id}/conversation`, undefined, admin.token)).status, 404);
});

// ═══ Catalog, chat, reviews, favourites ══════════════════════════════════════
await test("F10", "catalog: city and highest-price filters run on the server over ALL listings; pages with limit/offset", async () => {
  await resetDb();
  const tb = await userWithToken("tbiliseli", { location: "Tbilisi" }); const bt = await userWithToken("batumeli", { location: "Batumi" });
  const viewer = await userWithToken("viewer");
  for (let i = 0; i < 30; i++) await listingOf(tb, { title: `Tbilisi listing ${i}`, price: 10 + i });
  await listingOf(bt, { title: "Batumi wig listing", price: 15 });
  await listingOf(tb, { title: "Listing set in Kutaisi", price: 15, location: "Kutaisi" });
  await listingOf(bt, { title: "Rental only cheap", is_for_sale: 0, price: null, is_for_rent: 1, rent_price: 5 });
  const get = (qs) => call("GET", `/api/listings?${qs}`, undefined, viewer.token).then((r) => r.body);
  assert.equal((await get("city=batumi&limit=100")).length, 2, "seller city, case-insensitive");
  assert.deepEqual((await get("city=Kutaisi")).map((l) => l.title), ["Listing set in Kutaisi"], "the listing's own city wins");
  const cheap = await get("max_price=12&limit=100");
  assert.deepEqual(cheap.map((l) => l.title).sort(), ["Rental only cheap", "Tbilisi listing 0", "Tbilisi listing 1", "Tbilisi listing 2"].sort());
  const p1 = await get("limit=24&offset=0"); const p2 = await get("limit=24&offset=24");
  assert.equal(p1.length, 24); assert.equal(p2.length, 9);
  assert.equal(new Set([...p1, ...p2].map((l) => l.id)).size, 33, "no overlaps between pages");
});

await test("F11", "chat: /unread-count; ?after=<id> returns only newer messages and marks them read; bad ids refused", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer");
  const l = await listingOf(seller);
  const conv = await chat(buyer, seller, l, { reply: false });
  assert.equal((await call("GET", "/api/messages/unread-count", undefined, seller.token)).body.unread, 1);
  const all = await call("GET", `/api/messages/conversations/${conv}`, undefined, seller.token);
  const lastId = all.body.at(-1).id;
  assert.equal((await call("GET", "/api/messages/unread-count", undefined, seller.token)).body.unread, 0);
  assert.equal((await call("GET", `/api/messages/conversations/${conv}?after=${lastId}`, undefined, seller.token)).body.length, 0);
  await call("POST", `/api/messages/conversations/${conv}`, { body: "Still there?" }, buyer.token);
  assert.equal((await call("GET", "/api/messages/unread-count", undefined, seller.token)).body.unread, 1);
  const fresh = await call("GET", `/api/messages/conversations/${conv}?after=${lastId}`, undefined, seller.token);
  assert.deepEqual(fresh.body.map((m) => m.body), ["Still there?"]);
  assert.equal((await call("GET", "/api/messages/unread-count", undefined, seller.token)).body.unread, 0, "read now");
  assert.equal((await call("GET", `/api/messages/conversations/${conv}?after=abc`, undefined, seller.token)).status, 400);
  const stranger = await userWithToken("stranger");
  assert.equal((await call("GET", `/api/messages/conversations/${conv}?after=1`, undefined, stranger.token)).status, 404);
});

await test("F12", "item page says who may rate the seller (can_review_seller): only a buyer who talked with them; views not counted for the seller", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer"); const stranger = await userWithToken("stranger");
  const l = await listingOf(seller);
  assert.equal((await call("GET", `/api/listings/${l.id}`, undefined, stranger.token)).body.can_review_seller, false);
  await chat(buyer, seller, l, { reply: false });
  assert.equal((await call("GET", `/api/listings/${l.id}`, undefined, buyer.token)).body.can_review_seller, false, "seller hasn't replied");
  await chat(buyer, seller, l);
  assert.equal((await call("GET", `/api/listings/${l.id}`, undefined, buyer.token)).body.can_review_seller, true);
  assert.equal((await call("GET", `/api/listings/${l.id}`, undefined, seller.token)).body.can_review_seller, false);
  const views = (await one("SELECT views FROM listings WHERE id = ?1", l.id)).views;
  await call("GET", `/api/listings/${l.id}`, undefined, seller.token);
  assert.equal((await one("SELECT views FROM listings WHERE id = ?1", l.id)).views, views, "the seller's own visit is not a view");
});

await test("F13", "favourites keep sold items (shown as sold) and leave out hidden ones", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const fan = await userWithToken("fan");
  const a = await listingOf(seller, { title: "Will be sold soon" }); const b = await listingOf(seller, { title: "Will be hidden soon" });
  for (const l of [a, b]) assert.equal((await call("POST", "/api/favorites", { listing_id: l.id }, fan.token)).status, 201);
  await call("PATCH", `/api/listings/${a.id}/sold`, undefined, seller.token);
  await exec("UPDATE listings SET is_flagged = 1 WHERE id = ?1", b.id);
  const fav = await call("GET", "/api/favorites", undefined, fan.token);
  assert.deepEqual(fav.body.map((l) => [l.title, l.status]), [["Will be sold soon", "sold"]]);
});

// ═══ Picture checks ══════════════════════════════════════════════════════════
await test("F14", "chat photos go through the picture check too (both versions); refused → 400, nothing stored", async () => {
  await resetDb();
  const u = await userWithToken("sender");
  const checked = [];
  const AI = { run: async (_m, input) => { checked.push(input.image.length); return { response: checked.length === 1 ? "SAFE" : "UNSAFE" }; } };
  const f = new FormData(); f.append("image", fileOf(await img(800, 600)), "p"); f.append("thumb", fileOf(await img(300, 225)), "t");
  const r = await call("POST", "/api/upload/chat-image", f, u.token, { env: { ...baseEnv(), AI } });
  assert.equal(r.status, 400); assert.match(r.body.error, /can't be used on Cosmeo/);
  assert.equal(new Set(checked).size, 2, "full size and small version both checked");
  assert.equal((await MEDIA.list()).objects.length, 0);
});

// ═══ Security headers ════════════════════════════════════════════════════════
await test("F15", "security headers on API answers and item pages; public/_headers has the same values; the theme script in index.html is allowed by its hash", async () => {
  await resetDb();
  const r = await call("GET", "/api/health");
  for (const [k, v] of Object.entries(BASE_HEADERS)) assert.equal(r.headers.get(k), v, k);
  assert.equal(r.headers.get("Content-Security-Policy"), API_CSP);
  const html = "<!doctype html><html><head><!-- share:start --><title>x</title><!-- share:end --></head><body></body></html>";
  const ASSETS = { fetch: async () => new Response(html, { headers: { "Content-Type": "text/html" } }) };
  const page = await call("GET", "/item/1", undefined, null, { env: { ...baseEnv(), ASSETS } });
  assert.equal(page.status, 404, "no such item: the app page with status 404");
  const csp = page.headers.get("Content-Security-Policy") || "";
  assert.match(csp, /^default-src 'self'/, "pages get an enforced policy");
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /static\.cloudflareinsights\.com/, "Cloudflare visitor statistics may run");
  assert.equal(page.headers.get("X-Frame-Options"), "DENY");
  // Static files (/assets, /fonts): public/_headers must say the same.
  const headersFile = fs.readFileSync(path.join(REPO, "public/_headers"), "utf8");
  for (const k of STATIC_HEADER_NAMES) assert.ok(headersFile.includes(`${k}: ${BASE_HEADERS[k]}`), `_headers ${k}`);
  // The inline theme script in index.html is allowed by its hash (worked out
  // from the page itself, with line endings as the browser sees them).
  const index = fs.readFileSync(path.join(REPO, "index.html"), "utf8");
  const script = index.match(/<script>([\s\S]*?)<\/script>/)[1].replace(/\r\n?/g, "\n");
  const hash = "sha256-" + crypto.createHash("sha256").update(script, "utf8").digest("base64");
  assert.ok((await pageCsp(index)).includes(`'${hash}'`), "theme script hash in the page policy");
  // robots.txt exists (it used to fall through to the app page).
  assert.match(fs.readFileSync(path.join(REPO, "public/robots.txt"), "utf8"), /User-agent: \*/);
});

const passed = results.filter(Boolean).length;
console.log(`\nAudit-fix tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
await proxy.dispose();
process.exit(passed === results.length ? 0 : 1);
