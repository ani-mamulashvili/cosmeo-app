// Admin dashboard routes + public waitlist: the REAL Worker app against a REAL
// local D1 (all migrations) and local R2 via getPlatformProxy. No network:
// the Resend HTTPS call is intercepted. Usage: node tests/worker/admin-routes.test.mjs  (or npm run test:worker)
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
fs.rmSync(STATE, { recursive: true, force: true });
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

const app = createApp();
const SECRET = "test-only-jwt-secret-0123456789abcdef-xyz";
const baseEnv = () => ({ DB, MEDIA, JWT_SECRET: SECRET, CLIENT_URL: "https://www.cosmeo.shop", PUBLIC_LAUNCH: "false" });
const mailEnv = () => ({ ...baseEnv(), RESEND_API_KEY: "re_test_not_a_real_key" });
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p), passThroughOnException() {} };
let ipN = 1;
async function call(method, p, body, token, opts = {}) {
  const headers = { "CF-Connecting-IP": opts.ip || `10.3.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}` };
  let reqBody;
  if (body !== undefined) { headers["Content-Type"] = "application/json"; reqBody = JSON.stringify(body); }
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await app.fetch(new Request("http://localhost" + p, { method, headers, body: reqBody }), opts.env || baseEnv(), ctx);
  await Promise.allSettled(pending.splice(0));
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, body: json, text, headers: res.headers };
}
async function withMail(fn, { fail = false } = {}) {
  const realFetch = globalThis.fetch; const sent = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://api.resend.com/")) {
      if (fail) return new Response(JSON.stringify({ name: "validation_error", message: "boom" }), { status: 422, headers: { "Content-Type": "application/json" } });
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: "email_test" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return realFetch(url, init);
  };
  let out;
  try { out = await fn(); } finally { globalThis.fetch = realFetch; }
  return { sent, out };
}
const one = (sql, ...b) => DB.prepare(sql).bind(...b).first();
const allRows = async (sql, ...b) => (await DB.prepare(sql).bind(...b).all()).results;
const exec = (sql, ...b) => DB.prepare(sql).bind(...b).run();
async function resetDb() {
  for (const t of ["admin_action_log", "admin_auth_log", "message_attachments", "messages", "reports", "reviews", "favorites", "listing_images", "conversations", "listings", "notifications", "auth_tokens", "account_deletion_log", "waitlist", "invite_codes", "app_settings", "rate_limits", "users"]) await exec(`DELETE FROM ${t}`);
}
async function newUser(f) {
  const cols = Object.keys(f); const vals = Object.values(f);
  return one(`INSERT INTO users (${cols.join(",")}) VALUES (${cols.map((_, i) => "?" + (i + 1)).join(",")}) RETURNING *`, ...vals);
}
const STRONG = "admin-strong-pw-42";
let ADMIN; let ADMIN_TOK; let VIP; let VIP_TOK;
async function setup() {
  await resetDb();
  ADMIN = await newUser({ username: "boss", email: "admin@example.com", password_hash: await hashPassword(STRONG), email_verified: 1, is_admin: 1, access_status: "ADMIN" });
  ADMIN_TOK = (await call("POST", "/api/auth/admin/login", { email: "admin@example.com", password: STRONG })).body.token;
  VIP = await newUser({ username: "vipper", email: "vip@example.com", password_hash: await hashPassword("vip-password-1"), email_verified: 1, access_status: "VIP" });
  VIP_TOK = (await call("POST", "/api/auth/login", { email: "vip@example.com", password: "vip-password-1" })).body.token;
  assert.ok(ADMIN_TOK && VIP_TOK, "setup tokens");
}
const A = (method, p, body, opts) => call(method, "/api/admin" + p, body, ADMIN_TOK, opts);
const logs = () => allRows("SELECT action, target_type, target_id, detail, admin_id FROM admin_action_log ORDER BY id");

const results = [];
async function test(id, name, fn) {
  try { await fn(); results.push(true); console.log(`PASS ${id} ${name}`); }
  catch (e) { results.push(false); console.log(`FAIL ${id} ${name}\n     ${String(e.message || e).split("\n").slice(0, 6).join("\n     ")}`); }
}

// ═══ Public waitlist ═════════════════════════════════════════════════════════
await test("W1", "POST /api/waitlist: valid → {success}, stored lower-case + confirmation email; duplicate (any case) → 409 {duplicate}; bad/disposable → 400", async () => {
  await resetDb();
  const { sent, out } = await withMail(() => call("POST", "/api/waitlist", { email: " Fan@Example.com " }, undefined, { env: mailEnv() }));
  assert.equal(out.status, 200); assert.deepEqual(out.body, { success: true });
  assert.equal((await one("SELECT email FROM waitlist")).email, "fan@example.com");
  assert.equal(sent.length, 1); assert.equal(sent[0].to, "fan@example.com"); assert.match(sent[0].subject, /on the list/);
  const dup = await call("POST", "/api/waitlist", { email: "FAN@example.com" });
  assert.equal(dup.status, 409); assert.deepEqual(dup.body, { duplicate: true });
  for (const bad of [{}, { email: "" }, { email: "nope" }, { email: 42 }, { email: "a@b" }, { email: "x".repeat(250) + "@example.com" }]) {
    const r = await call("POST", "/api/waitlist", bad); assert.equal(r.status, 400, JSON.stringify(bad)); assert.equal(r.body.error, "Please enter a valid email address.");
  }
  assert.equal((await call("POST", "/api/waitlist", { email: "x@mailinator.com" })).status, 400);
  assert.equal((await one("SELECT count(*) AS n FROM waitlist")).n, 1);
});
await test("W2", "waitlist: no login needed; email failure never fails the sign-up; 10 per hour per IP", async () => {
  await resetDb();
  const { out } = await withMail(() => call("POST", "/api/waitlist", { email: "ok@example.com" }, undefined, { env: mailEnv() }), { fail: true });
  assert.equal(out.status, 200, "Resend error is non-fatal");
  for (let i = 0; i < 10; i++) await call("POST", "/api/waitlist", { email: `w${i}@example.com` }, undefined, { ip: "203.0.113.20" });
  const r = await call("POST", "/api/waitlist", { email: "w11@example.com" }, undefined, { ip: "203.0.113.20" });
  assert.equal(r.status, 429); assert.ok(Number(r.headers.get("Retry-After")) > 0);
});

// ═══ Access control ══════════════════════════════════════════════════════════
const ROUTES = [
  ["GET", "/stats"], ["GET", "/waitlist"], ["POST", "/waitlist/1/send-link"], ["POST", "/waitlist/1/send-vip-invite"],
  ["GET", "/listings"], ["POST", "/listings/1/feature"], ["POST", "/listings/1/approve"], ["DELETE", "/listings/1"],
  ["GET", "/users"], ["POST", "/users/1/verify"], ["POST", "/users/1/warn"], ["POST", "/users/1/suspend"], ["POST", "/users/1/ban"], ["POST", "/users/1/unban"],
  ["GET", "/reports"], ["GET", "/reports/reasons"], ["PATCH", "/reports/1"], ["GET", "/reports/1/conversation"],
];
await test("X1", "all 18 admin routes: no token 401; VIP (user-scoped) token 403; nothing changed", async () => {
  await setup();
  const before = JSON.stringify(await allRows("SELECT * FROM users ORDER BY id"));
  for (const [m, p] of ROUTES) {
    assert.equal((await call(m, "/api/admin" + p)).status, 401, `${m} ${p} without token`);
    assert.equal((await call(m, "/api/admin" + p, m === "PATCH" ? { status: "resolved" } : undefined, VIP_TOK)).status, 403, `${m} ${p} with VIP token`);
  }
  assert.equal(JSON.stringify(await allRows("SELECT * FROM users ORDER BY id")), before);
  assert.equal((await logs()).length, 0);
});
await test("X2", "invalid ids → 400 (abc, 0, 1.5, -1, huge); unknown ids → 404", async () => {
  await setup();
  for (const bad of ["abc", "0", "1.5", "-1", "99999999999999999999"]) {
    assert.equal((await A("POST", `/users/${bad}/warn`)).status, 400, bad);
    assert.equal((await A("DELETE", `/listings/${bad}`)).status, 400, bad);
  }
  assert.equal((await A("POST", "/users/424242/warn")).status, 404);
  assert.equal((await A("POST", "/listings/424242/feature")).status, 404);
  assert.equal((await A("PATCH", "/reports/424242", { status: "resolved" })).status, 404);
  assert.equal((await A("POST", "/waitlist/424242/send-link")).status, 404);
  assert.equal((await logs()).length, 0, "nothing logged for failed actions");
});

// ═══ Waitlist management ═════════════════════════════════════════════════════
await test("WL1", "list (newest first, booleans); send-link in production WITHOUT Resend → 503, nothing marked/logged; with Resend → marked + email + log", async () => {
  await setup();
  await exec("INSERT INTO waitlist (email, created_at) VALUES ('old@example.com', '2026-01-01T00:00:00.000Z'), ('new@example.com', '2026-02-01T00:00:00.000Z')");
  const list = await A("GET", "/waitlist");
  assert.deepEqual(list.body.map((r) => r.email), ["new@example.com", "old@example.com"]);
  assert.equal(list.body[0].link_sent, false); assert.equal(list.body[0].vip_invited, false);
  const id = list.body[0].id;
  const off = await A("POST", `/waitlist/${id}/send-link`);
  assert.equal(off.status, 503); assert.match(off.body.error, /RESEND_API_KEY/);
  assert.equal((await one("SELECT link_sent FROM waitlist WHERE id = ?1", id)).link_sent, 0); assert.equal((await logs()).length, 0);
  const failed = await withMail(() => A("POST", `/waitlist/${id}/send-link`, undefined, { env: mailEnv() }), { fail: true });
  assert.equal(failed.out.status, 502); assert.equal((await one("SELECT link_sent FROM waitlist WHERE id = ?1", id)).link_sent, 0);
  const { sent, out } = await withMail(() => A("POST", `/waitlist/${id}/send-link`, undefined, { env: mailEnv() }));
  assert.equal(out.status, 200, out.text); assert.equal(out.body.link_sent, true); assert.ok(out.body.link_sent_at);
  assert.equal(sent.length, 1); assert.equal(sent[0].to, "new@example.com");
  assert.deepEqual((await logs()).map((l) => [l.action, l.target_type, l.target_id, l.admin_id]), [["waitlist_send_link", "waitlist", id, ADMIN.id]]);
});
await test("WL2", "send-vip-invite: by default a PERSONAL code (1 sign-up, 30 days) is made and sent; not sent → code removed; a chosen shared code can be sent instead; inactive → 400; codes never logged", async () => {
  await setup();
  await exec("INSERT INTO waitlist (email) VALUES ('creator@example.com')");
  const id = (await one("SELECT id FROM waitlist")).id;
  const failed = await withMail(() => A("POST", `/waitlist/${id}/send-vip-invite`, {}, { env: mailEnv() }), { fail: true });
  assert.equal(failed.out.status, 502); assert.equal((await one("SELECT count(*) AS n FROM invite_codes")).n, 0, "unsent code removed again");
  const { sent, out } = await withMail(() => A("POST", `/waitlist/${id}/send-vip-invite`, {}, { env: mailEnv() }));
  assert.equal(out.status, 200, out.text); assert.equal(out.body.vip_invited, true);
  const personal = await one("SELECT code, max_uses, uses, expires_at, note, is_active FROM invite_codes");
  assert.match(personal.code, /^[A-Z2-9]{10}$/); assert.equal(personal.max_uses, 1); assert.equal(personal.uses, 0);
  assert.equal(personal.note, `waitlist #${id}`); assert.ok(personal.expires_at > new Date(Date.now() + 29 * 86400000).toISOString());
  assert.ok(sent[0].text.includes(`https://www.cosmeo.shop/invite/${personal.code}`));
  await exec("INSERT INTO invite_codes (code, is_active) VALUES ('OLDCODE1', 1), ('DEADCODE', 0)");
  assert.match((await A("POST", `/waitlist/${id}/send-vip-invite`, { inviteCode: "deadcode" }, { env: mailEnv() })).body.error, /inactive/);
  const chosen = await withMail(() => A("POST", `/waitlist/${id}/send-vip-invite`, { inviteCode: "oldcode1" }, { env: mailEnv() }));
  assert.ok(chosen.sent[0].text.includes("/invite/OLDCODE1"));
  const l = await logs();
  assert.equal(l.length, 2);
  assert.ok(!JSON.stringify(l).includes("CODE1") && !JSON.stringify(l).includes(personal.code), "invite codes never logged");
});

// ═══ Listings ════════════════════════════════════════════════════════════════
async function seedListings() {
  const seller = await newUser({ username: "seller", email: "seller@example.com", is_banned: 0 });
  const L1 = (await one("INSERT INTO listings (seller_id, title, is_for_sale, is_flagged, created_at) VALUES (?1, 'Flagged cape', 1, 1, '2026-01-02T00:00:00.000Z') RETURNING id", seller.id)).id;
  const L2 = (await one("INSERT INTO listings (seller_id, title, is_for_rent, created_at) VALUES (?1, 'Wig', 1, '2026-01-03T00:00:00.000Z') RETURNING id", seller.id)).id;
  const L3 = (await one("INSERT INTO listings (seller_id, title, status, is_active) VALUES (?1, 'Gone', 'deleted', 0) RETURNING id", seller.id)).id;
  await exec("INSERT INTO listing_images (listing_id, image_url, sort_order) VALUES (?1, '/api/media/b.webp', 2), (?1, '/api/media/a.webp', 1)", L1);
  return { seller, L1, L2, L3 };
}
await test("L1", "listings: deleted hidden; newest first; images ordered by sort_order; booleans; reported filter; bad filter 400; limit clamped", async () => {
  await setup(); const { L1, L2 } = await seedListings();
  const r = await A("GET", "/listings");
  assert.deepEqual(r.body.map((l) => l.id), [L2, L1]);
  const f = r.body.find((l) => l.id === L1);
  assert.deepEqual(f.images, ["/api/media/a.webp", "/api/media/b.webp"]);
  for (const k of ["is_for_sale", "is_for_rent", "is_active", "is_flagged", "is_featured", "seller_is_banned"]) assert.equal(typeof f[k], "boolean", k);
  assert.equal(f.seller_username, "seller"); assert.deepEqual(r.body.find((l) => l.id === L2).images, []);
  assert.deepEqual((await A("GET", "/listings?filter=reported")).body.map((l) => l.id), [L1]);
  // A listing with an OPEN member report counts as reported too; a closed report doesn't.
  const reporter = (await one("INSERT INTO users (username, email) VALUES ('reporter', 'reporter@example.com') RETURNING id")).id;
  const rep = (await one("INSERT INTO reports (reporter_id, listing_id, reason) VALUES (?1, ?2, 'report_reason_fake') RETURNING id", reporter, L2)).id;
  assert.deepEqual((await A("GET", "/listings?filter=reported")).body.map((l) => l.id), [L2, L1], "open report → listed");
  await exec("UPDATE reports SET status = 'resolved' WHERE id = ?1", rep);
  assert.deepEqual((await A("GET", "/listings?filter=reported")).body.map((l) => l.id), [L1], "resolved report → no longer listed");
  assert.deepEqual((await A("GET", "/listings?filter=pending")).body, []);
  assert.equal((await A("GET", "/listings?filter=everything")).status, 400);
  assert.equal((await A("GET", "/listings?limit=1")).body.length, 1);
  assert.equal((await A("GET", "/listings?limit=-5&offset=-3")).body.length, 1, "limit clamped to ≥1, offset to ≥0");
});
await test("L2", "feature toggles (with log); approve clears the flag (with log); deleted listing → 404 and nothing logged", async () => {
  await setup(); const { L1, L3 } = await seedListings();
  const f1 = await A("POST", `/listings/${L1}/feature`);
  assert.deepEqual(f1.body, { success: true, listing: { id: L1, title: "Flagged cape", is_featured: true } });
  assert.equal((await A("POST", `/listings/${L1}/feature`)).body.listing.is_featured, false);
  const ap = await A("POST", `/listings/${L1}/approve`);
  assert.equal(ap.status, 200); assert.equal(ap.body.listing.is_flagged, false); assert.equal(ap.body.listing.is_active, true);
  assert.equal((await A("POST", `/listings/${L3}/feature`)).status, 404);
  assert.equal((await A("POST", `/listings/${L3}/approve`)).status, 404);
  assert.deepEqual((await logs()).map((l) => l.action), ["listing_feature_toggle", "listing_feature_toggle", "listing_approve"]);
});
await test("L2b", "approve closes open reports (listing leaves the queue) and keeps a sold listing sold; delete resolves reports", async () => {
  await setup(); const { L2 } = await seedListings();
  const reporter = (await one("INSERT INTO users (username, email) VALUES ('reporter', 'reporter@example.com') RETURNING id")).id;
  await exec("UPDATE listings SET status = 'sold', is_active = 0 WHERE id = ?1", L2);
  const rep = (await one("INSERT INTO reports (reporter_id, listing_id, reason) VALUES (?1, ?2, 'report_reason_fake') RETURNING id", reporter, L2)).id;
  const ap = await A("POST", `/listings/${L2}/approve`);
  assert.equal(ap.status, 200); assert.equal(ap.body.listing.status, "sold"); assert.equal(ap.body.listing.is_active, false);
  assert.equal((await one("SELECT status FROM reports WHERE id = ?1", rep)).status, "ignored");
  assert.ok(!(await A("GET", "/listings?filter=reported")).body.some((l) => l.id === L2), "approved → out of the queue");
  const rep2 = (await one("INSERT INTO reports (reporter_id, listing_id, reason) VALUES (?1, ?2, 'report_reason_fake') RETURNING id", reporter, L2)).id;
  assert.equal((await A("DELETE", `/listings/${L2}`)).status, 200);
  assert.equal((await one("SELECT status FROM reports WHERE id = ?1", rep2)).status, "resolved");
});
await test("L3", "delete: soft delete, image rows + R2 files removed, seller notified, logged; conversations kept; second delete → 404 with no extra log/notification", async () => {
  await setup(); const { seller, L1 } = await seedListings();
  await MEDIA.put("a.webp", "x"); await MEDIA.put("thumb-a.webp", "x"); await MEDIA.put("b.webp", "x");
  const conv = (await one("INSERT INTO conversations (listing_id, buyer_id, seller_id) VALUES (?1, ?2, ?3) RETURNING id", L1, VIP.id, seller.id)).id;
  await exec("INSERT INTO messages (conversation_id, sender_id, recipient_id, body) VALUES (?1, ?2, ?3, 'hi')", conv, VIP.id, seller.id);
  const d = await A("DELETE", `/listings/${L1}`);
  assert.equal(d.status, 200, d.text); assert.deepEqual(d.body, { success: true });
  const l = await one("SELECT status, is_active, is_featured FROM listings WHERE id = ?1", L1);
  assert.deepEqual(l, { status: "deleted", is_active: 0, is_featured: 0 });
  assert.equal((await one("SELECT count(*) AS n FROM listing_images WHERE listing_id = ?1", L1)).n, 0);
  assert.equal(await MEDIA.get("a.webp"), null); assert.equal(await MEDIA.get("thumb-a.webp"), null); assert.equal(await MEDIA.get("b.webp"), null);
  const n = await allRows("SELECT user_id, type, message_en FROM notifications");
  assert.equal(n.length, 1); assert.equal(n[0].user_id, seller.id); assert.equal(n[0].type, "listing_removed"); assert.match(n[0].message_en, /Flagged cape/);
  assert.equal((await one("SELECT count(*) AS n FROM messages")).n, 1, "chat history kept");
  assert.deepEqual((await logs()).map((x) => [x.action, x.target_id, x.detail]), [["listing_delete", L1, "other: Flagged cape"]]);
  assert.equal((await A("DELETE", `/listings/${L1}`)).status, 404);
  assert.equal((await logs()).length, 1); assert.equal((await one("SELECT count(*) AS n FROM notifications")).n, 1);
});

// ═══ Users ═══════════════════════════════════════════════════════════════════
await test("U1", "users: deleted hidden; search by username/email; wildcards literal; booleans; listings_count excludes deleted listings; no hashes", async () => {
  await setup(); await seedListings();
  await newUser({ username: "gone_user", email: "gone@example.com", deleted_at: new Date().toISOString() });
  await newUser({ username: "per%cent", email: "pc@example.com" });
  const r = await A("GET", "/users");
  assert.ok(!r.body.some((u) => u.username === "gone_user"));
  const s = r.body.find((u) => u.username === "seller");
  assert.equal(s.listings_count, 2); assert.equal(typeof s.is_banned, "boolean"); assert.equal(s.password_hash, undefined); assert.equal(s.session_version, undefined);
  assert.equal(r.body.find((u) => u.username === "boss").is_admin, true);
  assert.deepEqual((await A("GET", "/users?search=SELL")).body.map((u) => u.username), ["seller"]);
  assert.deepEqual((await A("GET", "/users?search=vip%40")).body.map((u) => u.username), ["vipper"]);
  assert.deepEqual((await A("GET", "/users?search=%25")).body.map((u) => u.username), ["per%cent"], "% is literal");
  assert.deepEqual((await A("GET", "/users?search=_")).body.map((u) => u.username), [], "_ is literal");
});
// N1: a long search (over D1's 50-byte LIKE limit) used to fail with 500.
await test("U1b", "users: a long email search works; case-insensitive; no match → empty list", async () => {
  await setup();
  const long = "a.very.long.email.address.for.testing.search@example-company.com"; // 64 characters
  await newUser({ username: "longmail", email: long });
  const s = await A("GET", "/users?search=" + encodeURIComponent(long));
  assert.equal(s.status, 200);
  assert.deepEqual(s.body.map((u) => u.username), ["longmail"]);
  assert.deepEqual((await A("GET", "/users?search=" + encodeURIComponent("LONG.EMAIL.ADDRESS.FOR.TESTING.SEARCH"))).body.map((u) => u.username), ["longmail"]);
  const none = await A("GET", "/users?search=" + "ქ".repeat(40));
  assert.equal(none.status, 200); assert.deepEqual(none.body, []);
});
await test("U2", "warn (+1, notification, log); suspend revokes the user's session immediately; unban; ban; verify toggles the badge", async () => {
  await setup();
  const w = await A("POST", `/users/${VIP.id}/warn`);
  assert.equal(w.status, 200); assert.equal(w.body.user.warning_count, 1); assert.equal(w.body.user.is_banned, false);
  assert.equal((await one("SELECT type FROM notifications WHERE user_id = ?1", VIP.id)).type, "warning");
  assert.equal((await call("GET", "/api/auth/me", undefined, VIP_TOK)).status, 200, "a warning does not end the session");
  const s = await A("POST", `/users/${VIP.id}/suspend`);
  assert.equal(s.body.user.is_banned, true);
  assert.equal((await call("GET", "/api/auth/me", undefined, VIP_TOK)).status, 401, "suspension revoked the session");
  assert.equal((await A("POST", `/users/${VIP.id}/unban`)).body.user.is_banned, false);
  assert.equal((await A("POST", `/users/${VIP.id}/ban`)).body.user.is_banned, true);
  assert.equal((await call("POST", "/api/auth/login", { email: "vip@example.com", password: "vip-password-1" })).status, 403, "banned user cannot log in");
  assert.equal((await A("POST", `/users/${VIP.id}/verify`)).body.user.is_verified, true);
  assert.equal((await A("POST", `/users/${VIP.id}/verify`)).body.user.is_verified, false);
  assert.deepEqual((await logs()).map((l) => l.action), ["user_warn", "user_suspend", "user_unban", "user_ban", "user_verify_toggle", "user_verify_toggle"]);
});
await test("U3", "punitive actions on ADMIN accounts (self or other; is_admin or access_status) → 403, unchanged, not logged; deleted accounts → 404", async () => {
  await setup();
  const other = await newUser({ username: "admin2", email: "a2@example.com", access_status: "ADMIN" });
  for (const target of [ADMIN.id, other.id]) for (const act of ["warn", "suspend", "ban", "unban"]) {
    const r = await A("POST", `/users/${target}/${act}`);
    assert.equal(r.status, 403, `${act} ${target}`); assert.equal(r.body.error, "Admin accounts can't be moderated from the dashboard.");
  }
  assert.equal((await one("SELECT is_banned, warning_count FROM users WHERE id = ?1", ADMIN.id)).is_banned, 0);
  assert.equal((await A("GET", "/stats")).status, 200, "admin still signed in");
  const gone = await newUser({ username: "gone2", email: "g2@example.com", deleted_at: new Date().toISOString() });
  for (const act of ["warn", "ban", "verify"]) assert.equal((await A("POST", `/users/${gone.id}/${act}`)).status, 404);
  assert.equal((await logs()).length, 0);
  assert.equal((await one("SELECT count(*) AS n FROM notifications")).n, 0);
});

// ═══ Reports ═════════════════════════════════════════════════════════════════
await test("R1", "reports: joined names, booleans, status/reason filters (bad status 400), reasons list, PATCH sets reviewer + logs; bad status/note → 400", async () => {
  await setup(); const { seller, L1 } = await seedListings();
  const r1 = (await one("INSERT INTO reports (reporter_id, reported_user_id, listing_id, reason, created_at) VALUES (?1, ?2, ?3, 'spam', '2026-01-01T00:00:00.000Z') RETURNING id", VIP.id, seller.id, L1)).id;
  await exec("INSERT INTO reports (reporter_id, reported_user_id, reason, status) VALUES (?1, ?2, 'fake', 'resolved')", VIP.id, seller.id);
  const all = await A("GET", "/reports");
  assert.equal(all.body.length, 2);
  const x = all.body.find((r) => r.id === r1);
  assert.equal(x.reporter_username, "vipper"); assert.equal(x.reported_username, "seller"); assert.equal(x.listing_title, "Flagged cape");
  assert.equal(x.reported_is_banned, false); assert.equal(x.reported_id, seller.id);
  assert.deepEqual((await A("GET", "/reports?status=open")).body.map((r) => r.id), [r1]);
  assert.deepEqual((await A("GET", "/reports?reason=fake")).body.map((r) => r.reason), ["fake"]);
  assert.equal((await A("GET", "/reports?status=bogus")).status, 400);
  assert.deepEqual((await A("GET", "/reports/reasons")).body, ["fake", "spam"]);
  assert.equal((await A("PATCH", `/reports/${r1}`, { status: "open" })).status, 400);
  assert.equal((await A("PATCH", `/reports/${r1}`, { status: "resolved", resolution_note: "x".repeat(1001) })).status, 400);
  const p = await A("PATCH", `/reports/${r1}`, { status: "resolved", resolution_note: "handled" });
  assert.equal(p.status, 200); assert.equal(p.body.status, "resolved"); assert.equal(p.body.reviewed_by, ADMIN.id); assert.ok(p.body.reviewed_at);
  assert.deepEqual((await logs()).map((l) => [l.action, l.target_id]), [["report_resolved", r1]]);
  assert.equal((await A("GET", "/stats")).body.openReports, 0);
});
await test("R2", "SEC-14: an admin can read (only) a REPORTED conversation, read-only, oldest first with attachments; every look is logged; nothing marked read", async () => {
  await setup(); const { seller, L1 } = await seedListings();
  const conv = (await one("INSERT INTO conversations (listing_id, buyer_id, seller_id) VALUES (?1, ?2, ?3) RETURNING id", L1, VIP.id, seller.id)).id;
  const other = (await one("INSERT INTO conversations (listing_id, buyer_id, seller_id) VALUES (?1, ?2, ?3) RETURNING id", L1, ADMIN.id, seller.id)).id;
  await exec("INSERT INTO messages (conversation_id, sender_id, recipient_id, body, created_at) VALUES (?1, ?2, ?3, 'hi, is it free?', '2026-01-01T10:00:00.000Z')", conv, VIP.id, seller.id);
  const m2 = (await one("INSERT INTO messages (conversation_id, sender_id, recipient_id, body, created_at) VALUES (?1, ?2, ?3, 'pay me outside', '2026-01-01T10:01:00.000Z') RETURNING id", conv, seller.id, VIP.id)).id;
  await exec("INSERT INTO message_attachments (message_id, image_url, thumb_url) VALUES (?1, '/api/media/x.webp', '/api/media/thumb-x.webp')", m2);
  await exec("INSERT INTO messages (conversation_id, sender_id, recipient_id, body) VALUES (?1, ?2, ?3, 'private, not reported')", other, ADMIN.id, seller.id);
  const rep = (await one("INSERT INTO reports (reporter_id, reported_user_id, conversation_id, reason) VALUES (?1, ?2, ?3, 'off_platform') RETURNING id", VIP.id, seller.id, conv)).id;
  const noChat = (await one("INSERT INTO reports (reporter_id, reported_user_id, listing_id, reason) VALUES (?1, ?2, ?3, 'spam') RETURNING id", VIP.id, seller.id, L1)).id;

  assert.equal((await call("GET", `/api/admin/reports/${rep}/conversation`, undefined, VIP_TOK)).status, 403, "the reporter's own session can't use the admin view");
  const r = await A("GET", `/reports/${rep}/conversation`);
  assert.equal(r.status, 200);
  assert.equal(r.body.conversation.id, conv); assert.equal(r.body.conversation.buyer_username, "vipper"); assert.equal(r.body.conversation.seller_username, "seller");
  assert.deepEqual(r.body.messages.map((m) => m.body), ["hi, is it free?", "pay me outside"]);
  assert.deepEqual(r.body.messages[1].attachments, [{ id: r.body.messages[1].attachments[0].id, url: "/api/media/x.webp", thumbUrl: "/api/media/thumb-x.webp" }]);
  assert.ok(!JSON.stringify(r.body).includes("not reported"), "only the reported conversation");
  assert.equal((await one("SELECT count(*) AS n FROM messages WHERE is_read = 1")).n, 0, "nothing marked as read");
  assert.deepEqual((await logs()).map((l) => [l.action, l.target_type, l.target_id, l.detail, l.admin_id]), [["report_conversation_view", "report", rep, `conversation ${conv}`, ADMIN.id]]);
  assert.equal((await A("GET", `/reports/${noChat}/conversation`)).status, 404, "a report without a chat");
  assert.equal((await A("GET", "/reports/424242/conversation")).status, 404);
  assert.equal((await A("GET", "/reports/abc/conversation")).status, 400);
  assert.equal((await logs()).length, 1, "failed looks are not logged");
  assert.equal((await call("GET", `/api/messages/conversations/${other}`, undefined, ADMIN_TOK)).status, 200, "(the admin's own chats still work normally)");
});
await test("Z1", "unknown admin path → JSON 404 for admins (403 for others, so the route map isn't revealed)", async () => {
  await setup();
  assert.deepEqual((await A("GET", "/storage/cleanup")).body, { error: "Not found" });
  assert.equal((await A("POST", "/storage/cleanup", { confirm: true })).status, 404, "bulk storage deletion is not ported");
  assert.equal((await call("GET", "/api/admin/whatever", undefined, VIP_TOK)).status, 403);
});

await proxy.dispose();
fs.rmSync(STATE, { recursive: true, force: true });
const passed = results.filter(Boolean).length;
console.log(`\nAdmin routes tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
