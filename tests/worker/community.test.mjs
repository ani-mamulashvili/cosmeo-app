// Reviews, reports, notifications (Phase 4): the REAL Worker app against
// a REAL local D1 (all migrations) and local R2 via getPlatformProxy.
// Nothing is sent to Cloudflare. Usage: node tests/worker/community.test.mjs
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
const proxy = await getPlatformProxy({ configPath: path.join(REPO, "wrangler.jsonc"), remoteBindings: false, persist: { path: path.join(STATE, "v3") } });
const { DB, MEDIA } = proxy.env;
const { createApp } = await imp("worker/app.js");
const { hashPassword } = await imp("worker/lib/passwords.js");
const { MAX_COMMENT_LENGTH } = await imp("worker/routes/reviews.js");

const app = createApp();
const SECRET = "test-only-jwt-secret-0123456789abcdef-xyz";
const baseEnv = () => ({ DB, MEDIA, JWT_SECRET: SECRET, CLIENT_URL: "https://www.cosmeo.shop", PUBLIC_LAUNCH: "false" });
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p), passThroughOnException() {} };
let ipN = 1;
async function call(method, p, body, token) {
  const headers = { "CF-Connecting-IP": `10.6.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}` };
  let reqBody;
  if (body !== undefined) { headers["Content-Type"] = "application/json"; reqBody = JSON.stringify(body); }
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await app.fetch(new Request("http://localhost" + p, { method, headers, body: reqBody }), baseEnv(), ctx);
  await Promise.allSettled(pending.splice(0));
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, body: json, text, headers: res.headers };
}
const one = (sql, ...b) => DB.prepare(sql).bind(...b).first();
const exec = (sql, ...b) => DB.prepare(sql).bind(...b).run();
const count = async (table) => (await one(`SELECT count(*) AS n FROM ${table}`)).n;
async function resetDb() {
  for (const t of ["admin_action_log", "admin_auth_log", "message_attachments", "messages", "reports", "reviews", "favorites", "listing_images", "conversations", "listings", "notifications", "auth_tokens", "account_deletion_log", "waitlist", "invite_codes", "app_settings", "rate_limits", "users"]) await exec(`DELETE FROM ${t}`);
}
async function userWithToken(username, fields = {}) {
  const pw = "password-" + username;
  const f = { username, email: `${username}@example.com`, password_hash: await hashPassword(pw), email_verified: 1, access_status: "VIP", avatar_url: `/api/media/avatar-${username}.webp`, ...fields };
  const cols = Object.keys(f);
  const u = await one(`INSERT INTO users (${cols.join(",")}) VALUES (${cols.map((_, i) => "?" + (i + 1)).join(",")}) RETURNING *`, ...Object.values(f));
  const t = (await call("POST", "/api/auth/login", { email: `${username}@example.com`, password: pw })).body.token;
  return { ...u, token: t };
}
const listingOf = (seller, title = "Raiden Shogun cosplay") =>
  one("INSERT INTO listings (seller_id, title, description, is_for_sale, price) VALUES (?1, ?2, 'desc', 1, 50) RETURNING *", seller.id, title);
// buyer opens a conversation about the listing; the seller replies unless reply=false
async function deal(buyer, seller, listing, { reply = true } = {}) {
  const r = await call("POST", "/api/messages/conversations", { listing_id: listing.id, body: "Is this available?" }, buyer.token);
  assert.equal(r.status, 201, r.text);
  if (reply) assert.equal((await call("POST", `/api/messages/conversations/${r.body.conversation_id}`, { body: "Yes!" }, seller.token)).status, 201);
  return r.body.conversation_id;
}
const review = (token, body) => call("POST", "/api/reviews", body, token);

const results = [];
async function test(id, name, fn) {
  try { await fn(); results.push(true); console.log(`PASS ${id} ${name}`); }
  catch (e) { results.push(false); console.log(`FAIL ${id} ${name}\n     ${String(e.message || e).split("\n").slice(0, 6).join("\n     ")}`); }
}

// ═══ Reviews ═════════════════════════════════════════════════════════════════
await test("R1", "seller review: buyer who dealt with the seller → 201 with new average; a second review of the same listing replaces the first; listed with reviewer + listing", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer"); const buyer2 = await userWithToken("buyer2");
  const l = await listingOf(seller);
  await deal(buyer, seller, l); await deal(buyer2, seller, l);
  const r = await review(buyer.token, { listing_id: l.id, seller_id: seller.id, rating: 5, comment: "  Great!  ", review_type: "seller" });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.review.rating, 5); assert.equal(r.body.review.comment, "Great!"); assert.equal(r.body.review.buyer_id, null);
  assert.equal(r.body.seller_rating, 5); assert.equal(r.body.seller_review_count, 1);
  const r2 = await review(buyer2.token, { listing_id: l.id, seller_id: seller.id, rating: 2 });
  assert.equal(r2.body.seller_rating, 3.5); assert.equal(r2.body.seller_review_count, 2, "review_type defaults to seller");
  const again = await review(buyer.token, { listing_id: l.id, seller_id: seller.id, rating: 3, comment: null });
  assert.equal(again.status, 201); assert.equal(again.body.seller_review_count, 2, "replaced, not added"); assert.equal(again.body.seller_rating, 2.5);
  const u = await one("SELECT rating, review_count FROM users WHERE id = ?1", seller.id);
  assert.equal(u.rating, 2.5); assert.equal(u.review_count, 2);
  const list = await call("GET", `/api/reviews/${seller.id}`, undefined, buyer.token);
  assert.equal(list.status, 200);
  assert.equal(list.body.length, 2);
  const mine = list.body.find((x) => x.reviewer_id === buyer.id);
  assert.equal(mine.reviewer_username, "buyer"); assert.equal(mine.reviewer_avatar, "/api/media/avatar-buyer.webp");
  assert.equal(mine.listing_title, "Raiden Shogun cosplay"); assert.equal(mine.listing_id, l.id); assert.equal(mine.comment, null);
});

await test("R2", "buyer review: the seller rates the buyer → buyer_rating/buyer_review_count; listed under /reviews/buyer/:id only", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer");
  const l = await listingOf(seller);
  await deal(buyer, seller, l);
  const r = await review(seller.token, { listing_id: l.id, buyer_id: buyer.id, rating: 4, review_type: "buyer" });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.buyer_rating, 4); assert.equal(r.body.buyer_review_count, 1);
  assert.equal(r.body.review.seller_id, seller.id); assert.equal(r.body.review.buyer_id, buyer.id);
  const u = await one("SELECT buyer_rating, buyer_review_count, rating, review_count FROM users WHERE id = ?1", buyer.id);
  assert.equal(u.buyer_rating, 4); assert.equal(u.buyer_review_count, 1); assert.equal(u.rating, null); assert.equal(u.review_count, 0);
  assert.equal((await call("GET", `/api/reviews/buyer/${buyer.id}`, undefined, seller.token)).body.length, 1);
  assert.equal((await call("GET", `/api/reviews/${buyer.id}`, undefined, seller.token)).body.length, 0);
});

await test("R3", "review eligibility: no conversation, seller never replied, wrong seller for the listing, deleted account → 403; yourself 400; unknown listing 404; nothing written", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer"); const stranger = await userWithToken("stranger");
  const l = await listingOf(seller); const l2 = await listingOf(seller, "Wig");
  await deal(buyer, seller, l, { reply: false });
  assert.equal((await review(buyer.token, { listing_id: l.id, seller_id: seller.id, rating: 1 })).status, 403, "seller never replied");
  assert.equal((await review(seller.token, { listing_id: l.id, buyer_id: buyer.id, rating: 1, review_type: "buyer" })).status, 403, "seller never replied (buyer review)");
  assert.equal((await review(stranger.token, { listing_id: l.id, seller_id: seller.id, rating: 1 })).status, 403, "no conversation");
  assert.equal((await review(seller.token, { listing_id: l.id, buyer_id: stranger.id, rating: 1, review_type: "buyer" })).status, 403, "buyer never talked");
  assert.equal((await review(buyer.token, { listing_id: l.id, seller_id: stranger.id, rating: 1 })).status, 403, "wrong seller for listing");
  assert.equal((await review(stranger.token, { listing_id: l2.id, buyer_id: buyer.id, rating: 1, review_type: "buyer" })).status, 403, "not the listing's seller");
  assert.equal((await review(seller.token, { listing_id: l.id, seller_id: seller.id, rating: 5 })).status, 400, "review yourself");
  assert.equal((await review(buyer.token, { listing_id: 999999, seller_id: seller.id, rating: 5 })).status, 404);
  await deal(stranger, seller, l2);
  await exec("UPDATE users SET deleted_at = '2026-01-01T00:00:00.000Z' WHERE id = ?1", stranger.id);
  assert.equal((await review(seller.token, { listing_id: l2.id, buyer_id: stranger.id, rating: 1, review_type: "buyer" })).status, 403, "deleted account");
  assert.equal(await count("reviews"), 0);
});

await test("R4", "review input: bad rating, review_type, ids, comment → 400; no login 401; WAITLIST 403; deleted reviewer shown as 'Deleted User'", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer");
  const waiter = await userWithToken("waiter", { access_status: "WAITLIST" });
  const l = await listingOf(seller);
  await deal(buyer, seller, l);
  const base = { listing_id: l.id, seller_id: seller.id, rating: 4 };
  for (const rating of [0, 6, 3.5, "5", null, undefined]) assert.equal((await review(buyer.token, { ...base, rating })).status, 400, `rating ${rating}`);
  for (const review_type of ["admin", "", 1]) assert.equal((await review(buyer.token, { ...base, review_type })).status, 400, `type ${review_type}`);
  for (const listing_id of [undefined, "abc", -1, 0]) assert.equal((await review(buyer.token, { ...base, listing_id })).status, 400, `listing ${listing_id}`);
  assert.equal((await review(buyer.token, { ...base, seller_id: undefined })).status, 400);
  assert.equal((await review(seller.token, { listing_id: l.id, rating: 4, review_type: "buyer" })).status, 400, "buyer_id required");
  assert.equal((await review(buyer.token, { ...base, comment: 42 })).status, 400);
  assert.equal((await review(buyer.token, { ...base, comment: "x".repeat(MAX_COMMENT_LENGTH + 1) })).status, 400);
  assert.equal((await review(undefined, base)).status, 401);
  assert.equal((await review(waiter.token, base)).status, 403);
  assert.equal((await call("GET", "/api/reviews/abc", undefined, buyer.token)).status, 400);
  assert.equal((await call("GET", "/api/reviews/buyer/abc", undefined, buyer.token)).status, 400);
  assert.equal((await call("GET", `/api/reviews/${seller.id}`)).status, 401);
  assert.equal(await count("reviews"), 0);
  assert.equal((await review(buyer.token, base)).status, 201);
  await exec("UPDATE users SET deleted_at = '2026-01-01T00:00:00.000Z' WHERE id = ?1", buyer.id);
  const r = (await call("GET", `/api/reviews/${seller.id}`, undefined, seller.token)).body[0];
  assert.equal(r.reviewer_username, "Deleted User"); assert.equal(r.reviewer_avatar, null);
});

// ═══ Reports ═════════════════════════════════════════════════════════════════
await test("P1", "report: user (with own conversation) and listing → 201 {id, status 'open', created_at}; a second open report for the same target → 409", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer");
  const l = await listingOf(seller);
  const cid = await deal(buyer, seller, l);
  const r = await call("POST", "/api/reports", { reported_user_id: seller.id, conversation_id: cid, reason: "report_reason_scam", detail: "  asked to pay outside  " }, buyer.token);
  assert.equal(r.status, 201, r.text);
  assert.deepEqual(Object.keys(r.body).sort(), ["created_at", "id", "status"]); assert.equal(r.body.status, "open");
  const row = await one("SELECT * FROM reports WHERE id = ?1", r.body.id);
  assert.equal(row.reporter_id, buyer.id); assert.equal(row.reported_user_id, seller.id); assert.equal(row.conversation_id, cid); assert.equal(row.detail, "asked to pay outside");
  assert.equal((await call("POST", "/api/reports", { reported_user_id: seller.id, reason: "report_reason_other" }, buyer.token)).status, 409);
  const lr = await call("POST", "/api/reports", { listing_id: l.id, reason: "report_reason_fake_listing" }, buyer.token);
  assert.equal(lr.status, 201, lr.text);
  assert.equal((await call("POST", "/api/reports", { listing_id: l.id, reason: "report_reason_counterfeit" }, buyer.token)).status, 409);
  await exec("UPDATE reports SET status = 'resolved'");
  assert.equal((await call("POST", "/api/reports", { listing_id: l.id, reason: "report_reason_counterfeit" }, buyer.token)).status, 201, "allowed again once resolved");
});

await test("P2", "report refusals: nothing to report, yourself, own listing, bad reason/detail/ids → 400; unknown user/listing, someone else's conversation → 404; wrong user for the conversation 400; no login 401", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer"); const other = await userWithToken("other");
  const l = await listingOf(seller);
  const cid = await deal(buyer, seller, l);
  const rep = (token, body) => call("POST", "/api/reports", body, token);
  const R = "report_reason_harassment";
  assert.equal((await rep(buyer.token, { reason: R })).status, 400, "nothing to report");
  assert.equal((await rep(buyer.token, { reported_user_id: buyer.id, reason: R })).status, 400, "yourself");
  assert.equal((await rep(seller.token, { listing_id: l.id, reason: R })).status, 400, "own listing");
  assert.equal((await rep(buyer.token, { reported_user_id: seller.id, reason: "because" })).status, 400, "bad reason");
  assert.equal((await rep(buyer.token, { reported_user_id: seller.id, reason: R, detail: "x".repeat(501) })).status, 400, "detail too long");
  for (const bad of ["1", -1, 1.5]) assert.equal((await rep(buyer.token, { reported_user_id: bad, reason: R })).status, 400, `id ${bad}`);
  assert.equal((await rep(buyer.token, { reported_user_id: 999999, reason: R })).status, 404, "unknown user");
  assert.equal((await rep(buyer.token, { listing_id: 999999, reason: R })).status, 404, "unknown listing");
  assert.equal((await rep(other.token, { reported_user_id: seller.id, conversation_id: cid, reason: R })).status, 404, "someone else's conversation");
  assert.equal((await rep(buyer.token, { reported_user_id: other.id, conversation_id: cid, reason: R })).status, 400, "user not in that conversation");
  assert.equal((await rep(undefined, { reported_user_id: seller.id, reason: R })).status, 401);
  assert.equal(await count("reports"), 0);
});

// ═══ Notifications ═══════════════════════════════════════════════════════════
await test("N1b", "notification linking to a listing: link kept while it can be opened; deleted or hidden → link null + link_gone", async () => {
  await resetDb();
  const a = await userWithToken("alice"); const seller = await userWithToken("seller");
  const l = await listingOf(seller);
  await exec("INSERT INTO notifications (user_id, type, message_en, link) VALUES (?1, 'new_listing', 'x', ?2)", a.id, `/item/${l.id}`);
  const get = async () => (await call("GET", "/api/notifications", undefined, a.token)).body[0];
  assert.equal((await get()).link, `/item/${l.id}`); assert.equal((await get()).link_gone, undefined);
  await exec("UPDATE listings SET status = 'sold', is_active = 0 WHERE id = ?1", l.id);
  assert.equal((await get()).link, `/item/${l.id}`, "sold listings can still be opened");
  await exec("UPDATE listings SET status = 'deleted' WHERE id = ?1", l.id);
  const n = await get(); assert.equal(n.link, null); assert.equal(n.link_gone, true);
});

// Bug N14 (found 9 Dec 2026 by browser journey J5): the "your listing is
// hidden" notice linked to the listing, but the link was removed at once
// (the listing is hidden), although its seller can still open it.
await test("N1c", "the seller's own hidden or switched-off listing keeps its notification link; other members' links still close", async () => {
  await resetDb();
  const a = await userWithToken("alice"); const seller = await userWithToken("seller");
  const l = await listingOf(seller);
  for (const who of [a, seller]) await exec("INSERT INTO notifications (user_id, type, message_en, link) VALUES (?1, 'listing_hidden', 'x', ?2)", who.id, `/item/${l.id}`);
  const linkFor = async (who) => (await call("GET", "/api/notifications", undefined, who.token)).body[0];
  await exec("UPDATE listings SET is_flagged = 1 WHERE id = ?1", l.id);
  assert.equal((await call("GET", `/api/listings/${l.id}`, undefined, seller.token)).status, 200, "the seller can open the hidden listing");
  assert.equal((await linkFor(seller)).link, `/item/${l.id}`, "so the seller's link is kept");
  assert.equal((await linkFor(seller)).link_gone, undefined);
  assert.equal((await linkFor(a)).link, null, "another member's link closes");
  await exec("UPDATE listings SET is_flagged = 0, is_active = 0 WHERE id = ?1", l.id);
  assert.equal((await linkFor(seller)).link, `/item/${l.id}`, "switched off by the seller: still the seller's own");
  assert.equal((await linkFor(a)).link_gone, true);
  await exec("UPDATE listings SET status = 'deleted' WHERE id = ?1", l.id);
  assert.equal((await linkFor(seller)).link_gone, true, "deleted: gone for the seller too");
});

await test("N1", "notifications: own only, newest first, is_read boolean, max 50; mark read / dismiss only your own (others 404); bad id 400", async () => {
  await resetDb();
  const a = await userWithToken("alice"); const b = await userWithToken("bob");
  for (let i = 0; i < 55; i++) {
    await exec("INSERT INTO notifications (user_id, type, message_en, message_ka, created_at) VALUES (?1, 'warning', ?2, ?3, ?4)",
      a.id, `en ${i}`, `ka ${i}`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString());
  }
  const theirs = await one("INSERT INTO notifications (user_id, type, message_en) VALUES (?1, 'warning', 'for bob') RETURNING id", b.id);
  const list = await call("GET", "/api/notifications", undefined, a.token);
  assert.equal(list.status, 200);
  assert.equal(list.body.length, 50); assert.equal(list.body[0].message_en, "en 54");
  assert.deepEqual(Object.keys(list.body[0]).sort(), ["created_at", "id", "is_read", "link", "message_en", "message_ka", "type"]);
  assert.equal(list.body[0].is_read, false);
  const id = list.body[0].id;
  const read = await call("PUT", `/api/notifications/${id}/read`, undefined, a.token);
  assert.equal(read.status, 200); assert.equal(read.body.is_read, true); assert.equal(read.body.id, id);
  assert.equal((await call("PUT", `/api/notifications/${theirs.id}/read`, undefined, a.token)).status, 404);
  assert.equal((await call("DELETE", `/api/notifications/${theirs.id}`, undefined, a.token)).status, 404);
  assert.equal((await one("SELECT is_read FROM notifications WHERE id = ?1", theirs.id)).is_read, 0, "bob's untouched");
  assert.deepEqual((await call("DELETE", `/api/notifications/${id}`, undefined, a.token)).body, { ok: true });
  assert.equal((await call("DELETE", `/api/notifications/${id}`, undefined, a.token)).status, 404, "already gone");
  for (const bad of ["abc", "0", "-1"]) {
    assert.equal((await call("PUT", `/api/notifications/${bad}/read`, undefined, a.token)).status, 400, bad);
    assert.equal((await call("DELETE", `/api/notifications/${bad}`, undefined, a.token)).status, 400, bad);
  }
  assert.equal((await call("GET", "/api/notifications")).status, 401);
  assert.deepEqual((await call("GET", "/api/notifications", undefined, b.token)).body.map((n) => n.message_en), ["for bob"]);
});

// ═══ Rate limits ═════════════════════════════════════════════════════════════
await test("L1", "rate limits: reviews and reports per account → 429 with Retry-After; nothing written", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer");
  const l = await listingOf(seller);
  await deal(buyer, seller, l);
  await exec("INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 30)", `review:${buyer.id}`, Date.now());
  const r = await review(buyer.token, { listing_id: l.id, seller_id: seller.id, rating: 5 });
  assert.equal(r.status, 429); assert.ok(Number(r.headers.get("Retry-After")) > 0);
  await exec("INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 20)", `report:${buyer.id}`, Date.now());
  assert.equal((await call("POST", "/api/reports", { listing_id: l.id, reason: "report_reason_other" }, buyer.token)).status, 429);
  assert.equal(await count("reviews"), 0); assert.equal(await count("reports"), 0);
});

await proxy.dispose();
const passed = results.filter(Boolean).length;
console.log(`\nCommunity tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
