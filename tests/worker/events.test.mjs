// Events (conventions, meetups, photoshoots) and catalog sorting: the REAL
// Worker app against a REAL local D1 (all migrations) and local R2 via
// getPlatformProxy. Nothing is sent to Cloudflare.
// Usage: node tests/worker/events.test.mjs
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
  for (const t of ["events", "follows", "blocks", "admin_action_log", "admin_auth_log", "message_attachments", "messages", "reports", "reviews", "favorites", "listing_images", "conversations", "listings", "notifications", "auth_tokens", "account_deletion_log", "waitlist", "invite_codes", "app_settings", "rate_limits", "users"]) await exec(`DELETE FROM ${t}`);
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


// Georgia-time dates relative to today, so the tests keep working over time.
const day = (offset) => new Date(Date.now() + 4 * 3600e3 + offset * 864e5).toISOString().slice(0, 10);
const STRONG = "admin-strong-pw-42";
async function adminToken() {
  await newUser({ username: "boss", email: "admin@example.com", password_hash: await hashPassword(STRONG), email_verified: 1, is_admin: 1, access_status: "ADMIN" });
  return (await call("POST", "/api/auth/admin/login", { email: "admin@example.com", password: STRONG })).body.token;
}
const newEvent = (token, extra = {}) => call("POST", "/api/admin/events", { title: "Tbilisi Comic Con", kind: "convention", starts_on: day(10), ends_on: day(11), place: "Expo Georgia, Tbilisi", description: "The big one.", ...extra }, token);

// ═══ Admin: events ═══════════════════════════════════════════════════════════
await test("E1", "admin adds, edits and deletes events (each logged); bad input → 400 with a clear message; members can't use the admin routes", async () => {
  await resetDb();
  const adm = await adminToken(); const member = await userWithToken("member");
  const c = await newEvent(adm);
  assert.equal(c.status, 201, c.text);
  assert.deepEqual(Object.keys(c.body).sort(), ["cover_url", "description", "ends_on", "id", "kind", "place", "starts_on", "title"]);
  assert.equal(c.body.ends_on, day(11));
  for (const [bad, msg] of [[{ title: "x" }, /at least 2/], [{ starts_on: "2026-13-40" }, /Choose a date/], [{ ends_on: day(5) }, /end date/], [{ place: "" }, /Add a place/], [{ kind: "party" }, /./]]) {
    const r = await newEvent(adm, bad);
    assert.equal(r.status, 400, JSON.stringify(bad)); assert.match(r.body.error, msg);
  }
  const one1 = await newEvent(adm, { title: "Meetup", kind: "meetup", ends_on: "" });
  assert.equal(one1.status, 201); assert.equal(one1.body.ends_on, null);
  const e = await call("PATCH", `/api/admin/events/${c.body.id}`, { title: "Tbilisi Comic Con 2026", kind: "convention", starts_on: day(12), place: "Expo Georgia" }, adm);
  assert.equal(e.status, 200, e.text); assert.equal(e.body.title, "Tbilisi Comic Con 2026"); assert.equal(e.body.ends_on, null);
  assert.equal((await call("PATCH", "/api/admin/events/9999", { title: "Nope", starts_on: day(1), place: "Batumi" }, adm)).status, 404);
  assert.equal((await call("POST", "/api/admin/events", { title: "Sneaky", starts_on: day(3), place: "Batumi" }, member.token)).status, 403);
  assert.equal((await call("DELETE", `/api/admin/events/${c.body.id}`, undefined, member.token)).status, 403);
  assert.equal((await call("GET", "/api/admin/events", undefined, adm)).body.length, 2);
  assert.equal((await call("DELETE", `/api/admin/events/${one1.body.id}`, undefined, adm)).status, 200);
  assert.equal((await call("DELETE", `/api/admin/events/${one1.body.id}`, undefined, adm)).status, 404);
  const log = (await rows("SELECT action FROM admin_action_log WHERE target_type = 'event' ORDER BY id")).map((r) => r.action);
  assert.deepEqual(log, ["event_create", "event_create", "event_edit", "event_delete"]);
});

await test("E2", "public list: only upcoming events (an event counts until its last day), soonest first, with the number of live tagged listings; a past event still opens by id; members only", async () => {
  await resetDb();
  const adm = await adminToken(); const u = await userWithToken("viewer");
  const later = (await newEvent(adm, { title: "Later fest", starts_on: day(20), ends_on: null })).body;
  const soon = (await newEvent(adm, { title: "Soon meetup", kind: "meetup", starts_on: day(2), ends_on: null })).body;
  const ongoing = (await newEvent(adm, { title: "Ends today", starts_on: day(-1), ends_on: day(0) })).body;
  const past = (await newEvent(adm, { title: "Old fest", starts_on: day(-30), ends_on: null })).body;
  const list = (await call("GET", "/api/events", undefined, u.token)).body;
  assert.deepEqual(list.map((e) => e.title), ["Ends today", "Soon meetup", "Later fest"]);
  assert.ok(list.every((e) => e.upcoming === true && e.listing_count === 0));
  const p = await call("GET", `/api/events/${past.id}`, undefined, u.token);
  assert.equal(p.status, 200); assert.equal(p.body.upcoming, false);
  assert.equal((await call("GET", "/api/events/9999", undefined, u.token)).status, 404);
  assert.equal((await call("GET", "/api/events/abc", undefined, u.token)).status, 404);
  assert.equal((await call("GET", "/api/events")).status, 401);
  void later; void soon; void ongoing;
});

await test("E3", "members tag a listing for an upcoming event (create + edit); a past or unknown event → 400; an edited listing may keep its now-past event; the event's page lists live tagged listings only", async () => {
  await resetDb();
  const adm = await adminToken(); const a = await userWithToken("seller"); const b = await userWithToken("buyer");
  const ev = (await newEvent(adm)).body;
  const old = (await newEvent(adm, { title: "Old fest", starts_on: day(-30), ends_on: null })).body;
  const urls = await uploadPhotos(a.token, 3);
  const rent = await call("POST", "/api/listings", validListing([urls[0]], { is_for_sale: false, is_for_rent: true, price: null, rent_price: 15, deposit_amount: 50, rental_duration: "1_day", event_id: ev.id }), a.token);
  assert.equal(rent.status, 201, rent.text); assert.equal(rent.body.event_id, ev.id);
  const sale = await call("POST", "/api/listings", validListing([urls[1]], { title: "Sailor Moon wig long silver", event_id: ev.id }), a.token);
  assert.equal(sale.status, 201, sale.text);
  const pastTag = await call("POST", "/api/listings", validListing([urls[2]], { title: "Zhongli cosplay set full", event_id: old.id }), a.token);
  assert.equal(pastTag.status, 400); assert.equal(pastTag.body.error, "This event has already ended.");
  assert.equal((await call("POST", "/api/listings", validListing([urls[2]], { title: "Zhongli cosplay set full", event_id: 9999 }), a.token)).body.error, "Event not found");
  assert.equal((await call("POST", "/api/listings", validListing([urls[2]], { title: "Zhongli cosplay set full", event_id: "1" }), a.token)).status, 400);
  // The event page: both listings, newest first; a hidden one drops out.
  let tagged = (await call("GET", `/api/listings?event=${ev.id}`, undefined, b.token)).body;
  assert.deepEqual(tagged.map((l) => l.id).sort(), [rent.body.id, sale.body.id].sort());
  assert.equal((await call("GET", "/api/events", undefined, b.token)).body.find((e) => e.id === ev.id).listing_count, 2);
  await exec("UPDATE listings SET is_flagged = 1 WHERE id = ?1", sale.body.id);
  tagged = (await call("GET", `/api/listings?event=${ev.id}`, undefined, b.token)).body;
  assert.deepEqual(tagged.map((l) => l.id), [rent.body.id]);
  assert.equal((await call("GET", "/api/events", undefined, b.token)).body.find((e) => e.id === ev.id).listing_count, 1);
  // The item page names the event.
  const item = (await call("GET", `/api/listings/${rent.body.id}`, undefined, b.token)).body;
  assert.equal(item.event_title, "Tbilisi Comic Con"); assert.equal(item.event_starts_on, day(10)); assert.equal(item.event_ends_on, day(11));
  // Edit: may keep an event that has since ended, but not switch to another past one.
  await exec("UPDATE listings SET event_id = ?2 WHERE id = ?1", rent.body.id, old.id);
  const body = validListing([urls[0]], { is_for_sale: false, is_for_rent: true, price: null, rent_price: 18, deposit_amount: 50, rental_duration: "1_day" });
  assert.equal((await call("PATCH", `/api/listings/${rent.body.id}`, { ...body, event_id: old.id }, a.token)).status, 200);
  const old2 = (await newEvent(adm, { title: "Older fest", starts_on: day(-60), ends_on: null })).body;
  assert.equal((await call("PATCH", `/api/listings/${rent.body.id}`, { ...body, event_id: old2.id }, a.token)).status, 400);
  const untag = await call("PATCH", `/api/listings/${rent.body.id}`, { ...body, event_id: null }, a.token);
  assert.equal(untag.status, 200);
  assert.equal((await one("SELECT event_id FROM listings WHERE id = ?1", rent.body.id)).event_id, null);
  // Deleting an event keeps its listings, just without the tag.
  assert.equal((await call("DELETE", `/api/admin/events/${ev.id}`, undefined, adm)).status, 200);
  assert.equal((await one("SELECT event_id, status FROM listings WHERE id = ?1", sale.body.id)).event_id, null);
});

await test("E4", "event cover photo: admin uploads a JPEG/WebP into events/…; a new one replaces (old file deleted); bad files refused; deleting the event deletes its photo", async () => {
  await resetDb();
  const adm = await adminToken(); const member = await userWithToken("member");
  const ev = (await newEvent(adm)).body;
  const form = async (w, h, fmt = "jpeg") => { const f = new FormData(); f.append("cover", fileOf(await img(w, h, fmt), fmt === "jpeg" ? "image/jpeg" : "image/webp"), "c"); return f; };
  const r1 = await call("POST", `/api/admin/events/${ev.id}/cover`, await form(1200, 600), adm);
  assert.equal(r1.status, 200, r1.text); assert.match(r1.body.cover_url, new RegExp(`^/api/media/events/${ev.id}-\\d+-[0-9a-f]{8}\\.jpg$`));
  const k1 = r1.body.cover_url.slice("/api/media/".length);
  assert.ok(await MEDIA.head(k1));
  const r2 = await call("POST", `/api/admin/events/${ev.id}/cover`, await form(1000, 500, "webp"), adm);
  assert.equal(r2.status, 200);
  assert.equal(await MEDIA.head(k1), null, "old cover deleted");
  assert.equal((await call("POST", `/api/admin/events/${ev.id}/cover`, await form(2400, 800), adm)).status, 400);
  const png = new FormData(); png.append("cover", fileOf(await img(400, 300, "png"), "image/png"), "c");
  assert.equal((await call("POST", `/api/admin/events/${ev.id}/cover`, png, adm)).status, 400);
  assert.equal((await call("POST", `/api/admin/events/${ev.id}/cover`, await form(400, 300), member.token)).status, 403);
  assert.equal((await call("POST", "/api/admin/events/9999/cover", await form(400, 300), adm)).status, 404);
  const k2 = r2.body.cover_url.slice("/api/media/".length);
  assert.equal((await call("DELETE", `/api/admin/events/${ev.id}`, undefined, adm)).status, 200);
  assert.equal(await MEDIA.head(k2), null, "cover deleted with the event");
});

// ═══ Catalog sorting ═════════════════════════════════════════════════════════
await test("S1", "catalog sort: newest (default, boosted first), price low → high, price high → low; a rent-only listing sorts by its daily price; unknown sort = newest", async () => {
  await resetDb();
  const a = await userWithToken("seller"); const b = await userWithToken("buyer");
  const mk = async (title, price, rentPrice, created) => {
    const l = await one(`INSERT INTO listings (seller_id, title, description, category, is_for_sale, is_for_rent, price, rent_price, created_at)
      VALUES (?1, ?2, 'desc', 'outfit', ?3, ?4, ?5, ?6, ?7) RETURNING id`, a.id, title, price ? 1 : 0, rentPrice ? 1 : 0, price, rentPrice, created);
    return l.id;
  };
  await mk("Mid", 70, null, "2026-01-03T00:00:00.000Z");
  await mk("Rent only", null, 15, "2026-01-04T00:00:00.000Z");
  await mk("Pricey", 180, null, "2026-01-01T00:00:00.000Z");
  await mk("Cheap", 45, null, "2026-01-02T00:00:00.000Z");
  const titles = async (q) => (await call("GET", `/api/listings${q}`, undefined, b.token)).body.map((l) => l.title);
  assert.deepEqual(await titles(""), ["Rent only", "Mid", "Cheap", "Pricey"]);
  assert.deepEqual(await titles("?sort=newest"), ["Rent only", "Mid", "Cheap", "Pricey"]);
  assert.deepEqual(await titles("?sort=price_asc"), ["Rent only", "Cheap", "Mid", "Pricey"]);
  assert.deepEqual(await titles("?sort=price_desc"), ["Pricey", "Mid", "Cheap", "Rent only"]);
  assert.deepEqual(await titles("?sort=drop%20table"), ["Rent only", "Mid", "Cheap", "Pricey"]);
  assert.deepEqual(await titles("?sort=price_asc&filter=sale"), ["Cheap", "Mid", "Pricey"]);
});

const passed = results.filter(Boolean).length;
console.log(`\nEvents & sorting tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
await proxy.dispose();
process.exit(passed === results.length ? 0 : 1);
