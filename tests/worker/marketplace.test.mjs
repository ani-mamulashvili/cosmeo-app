// Marketplace (Phase 3): uploads, listings, favorites — the REAL Worker app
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
const { imageInfo } = await imp("worker/lib/imageInfo.js");

const app = createApp();
const SECRET = "test-only-jwt-secret-0123456789abcdef-xyz";
const baseEnv = () => ({ DB, MEDIA, JWT_SECRET: SECRET, CLIENT_URL: "https://www.cosmeo.shop", PUBLIC_LAUNCH: "false" });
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
const rows = async (sql, ...b) => (await DB.prepare(sql).bind(...b).all()).results;
const exec = (sql, ...b) => DB.prepare(sql).bind(...b).run();
async function resetDb() {
  for (const t of ["follows", "blocks", "admin_action_log", "admin_auth_log", "message_attachments", "messages", "reports", "reviews", "favorites", "listing_images", "conversations", "listings", "notifications", "auth_tokens", "account_deletion_log", "waitlist", "invite_codes", "app_settings", "rate_limits", "users"]) await exec(`DELETE FROM ${t}`);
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
async function pairForm({ fullW = 800, fullH = 600, thumbW = 300, thumbH = 225, fmt = "webp" } = {}) {
  const f = new FormData();
  const type = fmt === "jpeg" ? "image/jpeg" : "image/webp";
  f.append("image", fileOf(await img(fullW, fullH, fmt), type), "photo");
  f.append("thumb", fileOf(await img(thumbW, thumbH, fmt), type), "thumb");
  return f;
}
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

// ═══ Image header parsing ════════════════════════════════════════════════════
await test("I1", "imageInfo: WebP lossy / lossless / with alpha (VP8X), JPEG baseline + progressive → correct type and size; PNG / garbage / truncated → null", async () => {
  for (const [fmt, opts, type] of [["webp", {}, "image/webp"], ["webp", { lossless: true }, "image/webp"], ["webp", { alpha: true }, "image/webp"], ["jpeg", {}, "image/jpeg"], ["jpeg", { progressive: true }, "image/jpeg"]]) {
    const info = imageInfo(await img(1234, 567, fmt, opts));
    assert.deepEqual(info, { type, width: 1234, height: 567 }, JSON.stringify({ fmt, opts }));
  }
  assert.equal(imageInfo(await img(100, 100, "png")), null);
  assert.equal(imageInfo(new TextEncoder().encode("<html>not an image</html>")), null);
  assert.equal(imageInfo((await img(100, 100, "jpeg")).subarray(0, 20)), null);
  assert.equal(imageInfo(new Uint8Array(0)), null);
});

// ═══ Uploads ═════════════════════════════════════════════════════════════════
await test("U1", "single photo upload (chat): valid WebP pair → url + thumbUrl; both in R2 with type + uploader metadata; served by /api/media; JPEG pair also accepted", async () => {
  await resetDb(); const a = await userWithToken("alice");
  const r = await call("POST", "/api/upload/chat-image", await pairForm(), a.token);
  assert.equal(r.status, 200, r.text);
  assert.match(r.body.url, /^\/api\/media\/\d{13}-[0-9a-f]{24}\.webp$/);
  assert.equal(r.body.thumbUrl, r.body.url.replace("/api/media/", "/api/media/thumb-"));
  const head = await MEDIA.head(r.body.url.replace("/api/media/", ""));
  assert.equal(head.httpMetadata.contentType, "image/webp"); assert.equal(head.customMetadata.uploaderId, String(a.id));
  const served = await call("GET", r.body.thumbUrl);
  assert.equal(served.status, 200); assert.equal(served.headers.get("Content-Type"), "image/webp");
  const j = await call("POST", "/api/upload/chat-image", await pairForm({ fmt: "jpeg" }), a.token);
  assert.equal(j.status, 200, j.text); assert.match(j.body.url, /\.jpg$/);
  assert.equal((await MEDIA.head(j.body.url.replace("/api/media/", ""))).customMetadata.purpose, "chat");
});
await test("U2", "upload refusals: no login 401; WAITLIST 403; missing thumb, PNG bytes, disguised HTML, mismatched formats, too-wide full/thumb, too many bytes → 400; nothing stored", async () => {
  await resetDb(); const a = await userWithToken("alice");
  const w = await userWithToken("waiter", { access_status: "WAITLIST" });
  assert.equal((await call("POST", "/api/upload/chat-image", await pairForm())).status, 401);
  assert.equal((await call("POST", "/api/upload/chat-image", await pairForm(), w.token)).status, 403);
  const bad = async (build) => { const f = new FormData(); await build(f); return call("POST", "/api/upload/chat-image", f, a.token); };
  const cases = [
    ["missing thumb", async (f) => f.append("image", fileOf(await img(400, 300)))],
    ["PNG bytes", async (f) => { f.append("image", fileOf(await img(400, 300, "png"))); f.append("thumb", fileOf(await img(100, 75, "png"))); }],
    ["HTML disguised as webp", async (f) => { f.append("image", fileOf(new TextEncoder().encode("<script>alert(1)</script>"))); f.append("thumb", fileOf(await img(100, 75))); }],
    ["webp full + jpeg thumb", async (f) => { f.append("image", fileOf(await img(400, 300))); f.append("thumb", fileOf(await img(100, 75, "jpeg"), "image/jpeg")); }],
    ["full too wide", async (f) => { f.append("image", fileOf(await img(1601, 300))); f.append("thumb", fileOf(await img(100, 75))); }],
    ["full too tall", async (f) => { f.append("image", fileOf(await img(800, 4801))); f.append("thumb", fileOf(await img(100, 75))); }],
    ["thumb too wide", async (f) => { f.append("image", fileOf(await img(800, 300))); f.append("thumb", fileOf(await img(601, 75))); }],
    ["thumb too large in bytes", async (f) => { f.append("image", fileOf(await img(800, 300))); f.append("thumb", fileOf(new Uint8Array(1024 * 1024 + 1))); }],
  ];
  for (const [label, build] of cases) { const r = await bad(build); assert.equal(r.status, 400, label + ": " + r.text); }
  assert.equal((await MEDIA.list()).objects.length, 0, "nothing stored");
});
await test("U3", "multiple: 2 pairs → 2 urls in order; 6 → 400; images/thumbs count mismatch → 400; one bad pair → 400 and NOTHING stored", async () => {
  await resetDb(); const a = await userWithToken("alice");
  const urls = await uploadPhotos(a.token, 2);
  assert.equal(urls.length, 2); assert.notEqual(urls[0], urls[1]);
  const six = new FormData(); for (let i = 0; i < 6; i++) { six.append("images", fileOf(await img(100, 100))); six.append("thumbs", fileOf(await img(50, 50))); }
  assert.match((await call("POST", "/api/upload/multiple", six, a.token)).body.error, /Maximum 5/);
  const mism = new FormData(); mism.append("images", fileOf(await img(100, 100))); mism.append("images", fileOf(await img(100, 100))); mism.append("thumbs", fileOf(await img(50, 50)));
  assert.equal((await call("POST", "/api/upload/multiple", mism, a.token)).status, 400);
  const before = (await MEDIA.list()).objects.length;
  const mixed = new FormData();
  mixed.append("images", fileOf(await img(100, 100))); mixed.append("thumbs", fileOf(await img(50, 50)));
  mixed.append("images", fileOf(await img(100, 100, "png"))); mixed.append("thumbs", fileOf(await img(50, 50)));
  assert.equal((await call("POST", "/api/upload/multiple", mixed, a.token)).status, 400);
  assert.equal((await MEDIA.list()).objects.length, before, "first (valid) pair was not stored either");
});
await test("U5", "listing photos go through the automatic picture check (full size AND small version); one refused photo stops the whole upload, nothing stored", async () => {
  await resetDb();
  const u = await userWithToken("checker");
  const sizes = [];
  const AI = { run: async (_m, input) => { sizes.push(input.image.length); return { response: sizes.length === 2 ? "UNSAFE" : "SAFE" }; } };
  const f = new FormData();
  for (let i = 0; i < 3; i++) { f.append("images", fileOf(await img(800, 600)), "p"); f.append("thumbs", fileOf(await img(300, 225)), "t"); }
  const r = await call("POST", "/api/upload/multiple", f, u.token, { env: { ...baseEnv(), AI } });
  assert.equal(r.status, 400); assert.match(r.body.error, /can't be used on Cosmeo/);
  // 3 photos, checked two at a time (full + small each): the refusal is in the
  // first batch, so exactly photos 1 and 2 are checked (4 checks) and photo 3
  // never is. Exact, not "<= 4": fewer would mean a photo skipped its check.
  assert.equal(sizes.length, 4, "the first two photos (full + small) are checked, the third never is");
  assert.equal(new Set(sizes).size, 2, "both the full photo and its small version are checked");
  assert.equal((await MEDIA.list()).objects.length, 0, "nothing stored");
  const g = new FormData(); g.append("images", fileOf(await img(800, 600)), "p"); g.append("thumbs", fileOf(await img(300, 225)), "t");
  const ok = await call("POST", "/api/upload/multiple", g, u.token, { env: { ...baseEnv(), AI: { run: async () => ({ response: "SAFE" }) } } });
  assert.equal(ok.status, 200, ok.text);
});
await test("U4", "upload rate limit: 60 requests per hour per user → 61st 429 with Retry-After; other users unaffected", async () => {
  await resetDb(); const a = await userWithToken("alice"); const b = await userWithToken("bob");
  await exec("INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 60)", `upload:${a.id}`, Date.now());
  const r = await call("POST", "/api/upload/chat-image", await pairForm(), a.token);
  assert.equal(r.status, 429); assert.ok(Number(r.headers.get("Retry-After")) > 0);
  assert.equal((await call("POST", "/api/upload/chat-image", await pairForm(), b.token)).status, 200);
});

// ═══ Creating listings ═══════════════════════════════════════════════════════
await test("C1", "create: unverified email → 403 email_not_verified; valid sale listing → 201 with seller fields, ordered images, booleans; rental fields ignored for sales", async () => {
  await resetDb(); const a = await userWithToken("alice");
  const u = await userWithToken("unverified", { email_verified: 0 });
  assert.deepEqual((await call("POST", "/api/listings", validListing([]), u.token)).body, { error: "email_not_verified" });
  const urls = await uploadPhotos(a.token, 3);
  const r = await call("POST", "/api/listings", validListing(urls, { deposit_amount: 50, included_items: ["wig"], fandom: "Genshin" }), a.token);
  assert.equal(r.status, 201, r.text);
  const l = r.body;
  assert.deepEqual(l.images, urls); assert.equal(l.seller_username, "alice"); assert.equal(l.price, 120);
  assert.equal(l.is_for_sale, true); assert.equal(l.is_for_rent, false); assert.equal(l.is_active, true); assert.equal(l.is_featured, false);
  assert.equal(l.deposit_amount, null, "rental field not stored for a sale"); assert.deepEqual(l.included_items, []);
  assert.equal(l.status, "active"); assert.equal(l.fandom, "Genshin");
  assert.deepEqual((await rows("SELECT image_url, sort_order FROM listing_images WHERE listing_id = ?1 ORDER BY sort_order", l.id)).map((x) => x.image_url), urls);
});
await test("C2", "rental listing: required rental fields enforced with the old messages; valid rental stores deposit, duration, items", async () => {
  await resetDb(); const a = await userWithToken("alice"); const urls = await uploadPhotos(a.token, 1);
  const base = validListing(urls, { is_for_sale: false, is_for_rent: true, price: null, rent_price: 15, delivery_method: null });
  const cases = [
    [{ deposit_amount: null }, "Refundable security deposit is required for rental listings"],
    [{ deposit_amount: 40 }, "Rental duration is required for rental listings"],
    [{ deposit_amount: 40, rental_duration: "custom" }, "Please specify the custom rental duration"],
    [{ deposit_amount: 40, rental_duration: "1_week" }, "Please choose how the buyer gets the item: pickup, shipping, or both."],
  ];
  for (const [extra, msg] of cases) assert.equal((await call("POST", "/api/listings", { ...base, ...extra }, a.token)).body.error, msg);
  const ok = await call("POST", "/api/listings", { ...base, deposit_amount: 40, rental_duration: "1_week", delivery_method: "pickup", included_items: ["wig", "props"] }, a.token);
  assert.equal(ok.status, 201, ok.text);
  assert.equal(ok.body.is_for_rent, true); assert.equal(ok.body.deposit_amount, 40); assert.deepEqual(ok.body.included_items, ["wig", "props"]); assert.equal(ok.body.price, null);
});
await test("C2b", "handover: every listing needs pickup / shipping / both (sales too); stored; shipping filter", async () => {
  await resetDb(); const a = await userWithToken("alice"); const urls = await uploadPhotos(a.token, 3);
  const missing = await call("POST", "/api/listings", validListing([urls[0]], { delivery_method: undefined }), a.token);
  assert.equal(missing.status, 400); assert.match(missing.body.error, /pickup, shipping, or both/);
  assert.equal((await call("POST", "/api/listings", validListing([urls[0]], { delivery_method: "teleport" }), a.token)).status, 400);
  const ids = {};
  for (const [i, how] of ["pickup", "shipping", "both"].entries()) {
    const r = await call("POST", "/api/listings", validListing([urls[i]], { delivery_method: how, title: `Cosplay costume set number ${i + 1}` }), a.token);
    assert.equal(r.status, 201, r.text); assert.equal(r.body.delivery_method, how, "stored for a sale listing"); ids[how] = r.body.id;
  }
  const ships = await call("GET", "/api/listings?ships=1", undefined, a.token);
  assert.deepEqual(ships.body.map((l) => l.id).sort(), [ids.shipping, ids.both].sort());
  assert.equal((await call("GET", "/api/listings", undefined, a.token)).body.length, 3);
});
await test("E1", "edit: the seller changes text, price, handover and photos (reorder, replace); removed photo deleted from storage", async () => {
  await resetDb(); const a = await userWithToken("alice"); const [p1, p2, p3] = await uploadPhotos(a.token, 3);
  const created = await call("POST", "/api/listings", validListing([p1, p2]), a.token);
  assert.equal(created.status, 201, created.text);
  const id = created.body.id;
  const edit = await call("PATCH", `/api/listings/${id}`, validListing([p2, p3], { title: "Genshin Raiden cosplay set, size M", price: 95, delivery_method: "both" }), a.token);
  assert.equal(edit.status, 200, edit.text);
  assert.equal(edit.body.title, "Genshin Raiden cosplay set, size M"); assert.equal(edit.body.price, 95); assert.equal(edit.body.delivery_method, "both");
  assert.deepEqual(edit.body.images, [p2, p3], "new order, p2 is the cover");
  assert.equal(await MEDIA.head(p1.replace("/api/media/", "")), null, "removed photo deleted");
  assert.ok(await MEDIA.head(p2.replace("/api/media/", "")), "kept photo stays");
  // switching to rental only stores rental fields; switching back clears them
  const rent = await call("PATCH", `/api/listings/${id}`, validListing([p2, p3], { is_for_sale: false, price: null, is_for_rent: true, rent_price: 20, deposit_amount: 60, rental_duration: "1_week" }), a.token);
  assert.equal(rent.status, 200, rent.text); assert.equal(rent.body.rent_price, 20); assert.equal(rent.body.price, null);
  const sale = await call("PATCH", `/api/listings/${id}`, validListing([p2, p3]), a.token);
  assert.equal(sale.body.rent_price, null); assert.equal(sale.body.deposit_amount, null);
});
await test("E2", "edit refusals: someone else's listing, deleted listing, bad input, photo of another listing, the same photo twice, someone else's photo → nothing changed", async () => {
  await resetDb(); const a = await userWithToken("alice"); const b = await userWithToken("bob");
  const [p1, p2] = await uploadPhotos(a.token, 2); const [bp] = await uploadPhotos(b.token, 1);
  const id = (await call("POST", "/api/listings", validListing([p1]), a.token)).body.id;
  const other = (await call("POST", "/api/listings", validListing([p2], { title: "Second Raiden cosplay set" }), a.token)).body.id;
  const before = await one("SELECT title, price FROM listings WHERE id = ?1", id);
  assert.equal((await call("PATCH", `/api/listings/${id}`, validListing([p1], { price: 1 }), b.token)).status, 404, "not the seller");
  assert.equal((await call("PATCH", `/api/listings/abc`, validListing([p1]), a.token)).status, 404);
  for (const [body, msg] of [
    [validListing([p1], { title: "test" }), /descriptive title/],
    [validListing([p1, p2]), /already used by another listing/],
    [validListing([p1, p1]), /same photo/],
    [validListing([p1, bp]), /could not be found/],
    [validListing([], {}), /At least one image/],
  ]) { const r = await call("PATCH", `/api/listings/${id}`, body, a.token); assert.equal(r.status, 400, r.text); assert.match(r.body.error, msg); }
  assert.deepEqual(await one("SELECT title, price FROM listings WHERE id = ?1", id), before, "nothing changed");
  assert.deepEqual((await rows("SELECT image_url FROM listing_images WHERE listing_id = ?1", id)).map((r) => r.image_url), [p1]);
  assert.equal((await call("DELETE", `/api/listings/${other}`, undefined, a.token)).status, 200);
  assert.equal((await call("PATCH", `/api/listings/${other}`, validListing([p1]), a.token)).status, 404, "deleted listing");
});
await test("E3", "edit safety net: if the photo count is wrong at the end, the whole edit is rolled back", async () => {
  await resetDb(); const a = await userWithToken("alice"); const [p1] = await uploadPhotos(a.token, 1);
  const id = (await call("POST", "/api/listings", validListing([p1]), a.token)).body.id;
  let failed = false;
  try {
    await DB.batch([
      DB.prepare("UPDATE listings SET title = 'changed' WHERE id = ?1").bind(id),
      DB.prepare("SELECT CASE WHEN 1 <> 2 THEN abs(-9223372036854775808) ELSE 0 END"),
    ]);
  } catch (err) { failed = /overflow/i.test(String(err.message)); }
  assert.ok(failed, "the guard raises an integer overflow");
  assert.notEqual((await one("SELECT title FROM listings WHERE id = ?1", id)).title, "changed", "the update was rolled back");
});
await test("C3", "validation: placeholder title, short description, bad category, neither sale nor rent, no price, no images, >5 images, unknown included item, huge text → 400; nothing created", async () => {
  await resetDb(); const a = await userWithToken("alice"); const urls = await uploadPhotos(a.token, 1);
  const cases = [
    [{ title: "test" }, /descriptive title/],
    [{ description: "short" }, /at least 10/],
    [{ category: "spaceship" }, /valid category/],
    [{ is_for_sale: false }, /for sale or for rent/],
    [{ price: null }, /Sale price required/],
    [{ price: -5 }, /greater than 0/],
    [{ images: [] }, /At least one image/],
    [{ images: [1, 2, 3, 4, 5, 6].map((i) => `/api/media/${i}.webp`) }, /Maximum 5/],
    [{ is_for_rent: true, rent_price: 5, deposit_amount: 5, rental_duration: "1_day", delivery_method: "both", included_items: ["spaceship"] }, /./],
    [{ description: "x".repeat(5001) }, /5000/],
  ];
  for (const [extra, msg] of cases) {
    const r = await call("POST", "/api/listings", validListing(urls, extra), a.token);
    assert.equal(r.status, 400, JSON.stringify(extra).slice(0, 80)); assert.match(r.body.error, msg);
  }
  assert.equal((await one("SELECT count(*) AS n FROM listings")).n, 0);
});
// P17 / N5 (owner's decision 11 Dec 2026): prices have at most two decimals
// (lari and tetri). 12.5 is kept exactly; 12.555 or 0.001 is refused for the
// sale price, the rent price and the deposit, on create and on edit.
await test("C3P", "prices: up to 2 decimals are kept exactly; 3 or more → 400 (sale, rent, deposit; create and edit)", async () => {
  await resetDb(); const a = await userWithToken("alice"); const urls = await uploadPhotos(a.token, 2);
  const rent = { is_for_rent: true, rent_price: 5, deposit_amount: 20, rental_duration: "1_day" };
  for (const extra of [{ price: 12.555 }, { price: 0.001 }, { ...rent, rent_price: 7.125 }, { ...rent, deposit_amount: 20.001 }]) {
    const r = await call("POST", "/api/listings", validListing([urls[0]], extra), a.token);
    assert.equal(r.status, 400, JSON.stringify(extra)); assert.match(r.body.error, /at most 2 decimal/);
  }
  assert.equal((await one("SELECT count(*) AS n FROM listings")).n, 0);
  const ok = await call("POST", "/api/listings", validListing([urls[0]], { price: 12.5, ...rent, rent_price: 7.25 }), a.token);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const id = ok.body.id ?? ok.body.listing?.id;
  const got = (await call("GET", `/api/listings/${id}`, undefined, a.token)).body;
  assert.equal(Number(got.price), 12.5); assert.equal(Number(got.rent_price), 7.25);
  const edit = await call("PATCH", `/api/listings/${id}`, validListing([urls[1]], { price: 9.999 }), a.token);
  assert.equal(edit.status, 400); assert.match(edit.body.error, /at most 2 decimal/);
});
await test("C4", "SECURITY: photos must be the seller's own fresh uploads — another user's photo, a missing key, a non-media URL, a thumb key, a duplicate, or a photo already used → 400", async () => {
  await resetDb(); const a = await userWithToken("alice"); const b = await userWithToken("bob");
  const [mine, mine2] = await uploadPhotos(a.token, 2);
  const [bobs] = await uploadPhotos(b.token, 1);
  const cases = [
    [[bobs], /could not be found/],
    [["/api/media/1700000000000-aaaaaaaaaaaaaaaaaaaaaaaa.webp"], /could not be found/],
    [["https://evil.example.com/x.webp"], /upload at least one photo/],
    [["/uploads/legacy.webp"], /upload at least one photo/],
    [[mine.replace("/api/media/", "/api/media/thumb-")], /upload at least one photo/],
    [[mine, mine], /added twice/],
  ];
  for (const [images, msg] of cases) { const r = await call("POST", "/api/listings", validListing(images), a.token); assert.equal(r.status, 400, images.join()); assert.match(r.body.error, msg); }
  assert.equal((await call("POST", "/api/listings", validListing([mine]), a.token)).status, 201);
  const reuse = await call("POST", "/api/listings", validListing([mine, mine2]), a.token);
  assert.equal(reuse.status, 400); assert.match(reuse.body.error, /already used/);
  assert.ok(await MEDIA.head(bobs.replace("/api/media/", "")), "bob's photo untouched");
});
await test("C5", "beta limit: 3 active listings per user (sold ones don't count); parallel creates can't exceed it; ADMIN exempt", async () => {
  await resetDb(); const a = await userWithToken("alice");
  for (let i = 0; i < 2; i++) assert.equal((await call("POST", "/api/listings", validListing(await uploadPhotos(a.token, 1)), a.token)).status, 201);
  const p = await Promise.all([0, 1, 2].map(async () => call("POST", "/api/listings", validListing(await uploadPhotos(a.token, 1)), a.token)));
  assert.deepEqual(p.map((r) => r.status).sort(), [201, 403, 403], "only one of three parallel creates succeeds");
  assert.equal((await one("SELECT count(*) AS n FROM listings WHERE seller_id = ?1 AND is_active = 1", a.id)).n, 3);
  assert.deepEqual((await call("POST", "/api/listings", validListing(await uploadPhotos(a.token, 1)), a.token)).body, { error: "listing_limit_reached" });
  const anyId = (await one("SELECT id FROM listings WHERE seller_id = ?1 LIMIT 1", a.id)).id;
  assert.equal((await call("PATCH", `/api/listings/${anyId}/sold`, undefined, a.token)).status, 200);
  assert.equal((await call("POST", "/api/listings", validListing(await uploadPhotos(a.token, 1)), a.token)).status, 201, "selling frees a slot");
  const adm = await userWithToken("boss", { access_status: "ADMIN", is_admin: 1 });
  for (let i = 0; i < 4; i++) assert.equal((await call("POST", "/api/listings", validListing(await uploadPhotos(adm.token, 1)), adm.token)).status, 201, "admin exempt");
});

// ═══ Browsing ════════════════════════════════════════════════════════════════
async function seedMarket() {
  const a = await userWithToken("alice"); const b = await userWithToken("bob"); const banned = await userWithToken("banned1");
  const mk = async (seller, title, extra = {}) => {
    const cols = { seller_id: seller.id, title, description: "desc of " + title, category: "outfit", is_for_sale: 1, price: 100, ...extra };
    const k = Object.keys(cols);
    return (await one(`INSERT INTO listings (${k.join(",")}) VALUES (${k.map((_, i) => "?" + (i + 1)).join(",")}) RETURNING id`, ...Object.values(cols))).id;
  };
  const ids = {
    cape: await mk(a, "Red Cape", { created_at: "2026-01-01T00:00:00.000Z" }),
    wig: await mk(b, "Blue Wig 100%", { category: "wig", is_for_sale: 0, is_for_rent: 1, price: null, rent_price: 10, created_at: "2026-01-02T00:00:00.000Z", fandom: "Naruto" }),
    cheap: await mk(a, "Cheap Sword", { category: "prop", price: 20, created_at: "2026-01-03T00:00:00.000Z" }),
    featured: await mk(b, "Featured Armor", { is_featured: 1, created_at: "2025-12-01T00:00:00.000Z" }),
    sold: await mk(a, "Sold Hat", { status: "sold", is_active: 0 }),
    deleted: await mk(a, "Deleted Coat", { status: "deleted", is_active: 0 }),
    bannedOne: await mk(banned, "Banned Seller Item"),
  };
  await exec("UPDATE users SET is_banned = 1 WHERE id = ?1", banned.id);
  return { a, b, banned, ids };
}
await test("B1", "list: only active listings of visible sellers; featured first then newest; filters (rentals/sale/under50/category); search incl. literal wildcards; limit/offset", async () => {
  await resetDb(); const { a, ids } = await seedMarket();
  const r = await call("GET", "/api/listings", undefined, a.token);
  assert.deepEqual(r.body.map((l) => l.id), [ids.featured, ids.cheap, ids.wig, ids.cape]);
  const l0 = r.body[0];
  for (const k of ["is_featured", "is_for_sale", "is_for_rent", "is_active", "seller_is_verified"]) assert.equal(typeof l0[k], "boolean", k);
  assert.deepEqual(l0.images, []); assert.equal(l0.favorited_count, 0);
  assert.deepEqual((await call("GET", "/api/listings?filter=rentals", undefined, a.token)).body.map((l) => l.id), [ids.wig]);
  assert.deepEqual((await call("GET", "/api/listings?filter=under50", undefined, a.token)).body.map((l) => l.id), [ids.cheap]);
  assert.deepEqual((await call("GET", "/api/listings?category=wig", undefined, a.token)).body.map((l) => l.id), [ids.wig]);
  assert.deepEqual((await call("GET", "/api/listings?search=naruto", undefined, a.token)).body.map((l) => l.id), [ids.wig], "fandom search, case-insensitive");
  assert.deepEqual((await call("GET", "/api/listings?search=100%25", undefined, a.token)).body.map((l) => l.id), [ids.wig], "% literal");
  assert.deepEqual((await call("GET", "/api/listings?search=%25", undefined, a.token)).body.map((l) => l.id), [ids.wig]);
  assert.deepEqual((await call("GET", "/api/listings?limit=2&offset=1", undefined, a.token)).body.map((l) => l.id), [ids.cheap, ids.wig]);
  assert.equal((await call("GET", "/api/listings?limit=99999", undefined, a.token)).status, 200);
});
// N1 (docs/BUG_LIST_2026-12-06.md): D1 refuses LIKE patterns over 50 bytes and
// a Georgian letter is 3 bytes, so a normal two-word Georgian search failed (500).
await test("B1b", "search: long Georgian and long English searches work; case-insensitive; % and _ literal; title, fandom and description", async () => {
  await resetDb(); const { a, ids } = await seedMarket();
  const geo = (await one(
    `INSERT INTO listings (seller_id, title, description, category, is_for_sale, price)
     VALUES (?1, 'ჯენშინის რაიდენ შოგუნის სრული კოსტიუმი', 'ძალიან კარგ მდგომარეობაში, ერთხელ ჩაცმული', 'outfit', 1, 250) RETURNING id`, a.id)).id;
  const search = (q) => call("GET", "/api/listings?search=" + encodeURIComponent(q), undefined, a.token);
  const ok = async (q, expected, msg) => {
    const r = await search(q);
    assert.equal(r.status, 200, `${msg}: status`);
    assert.deepEqual(r.body.map((l) => l.id), expected, msg);
  };
  await ok("რაიდენ შოგუნის სრული", [geo], "20 Georgian letters (58 bytes) in the title");
  await ok("კარგ მდგომარეობაში, ერთხელ", [geo], "Georgian words in the description");
  await ok("რაიდენ შოგუნის სრული კოსტიუმი და პარიკი ერთად", [], "long Georgian search with no match");
  await ok("a".repeat(100), [], "100 letters (the longest search kept)");
  await ok("NARUTO", [ids.wig], "fandom, upper case");
  await ok("blue WIG 100%", [ids.wig], "title, mixed case, % literal");
  await ok("desc of red", [ids.cape], "description");
  await ok("_", [], "_ is a plain character");
  await ok("Sold Hat", [], "sold listings stay out of search");
  await ok("Banned Seller", [], "suspended sellers stay out of search");
});
await test("B2", "me (all but deleted), user/:id (banned seller hidden from others, visible to self); WAITLIST and anonymous refused by the gate", async () => {
  await resetDb(); const { a, banned, ids } = await seedMarket();
  assert.deepEqual((await call("GET", "/api/listings/me", undefined, a.token)).body.map((l) => l.id).sort((x, y) => x - y), [ids.cape, ids.cheap, ids.sold].sort((x, y) => x - y));
  assert.deepEqual((await call("GET", `/api/listings/user/${banned.id}`, undefined, a.token)).body, []);
  const bannedTok = await (async () => { const sv = (await one("SELECT session_version FROM users WHERE id = ?1", banned.id)).session_version; const { sign } = await import(pathToFileURL(req.resolve("hono/jwt")).href); const now = Math.floor(Date.now() / 1000); return sign({ userId: banned.id, sv, scope: "user", iat: now, exp: now + 600 }, SECRET, "HS256"); })();
  assert.equal((await call("GET", "/api/listings/me", undefined, bannedTok)).status, 403, "banned users are stopped by the gate");
  const w = await userWithToken("waiter", { access_status: "WAITLIST" });
  assert.deepEqual((await call("GET", "/api/listings", undefined, w.token)).body, { error: "waitlist_pending" });
  assert.equal((await call("GET", "/api/listings")).status, 401);
  assert.equal((await call("GET", "/api/listings", undefined, w.token, { env: { ...baseEnv(), PUBLIC_LAUNCH: "true" } })).status, 200, "public launch opens browsing");
});
await test("B3", "detail: seller fields, is_favorited, views counted; sold visible; deleted / banned seller / bad id → 404", async () => {
  await resetDb(); const { a, b, ids } = await seedMarket();
  await exec("INSERT INTO favorites (user_id, listing_id) VALUES (?1, ?2)", a.id, ids.wig);
  const d = await call("GET", `/api/listings/${ids.wig}`, undefined, a.token);
  assert.equal(d.status, 200); assert.equal(d.body.is_favorited, true); assert.equal(d.body.seller_username, "bob"); assert.equal(d.body.seller_is_banned, false);
  assert.equal(d.body.seller_deleted_at, undefined);
  assert.equal((await call("GET", `/api/listings/${ids.wig}`, undefined, b.token)).body.is_favorited, false);
  assert.equal((await one("SELECT views FROM listings WHERE id = ?1", ids.wig)).views, 1, "the seller's own visit is not counted");
  assert.equal((await call("GET", `/api/listings/${ids.sold}`, undefined, b.token)).status, 200);
  for (const id of [ids.deleted, ids.bannedOne, 999999, "abc", "0"]) assert.equal((await call("GET", `/api/listings/${id}`, undefined, a.token)).status, 404, String(id));
});
await test("B3b", "SEC-13 detail: a switched-off or flagged listing opens only for its seller (and an admin session), never for others by link; sold stays public", async () => {
  await resetDb(); const { a, b, ids } = await seedMarket();
  await exec("UPDATE listings SET is_active = 0 WHERE id = ?1", ids.cape); // switched off by alice
  await exec("UPDATE listings SET is_flagged = 1 WHERE id = ?1", ids.cheap); // flagged by moderators
  await exec("UPDATE listings SET is_flagged = 1 WHERE id = ?1", ids.sold); // sold but flagged
  for (const id of [ids.cape, ids.cheap, ids.sold]) {
    const other = await call("GET", `/api/listings/${id}`, undefined, b.token);
    assert.equal(other.status, 404, `hidden from others: ${id}`); assert.doesNotMatch(other.text, /Cape|Sword|Hat/);
    assert.equal((await call("GET", `/api/listings/${id}`, undefined, a.token)).status, 200, `the seller still sees ${id}`);
  }
  const views = (await one("SELECT views FROM listings WHERE id = ?1", ids.cape)).views;
  assert.equal(views, 0, "a refused look is not counted as a view (and neither is the seller's own look)");
  const admin = await newUser({ username: "boss", email: "boss@example.com", password_hash: await hashPassword("admin-strong-pw-42"), email_verified: 1, is_admin: 1, access_status: "ADMIN" });
  const adminTok = (await call("POST", "/api/auth/admin/login", { email: "boss@example.com", password: "admin-strong-pw-42" })).body.token;
  assert.ok(admin.id && adminTok);
  assert.equal((await call("GET", `/api/listings/${ids.cheap}`, undefined, adminTok)).status, 200, "admin session can open a flagged listing");
  const userScopeTok = (await call("POST", "/api/auth/login", { email: "boss@example.com", password: "admin-strong-pw-42" })).body.token;
  assert.equal((await call("GET", `/api/listings/${ids.cheap}`, undefined, userScopeTok)).status, 404, "…but not the same person's ordinary session");
  await exec("UPDATE listings SET is_flagged = 0 WHERE id = ?1", ids.sold);
  assert.equal((await call("GET", `/api/listings/${ids.sold}`, undefined, b.token)).status, 200, "sold (not flagged) stays visible");
});

// ═══ Seller actions ══════════════════════════════════════════════════════════
await test("S1", "seller delete: soft delete, image rows and R2 files (+thumbs) removed; someone else's listing → 404 untouched; twice → 404", async () => {
  await resetDb(); const a = await userWithToken("alice"); const b = await userWithToken("bob");
  const urls = await uploadPhotos(a.token, 2);
  const id = (await call("POST", "/api/listings", validListing(urls), a.token)).body.id;
  assert.equal((await call("DELETE", `/api/listings/${id}`, undefined, b.token)).status, 404);
  assert.equal((await one("SELECT status FROM listings WHERE id = ?1", id)).status, "active");
  assert.deepEqual((await call("DELETE", `/api/listings/${id}`, undefined, a.token)).body, { success: true });
  assert.deepEqual(await one("SELECT status, is_active FROM listings WHERE id = ?1", id), { status: "deleted", is_active: 0 });
  assert.equal((await one("SELECT count(*) AS n FROM listing_images WHERE listing_id = ?1", id)).n, 0);
  for (const u of urls) { const k = u.replace("/api/media/", ""); assert.equal(await MEDIA.head(k), null); assert.equal(await MEDIA.head("thumb-" + k), null); }
  assert.equal((await call("DELETE", `/api/listings/${id}`, undefined, a.token)).status, 404);
});
await test("S2", "sold / available: only live unflagged listings can be sold; only sold ones revived; revival respects the limit; others' listings → 404", async () => {
  await resetDb(); const { a, b, ids } = await seedMarket();
  assert.equal((await call("PATCH", `/api/listings/${ids.cape}/sold`, undefined, b.token)).status, 404);
  assert.deepEqual((await call("PATCH", `/api/listings/${ids.cape}/sold`, undefined, a.token)).body, { success: true, status: "sold" });
  assert.ok((await one("SELECT sold_at FROM listings WHERE id = ?1", ids.cape)).sold_at);
  assert.equal((await call("PATCH", `/api/listings/${ids.cape}/sold`, undefined, a.token)).status, 404, "already sold");
  assert.equal((await call("PATCH", `/api/listings/${ids.deleted}/available`, undefined, a.token)).status, 404, "deleted never revived");
  await exec("UPDATE listings SET is_flagged = 1 WHERE id = ?1", ids.cheap);
  const flagged = await call("PATCH", `/api/listings/${ids.cheap}/sold`, undefined, a.token);
  assert.equal(flagged.status, 409, "flagged can't be sold"); assert.match(flagged.body.error, /moderators/, "the seller is told why");
  assert.deepEqual((await call("PATCH", `/api/listings/${ids.cape}/available`, undefined, a.token)).body, { success: true, status: "active" });
  await exec("INSERT INTO listings (seller_id, title, description, category, is_for_sale, price) VALUES (?1, 'A', 'x', 'outfit', 1, 1), (?1, 'B', 'x', 'outfit', 1, 1)", a.id);
  assert.deepEqual((await call("PATCH", `/api/listings/${ids.sold}/available`, undefined, a.token)).body, { error: "listing_limit_reached" });
});
await test("S2b", "DB-3 sales count (worked out from the listings): +1 on sold, -1 on back-on-sale, refused attempts change nothing, deleting a sold listing keeps the sale; shown on the member page", async () => {
  await resetDb(); const { a, b, ids } = await seedMarket();
  // What members see on the member page (lib/db.js salesCountSql).
  const sales = async (username) => (await call("GET", `/api/users/${username}`, undefined, b.token)).body.sales_count;
  await call("PATCH", `/api/listings/${ids.cape}/sold`, undefined, a.token);
  assert.equal(await sales("alice"), 2, "Sold Hat (seeded, status only) + Red Cape");
  await call("PATCH", `/api/listings/${ids.cape}/sold`, undefined, a.token);
  await call("PATCH", `/api/listings/${ids.wig}/sold`, undefined, a.token); // not alice's
  assert.equal(await sales("alice"), 2, "refused attempts change nothing"); assert.equal(await sales("bob"), 0);
  await call("PATCH", `/api/listings/${ids.cape}/available`, undefined, a.token);
  assert.equal(await sales("alice"), 1, "back on sale: no longer a sale");
  await call("PATCH", `/api/listings/${ids.cheap}/sold`, undefined, a.token);
  await call("DELETE", `/api/listings/${ids.cheap}`, undefined, a.token);
  await call("PATCH", `/api/listings/${ids.wig}/sold`, undefined, b.token);
  assert.equal(await sales("alice"), 1 + 1, "a deleted sold listing still counts (the sale happened)");
  assert.equal(await sales("bob"), 1);
  assert.equal((await call("GET", "/api/auth/me", undefined, a.token)).body.sales_count, 2, "the same number on the seller's own profile");
});
await test("S3", "buyers: only the seller sees who messaged about the listing", async () => {
  await resetDb(); const { a, b, ids } = await seedMarket();
  await exec("INSERT INTO conversations (listing_id, buyer_id, seller_id) VALUES (?1, ?2, ?3)", ids.cape, b.id, a.id);
  assert.deepEqual((await call("GET", `/api/listings/${ids.cape}/buyers`, undefined, a.token)).body.map((u) => u.username), ["bob"]);
  assert.equal((await call("GET", `/api/listings/${ids.cape}/buyers`, undefined, b.token)).status, 403);
  assert.equal((await call("GET", "/api/listings/abc/buyers", undefined, a.token)).status, 404);
});

await test("B4", "catalog filters: size (XS–2XL) and brand; unknown values are ignored", async () => {
  await resetDb();
  const s = await userWithToken("sizer");
  await exec("UPDATE users SET access_status = 'ADMIN' WHERE id = ?1", s.id); // no 3-listing limit for this test
  const mk = async (size, brand) => (await call("POST", "/api/listings", validListing(await uploadPhotos(s.token, 1), { size, brand }), s.token)).body.id;
  const a = await mk("M", "uwowo"); const b = await mk("L", "uwowo"); const c = await mk("M", "selfmade");
  const ids = async (q) => (await call("GET", `/api/listings${q}`, undefined, s.token)).body.map((l) => l.id).sort((x, y) => x - y);
  assert.deepEqual(await ids("?size=M"), [a, c].sort((x, y) => x - y));
  assert.deepEqual(await ids("?brand=uwowo"), [a, b].sort((x, y) => x - y));
  assert.deepEqual(await ids("?size=M&brand=uwowo"), [a]);
  assert.equal((await ids("?size=XXXL")).length, 3, "unknown size ignored");
  assert.equal((await ids("?brand=Robert'); DROP")).length, 3, "odd brand ignored");
  const d = await mk("2XL", "");
  assert.deepEqual(await ids("?size=2XL"), [d], "2XL works too");
});

await test("B5", "catalog filters: city (the listing's own, else the seller's) and max price, done on the server; paging with limit/offset", async () => {
  await resetDb();
  const s = await userWithToken("citymaker");
  await exec("UPDATE users SET access_status = 'ADMIN', location = 'Kutaisi' WHERE id = ?1", s.id); // no 3-listing limit; profile city Kutaisi
  const mk = async (extra) => (await call("POST", "/api/listings", validListing(await uploadPhotos(s.token, 1), extra), s.token)).body.id;
  const tbilisi = await mk({ location: "Tbilisi", price: 40 });
  const noCity = await mk({ location: "", price: 90 });
  const rent = await mk({ location: "tbilisi", is_for_sale: false, price: null, is_for_rent: true, rent_price: 20, deposit_amount: 50, rental_duration: "1_day" });
  const ids = async (q) => (await call("GET", `/api/listings${q}`, undefined, s.token)).body.map((l) => l.id).sort((x, y) => x - y);
  assert.deepEqual(await ids("?city=Tbilisi"), [tbilisi, rent].sort((x, y) => x - y), "the listing's own city wins over the seller's profile city; any letter case");
  assert.deepEqual(await ids("?city=Kutaisi"), [noCity], "a listing without a city falls back to the seller's");
  assert.deepEqual(await ids("?max_price=40"), [tbilisi, rent].sort((x, y) => x - y), "sale price, or the daily rent for rentals");
  assert.deepEqual(await ids("?city=Tbilisi&max_price=30"), [rent]);
  assert.equal((await ids("?max_price=abc")).length, 3, "odd max price ignored");
  assert.equal((await ids("?max_price=-5")).length, 3, "negative max price ignored");
  const page1 = await ids("?limit=2&offset=0"); const page2 = await ids("?limit=2&offset=2");
  assert.equal(page1.length, 2); assert.equal(page2.length, 1);
  assert.deepEqual([...page1, ...page2].sort((x, y) => x - y), [tbilisi, noCity, rent].sort((x, y) => x - y), "pages don't overlap or skip");
});

// ═══ Public member page (/u/:username) ══════════════════════════════════════
await test("P1", "member page: public fields only (never email, access, warnings, balance); listing count; is_me; any letter case; unknown / deleted / banned → 404", async () => {
  await resetDb(); const { a, b, banned } = await seedMarket();
  const r = await call("GET", "/api/users/alice", undefined, b.token);
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ["account_type", "active_listings", "avatar_url", "bio", "blocked_by_me", "buyer_rating", "buyer_review_count", "created_at", "followers", "following", "id", "is_me", "is_verified", "cover_url", "location", "rating", "review_count", "sales_count", "username"].sort());
  assert.equal(r.body.id, a.id); assert.equal(r.body.active_listings, 2, "cape + cheap; sold and deleted don't count");
  assert.equal(r.body.is_me, false); assert.equal(r.body.is_verified, false); assert.equal(r.body.blocked_by_me, false);
  assert.equal((await call("GET", "/api/users/ALICE", undefined, a.token)).body.is_me, true);
  assert.equal((await call("GET", "/api/users/nobody", undefined, a.token)).status, 404);
  assert.equal((await call("GET", `/api/users/${banned.username}`, undefined, a.token)).status, 404, "banned");
  await exec("UPDATE users SET deleted_at = '2026-01-01T00:00:00Z' WHERE id = ?1", b.id);
  assert.equal((await call("GET", "/api/users/bob", undefined, a.token)).status, 404, "deleted");
  assert.equal((await call("GET", "/api/users/" + "x".repeat(40), undefined, a.token)).status, 404);
  assert.equal((await call("GET", "/api/users/alice")).status, 401, "members only while the site is closed");
});

await test("P2", "member page: blocked_by_me only for the blocker; seller's listings for others = live + sold, never switched off or flagged", async () => {
  await resetDb(); const { a, b, ids } = await seedMarket();
  await call("POST", `/api/blocks/${b.id}`, undefined, a.token);
  assert.equal((await call("GET", "/api/users/bob", undefined, a.token)).body.blocked_by_me, true);
  assert.equal((await call("GET", "/api/users/alice", undefined, b.token)).body.blocked_by_me, false, "the blocked member is not told");
  await exec("UPDATE listings SET is_flagged = 1 WHERE id = ?1", ids.cheap);
  const hidden = await one("INSERT INTO listings (seller_id, title, description, category, is_for_sale, price, is_active) VALUES (?1, 'Paused', 'desc', 'outfit', 1, 5, 0) RETURNING id", a.id);
  const seen = (await call("GET", `/api/listings/user/${a.id}`, undefined, b.token)).body.map((l) => l.id).sort((x, y) => x - y);
  assert.deepEqual(seen, [ids.cape, ids.sold].sort((x, y) => x - y));
  const own = (await call("GET", `/api/listings/user/${a.id}`, undefined, a.token)).body.map((l) => l.id);
  assert.ok(own.includes(ids.cheap) && own.includes(hidden.id), "the seller still sees their own");
});

// ═══ Follow a member ═════════════════════════════════════════════════════════
await test("P3", "follow: follow / unfollow (repeats fine), count + 'following' on the member page, not yourself / unknown / in a block; blocking ends it", async () => {
  await resetDb(); const { a, b } = await seedMarket();
  assert.deepEqual((await call("POST", `/api/follows/${a.id}`, undefined, b.token)).body, { following: true });
  assert.equal((await call("POST", `/api/follows/${a.id}`, undefined, b.token)).status, 200, "twice is fine");
  const page = (await call("GET", "/api/users/alice", undefined, b.token)).body;
  assert.equal(page.followers, 1); assert.equal(page.following, true);
  assert.equal((await call("GET", "/api/users/alice", undefined, a.token)).body.following, false);
  assert.deepEqual((await call("GET", "/api/follows", undefined, b.token)).body.map((u) => u.username), ["alice"]);
  assert.equal((await call("POST", `/api/follows/${b.id}`, undefined, b.token)).status, 400, "not yourself");
  assert.equal((await call("POST", "/api/follows/999999", undefined, b.token)).status, 404);
  await call("POST", `/api/blocks/${b.id}`, undefined, a.token);
  assert.equal((await call("GET", "/api/users/alice", undefined, b.token)).body.followers, 0, "a block ends the follow");
  const refused = await call("POST", `/api/follows/${a.id}`, undefined, b.token);
  assert.equal(refused.status, 403); assert.match(refused.body.error, /can't follow/);
  await call("DELETE", `/api/blocks/${b.id}`, undefined, a.token);
  await call("POST", `/api/follows/${a.id}`, undefined, b.token);
  assert.deepEqual((await call("DELETE", `/api/follows/${a.id}`, undefined, b.token)).body, { following: false });
  assert.equal((await call("GET", "/api/users/alice", undefined, b.token)).body.followers, 0);
});

await test("P4", "new listing → each follower gets a notification with a link to it (in both languages); blocked or deleted followers don't; no followers → nothing", async () => {
  await resetDb();
  const s = await userWithToken("maker1"); const f1 = await userWithToken("fan1"); const f2 = await userWithToken("fan2"); const f3 = await userWithToken("fan3");
  for (const f of [f1, f2, f3]) await call("POST", `/api/follows/${s.id}`, undefined, f.token);
  await call("POST", `/api/blocks/${s.id}`, undefined, f2.token); // f2 blocks the seller (and stops following)
  await exec("INSERT INTO follows (follower_id, followed_id) VALUES (?1, ?2)", f2.id, s.id); // even if a follow row slipped through
  await exec("UPDATE users SET deleted_at = '2026-01-01T00:00:00Z' WHERE id = ?1", f3.id);
  const id = (await call("POST", "/api/listings", validListing(await uploadPhotos(s.token, 1), { title: "Hand-made Zhongli spear" }), s.token)).body.id;
  const notes = await rows("SELECT user_id, type, message_en, message_ka, link FROM notifications ORDER BY user_id");
  assert.equal(notes.length, 1, "only the active, unblocked follower");
  assert.equal(notes[0].user_id, f1.id); assert.equal(notes[0].type, "new_listing"); assert.equal(notes[0].link, `/item/${id}`);
  assert.equal(notes[0].message_en, "@maker1 listed: Hand-made Zhongli spear"); assert.match(notes[0].message_ka, /^@maker1-მა დაამატა:/);
  const mine = (await call("GET", "/api/notifications", undefined, f1.token)).body;
  assert.equal(mine[0].link, `/item/${id}`, "the app gets the link");
  await call("POST", "/api/listings", validListing(await uploadPhotos(f1.token, 1)), f1.token);
  assert.equal((await one("SELECT count(*) AS n FROM notifications")).n, 1, "a member without followers notifies nobody");
});

// ═══ Link previews (/item/:id and /u/:username) ════════════════════════════
const INDEX_HTML = `<!doctype html><html><head><meta charset="UTF-8" />
    <!-- share:start — test -->
    <title>Cosmeo default</title>
    <meta property="og:title" content="Cosmeo default" />
    <!-- share:end -->
  </head><body><div id="root"></div></body></html>`;
const assetsStub = { fetch: async (r) => (new URL(r.url).pathname === "/" ? new Response(INDEX_HTML, { headers: { "Content-Type": "text/html", ETag: "x" } }) : new Response("nope", { status: 404 })) };
const og = (html, prop) => (html.match(new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`)) || [])[1];
await test("L1", "item preview: anyone with the link (no login) gets the item's title, price, city and first photo; HTML-escaped; general preview for hidden / deleted / banned / unknown", async () => {
  await resetDb(); const { a, ids } = await seedMarket();
  await exec("UPDATE listings SET title = ?1, location = 'Tbilisi', is_for_rent = 1, rent_price = 15 WHERE id = ?2", 'Red "Cape" <b>&', ids.cape);
  await exec("INSERT INTO listing_images (listing_id, image_url, sort_order) VALUES (?1, '/api/media/listings/second.webp', 1), (?1, '/api/media/listings/first.webp', 0)", ids.cape);
  const env = { ...baseEnv(), ASSETS: assetsStub };
  const r = await call("GET", `/item/${ids.cape}`, undefined, undefined, { env });
  assert.equal(r.status, 200); assert.match(r.headers.get("content-type"), /text\/html/);
  assert.equal(r.headers.get("etag"), null); assert.equal(r.headers.get("cache-control"), "no-cache");
  assert.equal(og(r.text, "og:title"), "Red &quot;Cape&quot; &lt;b&gt;&amp;");
  assert.equal(og(r.text, "og:description"), "100 ლ · ქირა 15 ლ / დღე · Tbilisi — ქოსფლეის მარკეტფლეისი Cosmeo");
  assert.equal(og(r.text, "og:image"), "https://www.cosmeo.shop/api/media/listings/first.webp", "cover photo, full address");
  assert.equal(og(r.text, "og:url"), `https://www.cosmeo.shop/item/${ids.cape}`);
  assert.ok(!r.text.includes("Cosmeo default") && r.text.includes('<div id="root">'), "only the marked block changes");
  assert.equal(og((await call("GET", `/item/${ids.sold}`, undefined, undefined, { env })).text, "og:description").startsWith("გაყიდულია"), true, "sold items say so, no price");
  await exec("UPDATE listings SET is_flagged = 1 WHERE id = ?1", ids.cheap);
  assert.match(r.text, new RegExp(`<link rel="canonical" href="https://www\\.cosmeo\\.shop/item/${ids.cape}" />`), "official address for search engines");
  assert.ok(!r.text.includes("noindex"));
  for (const id of [ids.deleted, ids.bannedOne, ids.cheap, 999999, "abc"]) {
    const res = await call("GET", `/item/${id}`, undefined, undefined, { env });
    assert.equal(og(res.text, "og:title"), "Cosmeo default", `general preview for ${id}`);
    assert.equal(res.status, 404, `search engines are told ${id} is gone`);
    assert.match(res.text, /<meta name="robots" content="noindex" \/>/); assert.ok(res.text.includes('<div id="root">'), "the app still loads");
  }
  assert.equal((await call("GET", `/item/${ids.cape}`, undefined, a.token, { env })).status, 200, "members get the same page");
});

await test("L2", "member preview: @username, listing count, avatar; banned / deleted / unknown → general preview; a database error still serves the page", async () => {
  await resetDb(); const { a, b, banned } = await seedMarket();
  await exec("UPDATE users SET avatar_url = '/api/media/avatars/a.webp', bio = 'I sew <capes>' WHERE id = ?1", a.id);
  const env = { ...baseEnv(), ASSETS: assetsStub };
  const h = (await call("GET", "/u/ALICE", undefined, undefined, { env })).text;
  assert.equal(og(h, "og:title"), "@alice");
  assert.equal(og(h, "og:description"), "2 განცხადება Cosmeo-ზე — I sew &lt;capes&gt;");
  assert.equal(og(h, "og:image"), "https://www.cosmeo.shop/api/media/avatars/a.webp");
  assert.equal(og(h, "twitter:card"), "summary");
  assert.equal(og((await call("GET", "/u/bob", undefined, undefined, { env })).text, "og:image"), "https://www.cosmeo.shop/share-card.jpg", "no avatar → the Cosmeo card");
  await exec("UPDATE users SET deleted_at = '2026-01-01T00:00:00Z' WHERE id = ?1", b.id);
  assert.match(h, /<link rel="canonical" href="https:\/\/www\.cosmeo\.shop\/u\/alice" \/>/, "canonical uses the stored spelling");
  for (const n of ["bob", banned.username, "nobody"]) {
    const res = await call("GET", `/u/${n}`, undefined, undefined, { env });
    assert.equal(og(res.text, "og:title"), "Cosmeo default", n); assert.equal(res.status, 404, n);
  }
  const broken = { ...env, DB: { prepare() { throw new Error("db down"); } } };
  const res = await call("GET", "/u/alice", undefined, undefined, { env: broken });
  assert.equal(res.status, 200); assert.equal(og(res.text, "og:title"), "Cosmeo default");
  assert.ok(!res.text.includes("noindex") && !res.text.includes("canonical"), "a database hiccup tells search engines nothing");
});

// ═══ Search engines: every page address (worker/lib/seo.js) ══════════════════
await test("L3", "pages: home has canonical + structured data; Terms has its own title; members-only pages say noindex; unknown addresses answer 404; files pass through", async () => {
  const seen = [];
  const stub = { fetch: async (r) => { const p = new URL(r.url).pathname; seen.push(p); return p === "/" ? new Response(INDEX_HTML, { headers: { "Content-Type": "text/html", ETag: "x" } }) : new Response("file " + p, { headers: { "Content-Type": "text/plain" } }); } };
  const env = { ...baseEnv(), ASSETS: stub };
  const get = (p, method = "GET") => app.fetch(new Request("http://localhost" + p, { method }), env, ctx);

  const home = await get("/"); const hh = await home.text();
  assert.equal(home.status, 200); assert.equal(home.headers.get("cache-control"), "no-cache");
  assert.match(hh, /<link rel="canonical" href="https:\/\/www\.cosmeo\.shop\/" \/>/);
  const ld = [...hh.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  assert.deepEqual(ld.map((x) => x["@type"]), ["Organization", "WebSite"]);
  assert.equal(ld[0].url, "https://www.cosmeo.shop/"); assert.equal(ld[0].email, "hello@cosmeo.shop"); assert.equal(ld[0].logo, "https://www.cosmeo.shop/favicon-512.png");
  assert.deepEqual(ld[0].sameAs, ["https://www.instagram.com/cosmeo.shop/"], "Instagram is Cosmeo's profile");
  assert.match(ld[1].keywords, /ქოსფლეი.*cosplay/, "search words in the site's spelling + Latin");
  assert.ok(hh.includes("Cosmeo default"), "home keeps index.html's own title");
  assert.ok(hh.indexOf("application/ld+json") < hh.indexOf("</head>"), "inside <head>");

  const terms = await (await get("/terms/")).text();
  assert.match(terms, /<title>უსაფრთხოება და პირობები — Cosmeo<\/title>/);
  assert.equal(og(terms, "og:url"), "https://www.cosmeo.shop/terms");
  assert.match(terms, /<link rel="canonical" href="https:\/\/www\.cosmeo\.shop\/terms" \/>/, "one official address, without the trailing slash");
  assert.ok(!terms.includes("ld+json"), "structured data only on the home page");

  for (const p of ["/settings", "/chat/5", "/secret-admin-gate", "/browse", "/events/3", "/invite/COSMEOBETA"]) {
    const r = await get(p); const t = await r.text();
    assert.equal(r.status, 200, p); assert.match(t, /<meta name="robots" content="noindex" \/>/, p); assert.ok(!t.includes("canonical"), p);
  }
  for (const p of ["/this-page-does-not-exist", "/settings/extra/parts", "/chat", "/u", "/item/1/2"]) {
    const r = await get(p); assert.equal(r.status, 404, p);
    const t = await r.text(); assert.match(t, /noindex/, p); assert.ok(t.includes('<div id="root">'), `${p}: the app still shows its own "not found" screen`);
  }
  const head = await get("/terms", "HEAD"); assert.equal(head.status, 200); assert.equal(await head.text(), "");

  seen.length = 0;
  const robots = await get("/robots.txt"); assert.equal(await robots.text(), "file /robots.txt"); assert.deepEqual(seen, ["/robots.txt"], "files go straight to the static assets");
  assert.equal((await get("/", "POST")).status, 200, "non-GET requests are not pages"); assert.equal(seen.at(-1), "/");

  const sm = await get("/sitemap.xml"); const xml = await sm.text();
  assert.match(sm.headers.get("content-type"), /application\/xml/);
  assert.deepEqual([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]), ["https://www.cosmeo.shop/", "https://www.cosmeo.shop/terms"]);
});

await test("L4", "every page of the app (src/App.jsx routes) is in the search-engine page list, and nothing else; robots.txt allows exactly the indexable pages", async () => {
  const { PAGES, findPage } = await imp("worker/lib/seo.js");
  const appJsx = fs.readFileSync(path.join(REPO, "src", "App.jsx"), "utf8");
  const adminGate = appJsx.match(/ADMIN_LOGIN_PATH = "([^"]+)"/)[1];
  const routes = [...appJsx.matchAll(/<Route path=(?:"([^"]+)"|\{ADMIN_LOGIN_PATH\})/g)].map((m) => m[1] || adminGate);
  assert.ok(routes.length > 20, "routes found in App.jsx");
  assert.deepEqual([...routes].sort(), PAGES.map((p) => p.path).sort(), "App.jsx routes and worker/lib/seo.js PAGES must list the same addresses");
  assert.equal(findPage("/item/42").path, "/item/:id"); assert.equal(findPage("/nope"), null);
  const robots = fs.readFileSync(path.join(REPO, "public", "robots.txt"), "utf8");
  const FILES = ["/sitemap.xml", "/llms.txt"]; // allowed files, not pages
  assert.ok(FILES.every((f) => robots.includes(`Allow: ${f}`)), "robots.txt lets search engines read the sitemap and llms.txt");
  const allowed = [...robots.matchAll(/^Allow: (\S+)$/gm)].map((m) => m[1]).filter((a) => !FILES.includes(a));
  const indexable = PAGES.filter((p) => p.index).map((p) => (p.path === "/" ? "/$" : p.path.replace(/:[^/]+$/, "")));
  assert.deepEqual(allowed.sort(), indexable.sort(), "robots.txt Allow lines = pages with index: true");
});

// ═══ Favorites ═══════════════════════════════════════════════════════════════
await test("F1", "favorites: add (idempotent) / list (booleans, counts, newest first) / remove; unknown, deleted or hidden listing → 404; bad id → 400", async () => {
  await resetDb(); const { a, ids } = await seedMarket();
  assert.equal((await call("POST", "/api/favorites", { listing_id: ids.wig }, a.token)).status, 201);
  assert.equal((await call("POST", "/api/favorites", { listing_id: ids.wig }, a.token)).status, 201, "second add is harmless");
  assert.equal((await call("POST", "/api/favorites", { listing_id: String(ids.cape) }, a.token)).status, 201, "string id accepted");
  const list = (await call("GET", "/api/favorites", undefined, a.token)).body;
  assert.equal(list.length, 2); assert.equal(list[0].is_favorited, true); assert.equal(list[0].favorited_count, 1);
  for (const bad of [999999, ids.deleted, ids.bannedOne]) assert.equal((await call("POST", "/api/favorites", { listing_id: bad }, a.token)).status, 404, String(bad));
  for (const bad of [undefined, null, "abc", -1, 1.5]) assert.equal((await call("POST", "/api/favorites", { listing_id: bad }, a.token)).status, 400, String(bad));
  assert.deepEqual((await call("DELETE", `/api/favorites/${ids.wig}`, undefined, a.token)).body, { success: true });
  assert.deepEqual((await call("GET", "/api/favorites", undefined, a.token)).body.map((l) => l.id), [ids.cape]);
  assert.equal((await call("DELETE", "/api/favorites/abc", undefined, a.token)).status, 400);
  await exec("UPDATE listings SET is_active = 0, status = 'sold' WHERE id = ?1", ids.cape);
  assert.deepEqual((await call("GET", "/api/favorites", undefined, a.token)).body.map((l) => [l.id, l.status]), [[ids.cape, "sold"]], "sold listings stay, marked sold");
  await exec("UPDATE listings SET is_active = 0, status = 'active' WHERE id = ?1", ids.cape);
  assert.deepEqual((await call("GET", "/api/favorites", undefined, a.token)).body, [], "switched-off listings drop out of the list");
});

await proxy.dispose();
const passed = results.filter(Boolean).length;
console.log(`\nMarketplace tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
