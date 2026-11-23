// Tests scripts/bootstrap-admin.mjs against a throwaway LOCAL D1 (never remote).
// Usage: node tests/worker/bootstrap-admin.test.mjs  (or npm run test:worker)
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";

const REPO = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), "cosmeo-test-"));
process.on("exit", () => { try { fs.rmSync(STATE, { recursive: true, force: true }); } catch { /* best effort */ } });
fs.rmSync(STATE, { recursive: true, force: true });
const W = path.join(REPO, "node_modules/wrangler/bin/wrangler.js");
const wenv = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" };
const run = (...a) => spawnSync(process.execPath, [W, ...a, "--local", "--persist-to", STATE], { cwd: REPO, env: wenv, encoding: "utf8" });
const m = run("d1", "migrations", "apply", "DB"); if (m.status !== 0) { console.log(m.stdout + m.stderr); process.exit(1); }

const { bootstrapAdmin, validateInput, buildBootstrapSql } = await import(pathToFileURL(path.join(REPO, "scripts/bootstrap-admin.mjs")).href);
const opts = { target: "--local", persistTo: STATE };
const PW = "bootstrap-strong-pw-77"; // test value only
const results = [];
async function test(id, name, fn) {
  try { await fn(); results.push(true); console.log(`PASS ${id} ${name}`); }
  catch (e) { results.push(false); console.log(`FAIL ${id} ${name}\n     ${String(e.message || e).split("\n").slice(0, 6).join("\n     ")}`); }
}
const q = (sql) => { const r = spawnSync(process.execPath, [W, "d1", "execute", "DB", "--local", "--persist-to", STATE, "--json", "--command", sql], { cwd: REPO, env: wenv, encoding: "utf8" }); return JSON.parse(r.stdout.slice(r.stdout.indexOf("[")))[0].results; };

await test("B1", "input validation: bad email, bad username, short password, password = email → refused before touching the DB", async () => {
  assert.ok(validateInput({ email: "nope", username: "boss", password: PW }).error);
  assert.ok(validateInput({ email: "a@b.co", username: "b", password: PW }).error);
  assert.ok(validateInput({ email: "a@b.co", username: "bad name", password: PW }).error);
  assert.ok(validateInput({ email: "a@b.co", username: "boss", password: "eleven-char" }).error);
  assert.ok(validateInput({ email: "longaddress@example.com", username: "boss", password: "LongAddress@example.com" }).error);
  assert.ok(validateInput({ email: "x'); DROP TABLE users;--@a.co", username: "boss", password: PW }).error, "quotes refused");
  assert.deepEqual(validateInput({ email: " Owner@Example.com ", username: "owner", password: PW }), { email: "owner@example.com", username: "owner" });
});
await test("B2", "the SQL itself refuses to promote existing rows or create a second admin", async () => {
  const sql = buildBootstrapSql({ email: "e@x.co", username: "u", passwordHash: "h" });
  assert.match(sql, /NOT EXISTS \(SELECT 1 FROM users WHERE is_admin = 1 OR access_status = 'ADMIN'\)/);
  assert.match(sql, /NOT EXISTS \(SELECT 1 FROM users WHERE email = 'e@x.co' OR username = 'u'\)/);
  assert.doesNotMatch(sql, /UPDATE users/);
});
await test("B3", "email already registered (squatter) → refused, squatter row untouched, no admin", async () => {
  q("INSERT INTO users (username, email, password_hash) VALUES ('squatter', 'owner@example.com', 'x')");
  await assert.rejects(bootstrapAdmin({ email: "owner@example.com", username: "owner", password: PW }, opts), /already exists/);
  const [row] = q("SELECT is_admin, access_status, email_verified FROM users WHERE email = 'owner@example.com'");
  assert.deepEqual(row, { is_admin: 0, access_status: "WAITLIST", email_verified: 0 });
  q("DELETE FROM users");
});
await test("B4", "creates the first admin: is_admin 1, ADMIN, verified, PBKDF2 hash that verifies, bootstrap audit row; no temp file left", async () => {
  const before = fs.readdirSync(process.env.TEMP || process.env.TMP || "/tmp").filter((f) => f.startsWith("cosmeo-bootstrap-"));
  const r = await bootstrapAdmin({ email: "Owner@Example.com", username: "owner", password: PW }, opts);
  assert.equal(r.email, "owner@example.com");
  const [u] = q("SELECT id, is_admin, access_status, email_verified, google_id, password_hash, session_version FROM users");
  assert.deepEqual([u.is_admin, u.access_status, u.email_verified, u.google_id, u.session_version], [1, "ADMIN", 1, null, 0]);
  const { verifyPassword } = await import(pathToFileURL(path.join(REPO, "worker/lib/passwords.js")).href);
  assert.ok(await verifyPassword(PW, u.password_hash)); assert.ok(!u.password_hash.includes(PW));
  const [log] = q("SELECT event, user_id, email, reason FROM admin_auth_log");
  assert.deepEqual(log, { event: "bootstrap", user_id: u.id, email: "owner@example.com", reason: "bootstrap_script" });
  const after = fs.readdirSync(process.env.TEMP || process.env.TMP || "/tmp").filter((f) => f.startsWith("cosmeo-bootstrap-"));
  assert.deepEqual(after, before, "temporary SQL folder removed");
});
await test("B5", "second run (any email) → refused: an admin already exists; still exactly one admin", async () => {
  await assert.rejects(bootstrapAdmin({ email: "second@example.com", username: "second", password: PW }, opts), /admin already exists/);
  assert.equal(q("SELECT count(*) AS n FROM users")[0].n, 1);
});
await test("B6", "the bootstrapped admin signs in at the real admin gate and reads /api/admin/stats", async () => {
  const req = createRequire(path.join(REPO, "package.json"));
  const { getPlatformProxy } = await import(pathToFileURL(req.resolve("wrangler")).href);
  const proxy = await getPlatformProxy({ configPath: path.join(REPO, "wrangler.jsonc"), persist: { path: path.join(STATE, "v3") } });
  try {
    const { createApp } = await import(pathToFileURL(path.join(REPO, "worker/app.js")).href);
    const app = createApp();
    const env = { ...proxy.env, JWT_SECRET: "test-only-jwt-secret-0123456789abcdef-xyz" };
    const post = (p, body, token) => app.fetch(new Request("http://localhost" + p, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.9.9.9", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} });
    const r = await post("/api/auth/admin/login", { email: "owner@example.com", password: PW });
    assert.equal(r.status, 200, await r.clone().text());
    const { token } = await r.json();
    const s = await post("/api/admin/stats", undefined, token);
    assert.equal(s.status, 200); assert.equal((await s.json()).totalUsers, 1);
  } finally { await proxy.dispose(); }
});

fs.rmSync(STATE, { recursive: true, force: true });
const passed = results.filter(Boolean).length;
console.log(`\nBootstrap tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
