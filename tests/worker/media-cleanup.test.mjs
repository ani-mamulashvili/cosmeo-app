// Abandoned-photo clean-up job (Phase 5) against a REAL local D1 (all
// migrations) and local R2 via getPlatformProxy. Nothing is sent to Cloudflare.
// Usage: node tests/worker/media-cleanup.test.mjs  (or npm run test:worker)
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
const { cleanupMedia, uploadBaseKey, cleanupMode, GRACE_MS } = await imp("worker/jobs/cleanupMedia.js");
const worker = (await imp("worker/index.js")).default;

const one = (sql, ...b) => DB.prepare(sql).bind(...b).first();
const exec = (sql, ...b) => DB.prepare(sql).bind(...b).run();
async function resetAll() {
  for (const t of ["message_attachments", "messages", "conversations", "listing_images", "listings", "users"]) await exec(`DELETE FROM ${t}`);
  let cursor;
  do { const l = await MEDIA.list({ cursor }); if (l.objects.length) await MEDIA.delete(l.objects.map((o) => o.key)); cursor = l.truncated ? l.cursor : undefined; } while (cursor);
}
const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 10, 1); // key timestamps: 1 Nov 2026
let n = 0;
const keyAt = (ms, ext = "webp") => `${ms}-${(n++).toString(16).padStart(24, "0")}.${ext}`;
const put = async (key) => { await MEDIA.put(key, new Uint8Array([1, 2, 3])); return key; };
const pair = async (ms, ext) => { const k = keyAt(ms, ext); await put(k); await put(`thumb-${k}`); return k; };
const keys = async () => (await MEDIA.list()).objects.map((o) => o.key).sort();
const url = (k) => `/api/media/${k}`;
// "now" for the job: 3 days after the R2 objects were really written, so R2's
// own upload time is also past the grace period.
const later = () => Date.now() + 3 * DAY;

const results = [];
async function test(id, name, fn) {
  try { await fn(); results.push(true); console.log(`PASS ${id} ${name}`); }
  catch (e) { results.push(false); console.log(`FAIL ${id} ${name}\n     ${String(e.message || e).split("\n").slice(0, 6).join("\n     ")}`); }
}

await test("C1", "helpers: only upload keys (and their thumbs) are eligible; mode defaults to dry-run", async () => {
  assert.equal(uploadBaseKey("1761955200000-0123456789abcdef01234567.webp"), "1761955200000-0123456789abcdef01234567.webp");
  assert.equal(uploadBaseKey("thumb-1761955200000-0123456789abcdef01234567.jpg"), "1761955200000-0123456789abcdef01234567.jpg");
  for (const k of ["avatars/1-1761955200000.jpg", "thumb-avatars/x.jpg", "random.webp", "1761955200000-short.webp", "../1761955200000-0123456789abcdef01234567.webp", "1761955200000-0123456789abcdef01234567.png"]) assert.equal(uploadBaseKey(k), null, k);
  assert.equal(cleanupMode({}), "dry-run"); assert.equal(cleanupMode({ MEDIA_CLEANUP: "DELETE " }), "delete");
  assert.equal(cleanupMode({ MEDIA_CLEANUP: "off" }), "off"); assert.equal(cleanupMode({ MEDIA_CLEANUP: "yes please" }), "dry-run");
});

async function build() {
  await resetAll();
  const seller = await one("INSERT INTO users (username, email, access_status) VALUES ('s', 's@example.com', 'VIP') RETURNING id");
  const buyer = await one("INSERT INTO users (username, email, access_status) VALUES ('b', 'b@example.com', 'VIP') RETURNING id");
  const listing = await one("INSERT INTO listings (seller_id, title) VALUES (?1, 'Cape') RETURNING id", seller.id);
  const f = {
    listingPhoto: await pair(T0),          // used by a listing
    chatPhoto: await pair(T0, "jpg"),      // used in a chat message
    avatarLike: await pair(T0),            // used as a profile picture URL
    abandoned: await pair(T0),             // never used → candidate
    abandonedJpg: await pair(T0, "jpg"),   // never used → candidate
    orphanThumbBase: keyAt(T0),            // only its thumb exists → candidate
    recent: null,                          // never used but too new
    avatarFile: await put(`avatars/${seller.id}-${T0}.jpg`), // never touched
    otherFile: await put("notes/readme.txt"),                 // never touched
  };
  await put(`thumb-${f.orphanThumbBase}`);
  await exec("INSERT INTO listing_images (listing_id, image_url) VALUES (?1, ?2)", listing.id, url(f.listingPhoto));
  const conv = await one("INSERT INTO conversations (listing_id, buyer_id, seller_id) VALUES (?1, ?2, ?3) RETURNING id", listing.id, buyer.id, seller.id);
  const msg = await one("INSERT INTO messages (conversation_id, sender_id, recipient_id) VALUES (?1, ?2, ?3) RETURNING id", conv.id, buyer.id, seller.id);
  await exec("INSERT INTO message_attachments (message_id, image_url, thumb_url) VALUES (?1, ?2, ?3)", msg.id, url(f.chatPhoto), url(`thumb-${f.chatPhoto}`));
  await exec("UPDATE users SET avatar_url = ?1 WHERE id = ?2", url(f.avatarLike), buyer.id);
  return f;
}

await test("C2", "dry-run (the default): finds the abandoned photos + thumbs, deletes NOTHING", async () => {
  const f = await build();
  const before = await keys();
  const s = await cleanupMedia({ DB, MEDIA }, { now: later() });
  assert.equal(s.mode, "dry-run"); assert.equal(s.deleted, 0);
  assert.equal(s.candidates, 5, JSON.stringify(s)); // abandoned ×2, abandonedJpg ×2, orphan thumb ×1
  assert.equal(s.kept_in_use, 6); assert.equal(s.skipped_other, 2);
  assert.deepEqual(await keys(), before, "nothing deleted");
  assert.ok(f);
});

await test("C3", "delete mode: removes only abandoned upload photos older than 48 h; used photos, recent uploads, avatars and other files stay", async () => {
  const f = await build();
  const recent = await pair(Date.now()); // key time = now → inside the grace period
  const s = await cleanupMedia({ DB, MEDIA, MEDIA_CLEANUP: "delete" }, { now: Date.now() + GRACE_MS / 2 });
  assert.equal(s.deleted, 0, "nothing is old enough when R2 upload time is recent");
  const s2 = await cleanupMedia({ DB, MEDIA, MEDIA_CLEANUP: "delete" }, { now: later() });
  assert.equal(s2.deleted, 7, JSON.stringify(s2)); // 5 old abandoned + the "recent" pair, now 3 days old
  const left = await keys();
  for (const k of [f.listingPhoto, `thumb-${f.listingPhoto}`, f.chatPhoto, `thumb-${f.chatPhoto}`, f.avatarLike, `thumb-${f.avatarLike}`, f.avatarFile, f.otherFile]) assert.ok(left.includes(k), `kept ${k}`);
  for (const k of [f.abandoned, `thumb-${f.abandoned}`, f.abandonedJpg, `thumb-${f.abandonedJpg}`, `thumb-${f.orphanThumbBase}`, recent, `thumb-${recent}`]) assert.ok(!left.includes(k), `deleted ${k}`);
});

await test("C4", "grace period by key time: a photo uploaded <48 h before 'now' is kept even in delete mode", async () => {
  await resetAll();
  const now = later();
  const fresh = await pair(now - GRACE_MS + 60_000);
  const old = await pair(now - GRACE_MS - 60_000);
  const s = await cleanupMedia({ DB, MEDIA, MEDIA_CLEANUP: "delete" }, { now });
  assert.equal(s.deleted, 2); assert.equal(s.kept_recent, 2);
  assert.deepEqual(await keys(), [fresh, `thumb-${fresh}`].sort());
  assert.ok(old);
});

await test("C5", "off mode does nothing; the Worker's scheduled() entry runs the job (dry-run by default) and fetch() still serves the API", async () => {
  await build();
  const before = await keys();
  const s = await cleanupMedia({ DB, MEDIA, MEDIA_CLEANUP: "off" }, { now: later() });
  assert.equal(s.scanned, 0); assert.deepEqual(await keys(), before);
  const waits = [];
  worker.scheduled({ cron: "17 3 * * *" }, { DB, MEDIA }, { waitUntil: (p) => waits.push(p) });
  assert.equal(waits.length, 4, "media clean-up + forgetting old sign-up codes + expiring extra listings + tidy-up (suspensions, old notifications)"); await Promise.all(waits);
  assert.deepEqual(await keys(), before, "scheduled run without MEDIA_CLEANUP deletes nothing");
  const res = await worker.fetch(new Request("http://localhost/api/health"), { DB, MEDIA, JWT_SECRET: "test-only-jwt-secret-0123456789abcdef-xyz" }, { waitUntil() {}, passThroughOnException() {} });
  assert.equal(res.status, 200); assert.equal((await res.json()).ok, true);
});

await proxy.dispose();
const passed = results.filter(Boolean).length;
console.log(`\nMedia cleanup tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
