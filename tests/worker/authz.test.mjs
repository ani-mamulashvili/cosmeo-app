// Authorization matrix (LOCAL ONLY: real Worker app, real local D1/R2 in a
// temporary folder). Usage: node tests/worker/authz.test.mjs (or npm run test:worker)
//
// Every API endpoint the app defines must be listed in ACCESS below with the
// access level it needs. A new endpoint that is not listed fails A1, so its
// access rule is always decided on purpose and then tested here:
//   public  no login (sign-in pages, health, the bank's signed callback, …)
//   session any valid login, also waitlisted (own account only)
//   full    login + VIP/ADMIN (or public launch) + not suspended
//   admin   an admin-gate token of a current full admin
// A2–A7 send every endpoint the wrong kind of caller and expect a refusal.
// B1–B9 are member A versus member B: bob tries to read or change alice's
// things through every route that takes an id, and the data must be unchanged.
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
const SECRET = "test-only-jwt-secret-0123456789abcdef-authz";
const env = () => ({ DB, MEDIA, JWT_SECRET: SECRET, CLIENT_URL: "https://www.cosmeo.shop", PUBLIC_LAUNCH: "false" });
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p), passThroughOnException() {} };
let ipN = 1;
async function call(method, p, body, token) {
  const headers = { "CF-Connecting-IP": `10.77.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}` };
  let reqBody;
  if (body instanceof FormData) reqBody = body;
  else if (body !== undefined && body !== null) { headers["Content-Type"] = "application/json"; reqBody = JSON.stringify(body); }
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await app.fetch(new Request("http://localhost" + p, { method, headers, body: reqBody }), env(), ctx);
  await Promise.allSettled(pending.splice(0));
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, body: json, text };
}
const one = (sql, ...b) => DB.prepare(sql).bind(...b).first();
const exec = (sql, ...b) => DB.prepare(sql).bind(...b).run();

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(true); console.log("PASS " + name); }
  catch (e) { results.push(false); console.log("FAIL " + name + "\n     " + String(e.message || e).split("\n").slice(0, 14).join("\n     ")); }
}

// ── the access rule of every endpoint ────────────────────────────────────────
const PUBLIC = "public", SESSION = "session", FULL = "full", ADMIN = "admin";
const ACCESS = {
  "GET /api/health": PUBLIC, "GET /api/config": PUBLIC, "GET /api/media/*": PUBLIC,
  "POST /api/auth/register": PUBLIC, "GET /api/auth/invite/:code": PUBLIC, "POST /api/auth/login": PUBLIC,
  "POST /api/auth/admin/login": PUBLIC, "POST /api/auth/verify-email": PUBLIC, "POST /api/auth/forgot-password": PUBLIC,
  "POST /api/auth/reset-password": PUBLIC, "POST /api/auth/validate-reset-token": PUBLIC,
  "POST /api/waitlist": PUBLIC, "POST /api/payments/callback": PUBLIC,
  "GET /item/:id": PUBLIC, "GET /u/:username": PUBLIC, "GET /sitemap.xml": PUBLIC,

  "POST /api/auth/admin/logout": SESSION, "POST /api/auth/logout": SESSION, "POST /api/auth/logout-all": SESSION,
  "GET /api/auth/me": SESSION, "PATCH /api/auth/me": SESSION, "DELETE /api/auth/cover": SESSION,
  "POST /api/auth/delete-account": SESSION, "POST /api/auth/resend-verification": SESSION, "POST /api/auth/change-password": SESSION,

  "POST /api/auth/avatar": FULL, "POST /api/auth/cover": FULL, "GET /api/auth/search-user": FULL,
  "GET /api/listings": FULL, "GET /api/listings/me": FULL, "GET /api/listings/user/:userId": FULL,
  "GET /api/listings/:id/buyers": FULL, "GET /api/listings/:id": FULL, "POST /api/listings": FULL,
  "PATCH /api/listings/:id": FULL, "DELETE /api/listings/:id": FULL, "PATCH /api/listings/:id/sold": FULL, "PATCH /api/listings/:id/available": FULL,
  "GET /api/favorites": FULL, "POST /api/favorites": FULL, "DELETE /api/favorites/:listingId": FULL,
  "POST /api/upload/chat-image": FULL, "POST /api/upload/multiple": FULL,
  "GET /api/messages/conversations": FULL, "GET /api/messages/unread-count": FULL, "GET /api/messages/conversations/:id": FULL,
  "POST /api/messages/conversations": FULL, "POST /api/messages/conversations/:id": FULL,
  "GET /api/reviews/buyer/:userId": FULL, "GET /api/reviews/:userId": FULL, "POST /api/reviews": FULL,
  "POST /api/reports": FULL,
  "GET /api/notifications": FULL, "PUT /api/notifications/read-all": FULL, "PUT /api/notifications/:id/read": FULL, "DELETE /api/notifications/:id": FULL,
  "GET /api/blocks": FULL, "POST /api/blocks/:userId": FULL, "DELETE /api/blocks/:userId": FULL,
  "GET /api/users/:username": FULL,
  "GET /api/follows": FULL, "POST /api/follows/:userId": FULL, "DELETE /api/follows/:userId": FULL,
  "GET /api/events": FULL, "GET /api/events/:id": FULL,
  "POST /api/payments/start": FULL, "GET /api/payments/:id": FULL,
};
// Everything under /api/admin is ADMIN (checked by prefix, so a new admin
// route is covered automatically, but still must exist in the inventory).
const levelOf = (key) => ACCESS[key] || (key.split(" ")[1].startsWith("/api/admin/") ? ADMIN : undefined);
const inventory = [...new Set(app.routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path}`))];

// ── people and things ────────────────────────────────────────────────────────
const PW = "authz-test-password-1";
async function person(username, fields = {}) {
  const u = await one("INSERT INTO users (username, email, password_hash, email_verified, access_status) VALUES (?1, ?2, ?3, 1, ?4) RETURNING *",
    username, `${username}@example.com`, await hashPassword(PW), fields.access_status || "VIP");
  for (const [k, v] of Object.entries(fields)) if (k !== "access_status") await exec(`UPDATE users SET ${k} = ?1 WHERE id = ?2`, v, u.id);
  return u;
}
const login = async (email, route = "/api/auth/login") => {
  const r = await call("POST", route, { email, password: PW });
  assert.equal(r.status, 200, `${email} login: ${r.text}`);
  return r.body.token;
};
const img = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 90, g: 120, b: 200 } } }).webp().toBuffer();
async function uploadPhoto(token) {
  const f = new FormData();
  f.append("images", new Blob([await img(640, 480)], { type: "image/webp" }), "p");
  f.append("thumbs", new Blob([await img(300, 225)], { type: "image/webp" }), "t");
  const r = await call("POST", "/api/upload/multiple", f, token);
  assert.equal(r.status, 200, r.text);
  return r.body.urls;
}

const alice = await person("alice");
const bob = await person("bob");
const carol = await person("carol");
await person("wendy", { access_status: "WAITLIST" });
const sam = await person("sam", { is_banned: 1 });
const boss = await person("boss", { access_status: "ADMIN", is_admin: 1 });
const T = {
  alice: await login("alice@example.com"),
  bob: await login("bob@example.com"),
  carol: await login("carol@example.com"),
  wendy: await login("wendy@example.com"),
  bossMember: await login("boss@example.com"), // an admin's ordinary member login
  admin: await login("boss@example.com", "/api/auth/admin/login"),
};
// A suspended account can't sign in, so its token is made before suspending.
await exec("UPDATE users SET is_banned = 0 WHERE id = ?1", sam.id);
T.sam = await login("sam@example.com");
await exec("UPDATE users SET is_banned = 1 WHERE id = ?1", sam.id);

// alice's listing, carol asks about it, alice has a notification and a payment.
const photos = await uploadPhoto(T.alice);
const created = await call("POST", "/api/listings", { title: "Alice's Raiden costume", description: "Full costume, worn once, very good condition.", category: "outfit", is_for_sale: true, is_for_rent: false, price: 120, images: photos, delivery_method: "pickup" }, T.alice);
assert.equal(created.status, 201, created.text);
const L = created.body.id ?? created.body.listing?.id;
const conv = await call("POST", "/api/messages/conversations", { listing_id: L, body: "Hi, is it available?" }, T.carol);
assert.ok([200, 201].includes(conv.status), conv.text);
const C = conv.body.conversationId ?? conv.body.conversation_id ?? conv.body.id ?? conv.body.conversation?.id;
assert.ok(C, "conversation id: " + conv.text);
await call("POST", "/api/favorites", { listing_id: L }, T.alice);
const N = (await one("INSERT INTO notifications (user_id, type, message_en, message_ka, is_read) VALUES (?1, 'test', 'x', 'x', 0) RETURNING id", alice.id)).id;
const P = (await one("INSERT INTO payments (user_id, listing_id, product, amount, status) VALUES (?1, ?2, 'boost', 5, 'pending') RETURNING id", alice.id, L)).id;
const R = (await one("INSERT INTO reports (reporter_id, reported_user_id, reason, status) VALUES (?1, ?2, 'report_reason_scam', 'open') RETURNING id", carol.id, bob.id)).id;

// A real path for an endpoint, with ids of real things.
const fill = (p) => p
  .replace(":userId", String(alice.id)).replace(":listingId", String(L)).replace(":username", "alice")
  .replace(":code", "NOPE").replace("/*", "/uploads/x.webp")
  .replace(/\/api\/notifications\/:id/, `/api/notifications/${N}`)
  .replace(/\/api\/payments\/:id/, `/api/payments/${P}`)
  .replace(/\/api\/messages\/conversations\/:id/, `/api/messages/conversations/${C}`)
  .replace(/\/api\/admin\/reports\/:id/, `/api/admin/reports/${R}`)
  .replace(":id", String(L));
const snapshot = async () => ({
  listing: { ...(await one("SELECT title, price, status, is_active, is_featured, seller_id FROM listings WHERE id = ?1", L)) },
  messages: (await one("SELECT count(*) AS n FROM messages WHERE conversation_id = ?1", C)).n,
  note: { ...(await one("SELECT is_read FROM notifications WHERE id = ?1", N) || { gone: true }) },
  fav: (await one("SELECT count(*) AS n FROM favorites WHERE user_id = ?1 AND listing_id = ?2", alice.id, L)).n,
  alice: { ...(await one("SELECT username, bio, is_banned, access_status, is_admin, session_version FROM users WHERE id = ?1", alice.id)) },
  report: (await one("SELECT status FROM reports WHERE id = ?1", R)).status,
  adminLog: (await one("SELECT count(*) AS n FROM admin_action_log")).n,
  listings: (await one("SELECT count(*) AS n FROM listings")).n,
});
const BODY = { title: "Hacked", price: 1, status: "active", username: "hacked", bio: "hacked", reason: "x", note: "x", listing_id: L, body: "x", rating: 5 };
const REASON = "report_reason_scam";
const refused = (s) => s === 401 || s === 403 || s === 404;

await test("A1 every endpoint has a declared access rule (new endpoints must be added to ACCESS)", () => {
  const unknown = inventory.filter((k) => !levelOf(k));
  assert.deepEqual(unknown, [], "add these to ACCESS in tests/worker/authz.test.mjs");
  const stale = Object.keys(ACCESS).filter((k) => !inventory.includes(k));
  assert.deepEqual(stale, [], "ACCESS lists endpoints that no longer exist");
});

// For A2–A6: send each endpoint the wrong caller; collect what got through.
async function sweep(levels, token, ok) {
  const leaks = [];
  const before = await snapshot();
  for (const key of inventory.filter((k) => levels.includes(levelOf(k)))) {
    const [method, p] = key.split(" ");
    const r = await call(method, fill(p), method === "GET" ? undefined : BODY, token);
    if (!ok(r)) leaks.push(`${key} → ${r.status} ${r.text.slice(0, 80)}`);
  }
  assert.deepEqual(leaks, []);
  assert.deepEqual(await snapshot(), before, "refused requests must change nothing");
}

await test("A2 a visitor without a login is refused (401) by every session, full and admin endpoint", () =>
  sweep([SESSION, FULL, ADMIN], undefined, (r) => r.status === 401));

await test("A3 a forged, garbage or foreign-secret token is refused (401) everywhere it matters", async () => {
  const [h, , s] = T.alice.split(".");
  const forged = `${h}.${Buffer.from(JSON.stringify({ userId: bob.id, sv: 0, scope: "admin", exp: 9999999999 })).toString("base64url")}.${s}`;
  for (const tok of ["garbage", forged, T.alice + "x"]) await sweep([SESSION, FULL, ADMIN], tok, (r) => r.status === 401);
});

await test("A4 a waitlisted member is refused (403 waitlist_pending) by every full endpoint and by admin; can still read their own account", async () => {
  await sweep([FULL], T.wendy, (r) => r.status === 403 && r.body?.error === "waitlist_pending");
  await sweep([ADMIN], T.wendy, (r) => r.status === 403);
  const me = await call("GET", "/api/auth/me", undefined, T.wendy);
  assert.equal(me.status, 200);
  assert.equal(me.body.username, "wendy");
});

await test("A5 suspending a member ends their existing sessions (401 everywhere, also on their own account)", async () => {
  await sweep([SESSION, FULL, ADMIN], T.sam, (r) => r.status === 401);
});

await test("A5b a suspended member who still holds a valid session (e.g. from a reset link, open issue K3) is refused (403 account_suspended) by every full endpoint and by admin", async () => {
  // Undo the session-version bump the suspension made, as if the session had
  // been issued after the suspension.
  const sv = JSON.parse(Buffer.from(T.sam.split(".")[1], "base64url").toString()).sv;
  await exec("UPDATE users SET session_version = ?1 WHERE id = ?2", sv, sam.id);
  assert.equal((await one("SELECT is_banned FROM users WHERE id = ?1", sam.id)).is_banned, 1);
  await sweep([FULL], T.sam, (r) => r.status === 403 && r.body?.error === "account_suspended");
  await sweep([ADMIN], T.sam, (r) => r.status === 403);
});

await test("A6 members are refused by every admin endpoint (403), also an admin's ordinary member login; no admin action is logged", async () => {
  await sweep([ADMIN], T.alice, (r) => r.status === 403);
  await sweep([ADMIN], T.bossMember, (r) => r.status === 403);
});

await test("A7 an admin token stops working for admin routes the moment the account is no longer a full admin", async () => {
  assert.equal((await call("GET", "/api/admin/stats", undefined, T.admin)).status, 200);
  await exec("UPDATE users SET is_admin = 0 WHERE id = ?1", boss.id);
  try {
    await sweep([ADMIN], T.admin, (r) => refused(r.status));
  } finally {
    await exec("UPDATE users SET is_admin = 1 WHERE id = ?1", boss.id);
  }
});

// ── member A (alice) versus member B (bob) ───────────────────────────────────
async function bobCannot(method, p, body, check) {
  const before = await snapshot();
  const r = await call(method, p, body, T.bob);
  // 401/403/404 only: a 400 would mean the request was refused for its
  // content, which proves nothing about ownership (found by fault injection:
  // an incomplete edit hid a removed seller check).
  assert.ok(refused(r.status), `${method} ${p} by bob → ${r.status} ${r.text.slice(0, 120)}`);
  if (check) await check(r);
  assert.deepEqual(await snapshot(), before, `${method} ${p} by bob changed alice's data`);
}

await test("B1 bob can't edit, delete, sell or revive alice's listing", async () => {
  // A complete, valid edit: only ownership can refuse it (alice's own photos,
  // which are already on the listing, so no photo check applies).
  const edit = { title: "Bob was here", description: "Full costume, worn once, very good condition.", category: "outfit", is_for_sale: true, is_for_rent: false, price: 1, images: photos, delivery_method: "pickup" };
  await bobCannot("PATCH", `/api/listings/${L}`, edit);
  const own = await call("PATCH", `/api/listings/${L}`, { ...edit, title: "Alice's Raiden costume", price: 120 }, T.alice);
  assert.equal(own.status, 200, "the same edit is valid for the seller: " + own.text);
  await bobCannot("PATCH", `/api/listings/${L}/sold`);
  await bobCannot("DELETE", `/api/listings/${L}`);
  await call("PATCH", `/api/listings/${L}/sold`, undefined, T.alice);
  await bobCannot("PATCH", `/api/listings/${L}/available`);
  assert.equal((await call("PATCH", `/api/listings/${L}/available`, undefined, T.alice)).status, 200, "alice herself can");
});

await test("B2 bob can't see who wrote to alice about her listing", async () => {
  const r = await call("GET", `/api/listings/${L}/buyers`, undefined, T.bob);
  assert.ok(refused(r.status) || (r.status === 200 && !r.text.includes("carol")), `${r.status} ${r.text}`);
  const own = await call("GET", `/api/listings/${L}/buyers`, undefined, T.alice);
  assert.equal(own.status, 200);
  assert.ok(own.text.includes("carol"), "the seller does see carol");
});

await test("B3 bob can't read or write in alice and carol's conversation", async () => {
  await bobCannot("GET", `/api/messages/conversations/${C}`, undefined, (r) => assert.ok(!r.text.includes("is it available")));
  await bobCannot("POST", `/api/messages/conversations/${C}`, { body: "let me in" });
  const inbox = await call("GET", "/api/messages/conversations", undefined, T.bob);
  assert.equal(inbox.status, 200);
  assert.deepEqual(inbox.body, [], "bob's inbox is empty");
});

await test("B4 bob can't read, mark or delete alice's notification", async () => {
  await bobCannot("PUT", `/api/notifications/${N}/read`);
  await bobCannot("DELETE", `/api/notifications/${N}`);
  await call("PUT", "/api/notifications/read-all", undefined, T.bob);
  assert.equal((await one("SELECT is_read FROM notifications WHERE id = ?1", N)).is_read, 0, "read-all only touches bob's own");
  assert.ok(!(await call("GET", "/api/notifications", undefined, T.bob)).text.includes(`"id":${N},`));
});

await test("B5 bob can't see alice's payment", async () => {
  await bobCannot("GET", `/api/payments/${P}`);
});

await test("B6 bob's own-account routes never touch alice, even when he names her id", async () => {
  const before = await snapshot();
  await call("PATCH", "/api/auth/me", { id: alice.id, userId: alice.id, username: "bobby", bio: "bob's bio", is_admin: 1, access_status: "ADMIN" }, T.bob);
  await call("DELETE", `/api/favorites/${L}`, undefined, T.bob);
  await call("DELETE", "/api/auth/cover", undefined, T.bob);
  assert.deepEqual(await snapshot(), before, "alice unchanged");
  const b = await one("SELECT is_admin, access_status FROM users WHERE id = ?1", bob.id);
  assert.deepEqual({ ...b }, { is_admin: 0, access_status: "VIP" }, "bob can't make himself admin");
});

await test("B7 bob can't publish with alice's uploaded photos, and can't set the seller, featured or status fields", async () => {
  // A photo alice uploaded but has not used yet: only the uploader may publish it.
  const aliceUnused = await uploadPhoto(T.alice);
  const stolen = await call("POST", "/api/listings", { title: "Bob's stolen photos", description: "Full costume, worn once, very good condition.", category: "outfit", is_for_sale: true, is_for_rent: false, price: 50, images: aliceUnused, delivery_method: "pickup" }, T.bob);
  assert.equal(stolen.status, 400, stolen.text);
  assert.match(stolen.body.error, /could not be found/, "refused because the photo isn't bob's");
  const reused = await call("POST", "/api/listings", { title: "Bob's reused photos", description: "Full costume, worn once, very good condition.", category: "outfit", is_for_sale: true, is_for_rent: false, price: 50, images: photos, delivery_method: "pickup" }, T.bob);
  assert.equal(reused.status, 400, reused.text);
  const own = await uploadPhoto(T.bob);
  const r = await call("POST", "/api/listings", { title: "Bob's own wig listing", description: "Long silver wig, heat resistant, used twice.", category: "wig", is_for_sale: true, is_for_rent: false, price: 30, images: own, delivery_method: "pickup", seller_id: alice.id, is_featured: 1, views: 999, status: "sold" }, T.bob);
  assert.equal(r.status, 201, r.text);
  const id = r.body.id ?? r.body.listing?.id;
  const row = await one("SELECT seller_id, is_featured, views, status FROM listings WHERE id = ?1", id);
  assert.deepEqual({ ...row }, { seller_id: bob.id, is_featured: 0, views: 0, status: "active" });
});

await test("B8 a listing hidden by moderation: bob gets 404, the seller still sees it", async () => {
  await exec("UPDATE listings SET is_flagged = 1 WHERE id = ?1", L);
  try {
    assert.equal((await call("GET", `/api/listings/${L}`, undefined, T.bob)).status, 404);
    assert.equal((await call("GET", `/api/listings/${L}`, undefined, T.alice)).status, 200);
  } finally {
    await exec("UPDATE listings SET is_flagged = 0 WHERE id = ?1", L);
  }
});

await test("B9 bob can't review alice without a conversation with her, and can't report on someone's behalf", async () => {
  const rv = await call("POST", "/api/reviews", { listing_id: L, rating: 1, comment: "bad", review_type: "seller" }, T.bob);
  assert.ok(rv.status >= 400 && rv.status < 500, `${rv.status} ${rv.text}`);
  assert.equal((await one("SELECT count(*) AS n FROM reviews")).n, 0);
  const rp = await call("POST", "/api/reports", { reported_user_id: alice.id, reason: REASON, reporter_id: carol.id }, T.bob);
  if (rp.status < 300) assert.equal((await one("SELECT reporter_id FROM reports ORDER BY id DESC LIMIT 1")).reporter_id, bob.id, "the reporter is always the caller");
});

await proxy.dispose();
const passed = results.filter(Boolean).length;
console.log(`\nAuthorization tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
