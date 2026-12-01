// Phase 0 local Cloudflare test. Usage: node tests/worker/runtime-smoke.test.mjs  (or npm run test:worker)
// 1) Starts `wrangler dev` (local only) and tests static assets, SPA fallback and the API.
// 2) Uses wrangler's getPlatformProxy() to test the local D1 database (SQLite
//    features we need, batch atomicity) and the local R2 bucket.
// Local state is kept in a temporary folder outside the repository.
import { spawn, execFileSync } from "node:child_process";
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
const env = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" };

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(true); console.log("PASS " + name); }
  catch (e) { results.push(false); console.log("FAIL " + name + "\n     " + (e.message || e)); }
}

// ── 1. wrangler dev ──────────────────────────────────────────────────────────
const wranglerBin = path.join(REPO, "node_modules", "wrangler", "bin", "wrangler.js");
const port = 8787 + Math.floor(Math.random() * 500);
// Apply the D1 migrations to this run's local state first (as a deployment would).
const migr = (await import("node:child_process")).spawnSync(process.execPath, [wranglerBin, "d1", "migrations", "apply", "DB", "--local", "--persist-to", STATE], { cwd: REPO, env: { ...env, CI: "true" }, encoding: "utf8" });
if (migr.status !== 0) console.log("migration apply failed:\n" + migr.stdout + migr.stderr);
const DEV_SECRET = "dev-smoke-test-secret-" + Math.random().toString(36).slice(2) + "-0123456789";
const child = spawn(process.execPath, [wranglerBin, "dev", "--local", "--port", String(port), "--ip", "127.0.0.1", "--persist-to", STATE, "--log-level", "warn",
  "--var", `JWT_SECRET:${DEV_SECRET}`, "--var", "APP_ENV:development", "--var", "CLIENT_URL:http://localhost"],
  { cwd: REPO, env, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
child.stdout.on("data", (d) => (log += d)); child.stderr.on("data", (d) => (log += d));
const BASE = `http://127.0.0.1:${port}`;
let up = false;
for (let i = 0; i < 120 && !up; i++) {
  await new Promise((r) => setTimeout(r, 500));
  try { const r = await fetch(BASE + "/api/health"); up = r.ok; } catch { /* not up yet: keep waiting */ }
}
if (!up) { console.log("wrangler dev did not start:\n" + log.slice(-3000)); }

await test("wrangler dev starts locally", async () => assert.ok(up));
if (up) {
  const assetName = fs.readdirSync(path.join(REPO, "dist", "assets")).find((f) => f.endsWith(".js"));
  await test("GET / → frontend index.html (200, text/html)", async () => {
    const r = await fetch(BASE + "/"); assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") || "", /text\/html/); assert.match(await r.text(), /<div id="root">|<!doctype html>/i);
  });
  await test("GET /secret-admin-gate → index.html (200) marked noindex", async () => {
    const r = await fetch(BASE + "/secret-admin-gate"); assert.equal(r.status, 200); assert.match(r.headers.get("content-type") || "", /text\/html/);
    assert.match(await r.text(), /<meta name="robots" content="noindex" \/>/);
  });
  await test("GET /item/:id and /u/:name → the Worker serves index.html with link-preview tags (general preview + 404 for unknown ones)", async () => {
    for (const p of ["/item/424242", "/u/nobody-here"]) {
      const r = await fetch(BASE + p); assert.equal(r.status, 404, p); assert.match(r.headers.get("content-type") || "", /text\/html/);
      const html = await r.text();
      assert.match(html, /<div id="root">/); assert.match(html, /property="og:image" content="https:\/\/www\.cosmeo\.shop\/share-card\.jpg"/);
    }
    const img = await fetch(BASE + "/share-card.jpg"); assert.equal(img.status, 200); assert.match(img.headers.get("content-type") || "", /image\/jpeg/);
  });
  await test("search engines: / has canonical + structured data, /terms its own title, unknown addresses 404, robots.txt and sitemap.xml served", async () => {
    const home = await (await fetch(BASE + "/")).text();
    assert.match(home, /<link rel="canonical" href="http:\/\/localhost\/" \/>/); assert.match(home, /application\/ld\+json/);
    const terms = await fetch(BASE + "/terms"); assert.equal(terms.status, 200); assert.match(await terms.text(), /<title>უსაფრთხოება და პირობები — Cosmeo<\/title>/);
    const nope = await fetch(BASE + "/this-page-does-not-exist"); assert.equal(nope.status, 404); assert.match(await nope.text(), /<div id="root">/);
    const robots = await fetch(BASE + "/robots.txt"); assert.equal(robots.status, 200); assert.match(robots.headers.get("content-type") || "", /text\/plain/);
    assert.match(await robots.text(), /^Sitemap: https:\/\/www\.cosmeo\.shop\/sitemap\.xml$/m);
    const sm = await fetch(BASE + "/sitemap.xml"); assert.equal(sm.status, 200); assert.match(sm.headers.get("content-type") || "", /xml/);
    assert.match(await sm.text(), /<loc>http:\/\/localhost\/terms<\/loc>/);
    const icon = await fetch(BASE + "/favicon.ico"); assert.equal(icon.status, 200); assert.doesNotMatch(icon.headers.get("content-type") || "", /text\/html/);
    const font = fs.readdirSync(path.join(REPO, "dist", "fonts")).find((f) => f.endsWith(".woff2"));
    const fr = await fetch(BASE + "/fonts/" + font); assert.equal(fr.status, 200);
  });
  await test("security headers (SEC-1): pages get a CSP that allows the inline theme script by hash and Turnstile; pages, API and files get nosniff / no framing", async () => {
    const { createHash } = await import("node:crypto");
    for (const p of ["/", "/terms", "/item/424242", "/this-page-does-not-exist"]) {
      const r = await fetch(BASE + p); const html = await r.text();
      const csp = r.headers.get("content-security-policy") || "";
      assert.match(csp, /default-src 'self'/, p); assert.match(csp, /frame-ancestors 'none'/, p); assert.match(csp, /object-src 'none'/, p);
      assert.match(csp, /script-src 'self' 'unsafe-eval' https:\/\/challenges\.cloudflare\.com/, p); assert.match(csp, /frame-src https:\/\/challenges\.cloudflare\.com/, p);
      assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/, p);
      // every inline (non-JSON-LD) script on the page is allowed by its hash
      const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).filter((s) => s.trim());
      assert.ok(inline.length >= 1, "index.html has its inline theme script");
      // (hashed as the browser sees it: line endings normalised to LF)
      for (const s of inline) assert.ok(csp.includes(`'sha256-${createHash("sha256").update(s.replace(/\r\n?/g, "\n")).digest("base64")}'`), p + ": inline script hash in CSP");
      assert.equal(r.headers.get("x-content-type-options"), "nosniff", p); assert.equal(r.headers.get("x-frame-options"), "DENY", p);
      assert.match(r.headers.get("strict-transport-security") || "", /max-age=31536000/, p);
    }
    for (const p of ["/api/health", "/api/nope", "/robots.txt", "/favicon.ico"]) {
      const r = await fetch(BASE + p); await r.arrayBuffer();
      assert.equal(r.headers.get("x-content-type-options"), "nosniff", p); assert.equal(r.headers.get("referrer-policy"), "strict-origin-when-cross-origin", p);
    }
    // A header a route chose itself (e.g. /api/media's sandbox CSP) is kept.
    const { addBaseHeaders } = await import(pathToFileURL(path.join(REPO, "worker", "lib", "securityHeaders.js")).href);
    const h = addBaseHeaders(new Headers({ "X-Frame-Options": "SAMEORIGIN", "Content-Security-Policy": "default-src 'none'; sandbox" }));
    assert.equal(h.get("x-frame-options"), "SAMEORIGIN"); assert.equal(h.get("content-security-policy"), "default-src 'none'; sandbox"); assert.equal(h.get("x-content-type-options"), "nosniff");
  });
  await test(`GET /assets/${assetName} → JavaScript asset (200)`, async () => {
    const r = await fetch(BASE + "/assets/" + assetName); assert.equal(r.status, 200); assert.match(r.headers.get("content-type") || "", /javascript/);
  });
  await test("GET /api/health → Worker JSON", async () => {
    const b = await (await fetch(BASE + "/api/health")).json(); assert.equal(b.ok, true);
  });
  await test("GET /api/config → {waitlistEnabled:true, turnstileSiteKey:null} (no Google)", async () => {
    assert.deepEqual(await (await fetch(BASE + "/api/config")).json(), { waitlistEnabled: true, turnstileSiteKey: null, payments: { enabled: false } });
  });
  await test("GET and POST unknown /api path → JSON 401 from the gate (not index.html)", async () => {
    for (const method of ["GET", "POST"]) {
      const r = await fetch(BASE + "/api/nope", { method }); assert.equal(r.status, 401);
      assert.deepEqual(await r.json(), { error: "Unauthorized" });
    }
  });
  await test("REAL RUNTIME: register → login → /me through the Worker (PBKDF2 at 100,000 iterations on workerd, D1 with both migrations)", async () => {
    const reg = await fetch(BASE + "/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "smoke", email: "smoke@example.com", password: "smokepw123" }) });
    const rb = await reg.json(); assert.equal(reg.status, 201, JSON.stringify(rb)); assert.equal(rb.user.access_status, "WAITLIST");
    const t0 = Date.now();
    const login = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "smoke@example.com", password: "smokepw123" }) });
    const lb = await login.json(); assert.equal(login.status, 200, JSON.stringify(lb)); console.log(`     login round trip: ${Date.now() - t0} ms`);
    const me = await fetch(BASE + "/api/auth/me", { headers: { Authorization: "Bearer " + lb.token } });
    const mb = await me.json(); assert.equal(me.status, 200); assert.equal(mb.username, "smoke"); assert.equal(mb.email_verified, false);
    const bad = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "smoke@example.com", password: "wrong-password" }) });
    assert.equal(bad.status, 401);
    const gated = await fetch(BASE + "/api/listings", { headers: { Authorization: "Bearer " + lb.token } });
    assert.deepEqual(await gated.json(), { error: "waitlist_pending" });
  });
}
try { execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* already stopped */ }
await new Promise((r) => setTimeout(r, 1000));

// ── 2. local D1 + R2 via getPlatformProxy ────────────────────────────────────
const req = createRequire(path.join(REPO, "package.json"));
const { getPlatformProxy } = await import(pathToFileURL(req.resolve("wrangler")).href);
const proxy = await getPlatformProxy({ configPath: path.join(REPO, "wrangler.jsonc"), remoteBindings: false, persist: { path: STATE } });
const { DB, MEDIA } = proxy.env;

await test("D1 binding works (simple query); note: D1 blocks sqlite_version()", async () => {
  const r = await DB.prepare("SELECT 1 + 1 AS two").first(); assert.equal(r.two, 2);
  await assert.rejects(DB.prepare("SELECT sqlite_version() AS v").first(), /not authorized/);
});
await test("D1 supports the SQL we need: RETURNING, ON CONFLICT, JSON aggregation, datetime, CHECK, FK", async () => {
  await DB.exec("PRAGMA foreign_keys = ON");
  await DB.prepare("CREATE TABLE p (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, n INTEGER NOT NULL DEFAULT 0 CHECK (n >= 0), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))").run();
  await DB.prepare("CREATE TABLE c (id INTEGER PRIMARY KEY, p_id INTEGER NOT NULL REFERENCES p(id) ON DELETE CASCADE, body TEXT)").run();
  const ins = await DB.prepare("INSERT INTO p (email) VALUES (?1) RETURNING id, email, created_at").bind("a@example.com").first();
  assert.equal(ins.email, "a@example.com"); assert.match(ins.created_at, /^\d{4}-\d\d-\d\dT/);
  await DB.prepare("INSERT INTO p (email) VALUES (?1) ON CONFLICT(email) DO UPDATE SET n = n + 1").bind("a@example.com").run();
  assert.equal((await DB.prepare("SELECT n FROM p WHERE email = ?1").bind("a@example.com").first()).n, 1);
  await DB.prepare("INSERT INTO c (p_id, body) VALUES (?1, 'x'), (?1, 'y')").bind(ins.id).run();
  const agg = await DB.prepare("SELECT json_group_array(json_object('body', body)) AS items FROM c WHERE p_id = ?1").bind(ins.id).first();
  assert.deepEqual(JSON.parse(agg.items).map((x) => x.body).sort(), ["x", "y"]);
  await assert.rejects(DB.prepare("UPDATE p SET n = -1").run(), /CHECK/i);
  await DB.prepare("DELETE FROM p WHERE id = ?1").bind(ins.id).run();
  assert.equal((await DB.prepare("SELECT count(*) AS k FROM c").first()).k, 0, "ON DELETE CASCADE");
});
await test("D1 booleans come back as 0/1 (API layer must convert)", async () => {
  const r = await DB.prepare("SELECT (1 = 1) AS t, (1 = 0) AS f").first(); assert.equal(r.t, 1); assert.equal(r.f, 0);
});
await test("D1 batch is ALL-OR-NOTHING: a failing statement rolls back the whole batch", async () => {
  await DB.prepare("CREATE TABLE b (id INTEGER PRIMARY KEY, v TEXT UNIQUE)").run();
  await assert.rejects(DB.batch([
    DB.prepare("INSERT INTO b (v) VALUES ('one')"),
    DB.prepare("INSERT INTO b (v) VALUES ('two')"),
    DB.prepare("INSERT INTO b (v) VALUES ('one')"), // unique violation
  ]));
  assert.equal((await DB.prepare("SELECT count(*) AS k FROM b").first()).k, 0, "nothing from the failed batch may remain");
  const ok = await DB.batch([DB.prepare("INSERT INTO b (v) VALUES ('one')"), DB.prepare("INSERT INTO b (v) VALUES ('two')")]);
  assert.equal(ok.length, 2); assert.equal((await DB.prepare("SELECT count(*) AS k FROM b").first()).k, 2);
});
await test("D1 conditional single-statement update (replacement for SELECT … FOR UPDATE)", async () => {
  await DB.prepare("CREATE TABLE w (id INTEGER PRIMARY KEY, bal INTEGER NOT NULL)").run();
  await DB.prepare("INSERT INTO w (id, bal) VALUES (1, 100)").run();
  const a = await DB.prepare("UPDATE w SET bal = bal - ?1 WHERE id = 1 AND bal >= ?1 RETURNING bal").bind(70).first();
  const b = await DB.prepare("UPDATE w SET bal = bal - ?1 WHERE id = 1 AND bal >= ?1 RETURNING bal").bind(70).first();
  assert.equal(a.bal, 30); assert.equal(b, null, "second withdrawal must not overdraw");
});
await test("R2 binding: put / get / list / delete (local simulation)", async () => {
  await MEDIA.put("phase0/test.txt", "hello", { httpMetadata: { contentType: "text/plain" } });
  const obj = await MEDIA.get("phase0/test.txt"); assert.equal(await obj.text(), "hello");
  assert.equal(obj.httpMetadata.contentType, "text/plain");
  const list = await MEDIA.list({ prefix: "phase0/" }); assert.equal(list.objects.length, 1);
  await MEDIA.delete("phase0/test.txt"); assert.equal(await MEDIA.get("phase0/test.txt"), null);
});
await proxy.dispose();

console.log(`\nPhase 0 Cloudflare local tests: ${results.filter(Boolean).length} passed, ${results.filter((x) => !x).length} failed (of ${results.length})`);
process.exit(results.every(Boolean) ? 0 : 1);
