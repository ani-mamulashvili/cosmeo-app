// Auth v3 tests (password-only admin gate, session versions, hashed one-time
// tokens, no Google): the REAL Worker app (worker/app.js) against a REAL local
// D1 (all migrations applied with wrangler) and local R2 via getPlatformProxy.
// Emails are captured by intercepting the Resend HTTPS call (no network).
// Usage: node tests/worker/auth.test.mjs  (or npm run test:worker)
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
const sharp = (await import(pathToFileURL(req.resolve("sharp")).href)).default;
const { getPlatformProxy } = await import(pathToFileURL(req.resolve("wrangler")).href);
const proxy = await getPlatformProxy({ configPath: path.join(REPO, "wrangler.jsonc"), remoteBindings: false, persist: { path: path.join(STATE, "v3") } });
const { DB, MEDIA } = proxy.env;
const { createApp } = await imp("worker/app.js");
const { hashPassword } = await imp("worker/lib/passwords.js");
const { sign } = await import(pathToFileURL(req.resolve("hono/jwt")).href);

const app = createApp();
const SECRET = "test-only-jwt-secret-0123456789abcdef-xyz"; // test value only
const baseEnv = () => ({ DB, MEDIA, JWT_SECRET: SECRET, CLIENT_URL: "https://www.cosmeo.shop", PUBLIC_LAUNCH: "false" });
const mailEnv = () => ({ ...baseEnv(), RESEND_API_KEY: "re_test_not_a_real_key" });
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p), passThroughOnException() {} };
let ipN = 1;
async function call(method, p, body, token, opts = {}) {
  const headers = { "CF-Connecting-IP": opts.ip || `10.2.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}`, "User-Agent": "auth-v3-test" };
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
// Runs fn with the Resend call intercepted; returns the emails "sent".
async function withMail(fn) {
  const realFetch = globalThis.fetch; const sent = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://api.resend.com/")) {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: "email_test" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return realFetch(url, init);
  };
  try { await fn(); } finally { globalThis.fetch = realFetch; }
  return sent;
}
const tokenFrom = (mail) => mail.text.match(/token=([0-9a-f]+)/)[1];
const payloadOf = (jwt) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));
const one = (sql, ...b) => DB.prepare(sql).bind(...b).first();
const exec = (sql, ...b) => DB.prepare(sql).bind(...b).run();
const count = async (table) => (await DB.prepare(`SELECT count(*) AS n FROM ${table}`).first()).n;
async function resetDb() {
  for (const t of ["message_attachments", "messages", "reports", "reviews", "favorites", "listing_images", "conversations", "listings", "notifications", "auth_tokens", "account_deletion_log", "waitlist", "invite_codes", "app_settings", "rate_limits", "admin_auth_log", "account_signals", "revoked_sessions", "users"]) await exec(`DELETE FROM ${t}`);
}
async function newUser(f) {
  const cols = Object.keys(f); const vals = Object.values(f);
  return one(`INSERT INTO users (${cols.join(",")}) VALUES (${cols.map((_, i) => "?" + (i + 1)).join(",")}) RETURNING *`, ...vals);
}
const byId = (id) => one("SELECT * FROM users WHERE id = ?1", id);
const ADMIN_EMAIL = "admin@example.com";
const STRONG = "admin-strong-pw-42"; // 18 chars, test value
const GENERIC = { error: "Invalid email or password" };
async function makeAdmin(fields = {}) {
  return newUser({ username: "boss", email: ADMIN_EMAIL, password_hash: await hashPassword(STRONG), email_verified: 1, is_admin: 1, access_status: "ADMIN", ...fields });
}
const gate = (email, password, opts) => call("POST", "/api/auth/admin/login", { email, password }, undefined, opts);
const stats = (token) => call("GET", "/api/admin/stats", undefined, token);
const lastAudit = () => one("SELECT * FROM admin_auth_log ORDER BY id DESC LIMIT 1");

const results = [];
async function test(id, name, fn) {
  try { await fn(); results.push(true); console.log(`PASS ${id} ${name}`); }
  catch (e) { results.push(false); console.log(`FAIL ${id} ${name}\n     ${String(e.message || e).split("\n").slice(0, 6).join("\n     ")}`); }
}

// ═══ Admin gate ═════════════════════════════════════════════════════════════
await test("A1", "full admin signs in at the gate → 8-hour ADMIN-scoped token; /api/admin/stats works and counts correctly; audit row", async () => {
  await resetDb();
  const a = await makeAdmin();
  const r = await gate("ADMIN@Example.com", STRONG);
  assert.equal(r.status, 200, r.text); assert.equal(r.body.user.id, a.id); assert.equal(r.body.user.is_admin, true);
  for (const k of ["password_hash", "session_version", "google_id"]) assert.equal(r.body.user[k], undefined, k + " not exposed");
  const p = payloadOf(r.body.token);
  assert.equal(p.scope, "admin"); assert.equal(p.userId, a.id); assert.equal(p.sv, 0);
  assert.ok(p.exp - p.iat === 8 * 3600, "admin session lasts exactly 8 hours");
  // data for the counters
  const u2 = await newUser({ username: "seller", email: "s@example.com" });
  await newUser({ username: "gone", email: "g@example.com", deleted_at: new Date().toISOString() });
  await exec("INSERT INTO listings (seller_id, title) VALUES (?1, 'A'), (?1, 'B')", u2.id);
  await exec("INSERT INTO listings (seller_id, title, status, is_active) VALUES (?1, 'Sold', 'sold', 0), (?1, 'Del', 'deleted', 0)", u2.id);
  await exec("INSERT INTO reports (reporter_id, reason) VALUES (?1, 'spam'), (?1, 'fake')", u2.id);
  await exec("INSERT INTO reports (reporter_id, reason, status) VALUES (?1, 'old', 'resolved')", u2.id);
  await exec("INSERT INTO waitlist (email) VALUES ('w1@example.com'), ('w2@example.com'), ('w3@example.com')");
  const s = await stats(r.body.token);
  assert.equal(s.status, 200, s.text);
  assert.deepEqual(s.body, { totalUsers: 2, totalListings: 3, activeListings: 2, openReports: 2, waitlistCount: 3 });
  const log = await lastAudit();
  assert.equal(log.event, "login_success"); assert.equal(log.user_id, a.id); assert.equal(log.email, ADMIN_EMAIL); assert.equal(log.user_agent, "auth-v3-test"); assert.ok(log.ip);
});
await test("A2", "ordinary /login with an admin account → USER-scoped 30-day token, which /api/admin refuses (403)", async () => {
  await resetDb(); await makeAdmin();
  const r = await call("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: STRONG });
  assert.equal(r.status, 200); const p = payloadOf(r.body.token);
  assert.equal(p.scope, "user"); assert.equal(p.exp - p.iat, 30 * 24 * 3600);
  assert.deepEqual((await stats(r.body.token)).body, { error: "Forbidden" });
  assert.equal((await stats(r.body.token)).status, 403);
});
await test("A3", "EVERY gate refusal is the same 401 with no token; the real reason goes only to admin_auth_log", async () => {
  const cases = [
    ["unknown account", async () => {}, "nobody@example.com", STRONG, "no_account"],
    ["wrong password", () => makeAdmin(), ADMIN_EMAIL, "wrong-password-xyz", "bad_password"],
    ["ordinary user, right password", () => newUser({ username: "joe", email: "joe@example.com", password_hash: null }).then(async (u) => exec("UPDATE users SET password_hash = ?2, access_status = 'VIP', email_verified = 1 WHERE id = ?1", u.id, await hashPassword(STRONG))), "joe@example.com", STRONG, "not_admin"],
    ["is_admin=1 but access_status VIP", () => makeAdmin({ access_status: "VIP" }), ADMIN_EMAIL, STRONG, "not_admin"],
    ["access_status ADMIN but is_admin=0", () => makeAdmin({ is_admin: 0 }), ADMIN_EMAIL, STRONG, "not_admin"],
    ["unverified admin", () => makeAdmin({ email_verified: 0 }), ADMIN_EMAIL, STRONG, "unverified"],
    ["banned admin", () => makeAdmin({ is_banned: 1 }), ADMIN_EMAIL, STRONG, "banned"],
    ["deleted admin", () => makeAdmin({ deleted_at: new Date().toISOString() }), ADMIN_EMAIL, STRONG, "deleted"],
    ["admin without a password", () => makeAdmin({ password_hash: null }), ADMIN_EMAIL, STRONG, "no_password"],
    ["admin with a short (<12) password", async () => makeAdmin({ password_hash: await hashPassword("short-pw11") }), ADMIN_EMAIL, "short-pw11", "short_password"],
  ];
  for (const [label, setup, email, pw, reason] of cases) {
    await resetDb(); await setup();
    const r = await gate(email, pw);
    assert.equal(r.status, 401, label); assert.deepEqual(r.body, GENERIC, label);
    assert.equal((await lastAudit())?.reason, reason, label + " → audit reason");
    assert.equal((await lastAudit()).event, "login_failure", label);
  }
});
await test("A4", "gate limits: 5 per ACCOUNT per 15 min (even from new IPs, even with the right password) and 10 per IP; refusals audited as rate_limited", async () => {
  await resetDb(); await makeAdmin();
  for (let i = 0; i < 5; i++) assert.equal((await gate(ADMIN_EMAIL, "guess-" + i + "-xxxxxx", { ip: `192.0.2.${i + 1}` })).status, 401);
  const locked = await gate(ADMIN_EMAIL, STRONG, { ip: "192.0.2.99" });
  assert.equal(locked.status, 429); assert.equal(locked.body.token, undefined); assert.ok(Number(locked.headers.get("Retry-After")) > 0);
  assert.equal((await lastAudit()).reason, "rate_limited");
  await exec("UPDATE rate_limits SET window_start = window_start - ?1", 16 * 60 * 1000);
  assert.equal((await gate(ADMIN_EMAIL, STRONG, { ip: "192.0.2.100" })).status, 200, "works again after the window");
  await resetDb(); await makeAdmin();
  for (let i = 0; i < 10; i++) await gate(`probe${i}@example.com`, "whatever-123456", { ip: "198.51.100.50" });
  assert.equal((await gate(ADMIN_EMAIL, STRONG, { ip: "198.51.100.50" })).status, 429, "11th request from one IP refused");
  assert.equal((await gate(ADMIN_EMAIL, STRONG, { ip: "198.51.100.51" })).status, 200, "other IP unaffected");
});
await test("A5", "admin logout revokes the admin token AND the account's other sessions; user-scoped token cannot call it", async () => {
  await resetDb(); const a = await makeAdmin();
  const adminTok = (await gate(ADMIN_EMAIL, STRONG)).body.token;
  const userTok = (await call("POST", "/api/auth/login", { email: ADMIN_EMAIL, password: STRONG })).body.token;
  assert.equal((await call("POST", "/api/auth/admin/logout", undefined, userTok)).status, 403, "user scope may not use admin logout");
  const out = await call("POST", "/api/auth/admin/logout", undefined, adminTok);
  assert.equal(out.status, 200); assert.deepEqual(out.body, { success: true });
  assert.equal((await byId(a.id)).session_version, 1);
  assert.equal((await stats(adminTok)).status, 401); assert.equal((await call("GET", "/api/auth/me", undefined, userTok)).status, 401);
  assert.equal((await lastAudit()).event, "logout");
  const again = await gate(ADMIN_EMAIL, STRONG); assert.equal(payloadOf(again.body.token).sv, 1);
  assert.equal((await stats(again.body.token)).status, 200, "a fresh admin login works");
});
await test("A5b", "SEC-3: /logout ends THIS token on the server (other devices stay in; only a hash is stored; expired rows cleaned); /logout-all ends every session", async () => {
  await resetDb(); await exec("INSERT INTO invite_codes (code) VALUES ('PRIVATE1')");
  const reg = await call("POST", "/api/auth/register", { username: "twodev", email: "two@example.com", password: "pw123456", inviteCode: "PRIVATE1" });
  const phone = reg.body.token;
  const laptop = (await call("POST", "/api/auth/login", { email: "two@example.com", password: "pw123456" })).body.token;
  const laptop2 = (await call("POST", "/api/auth/login", { email: "two@example.com", password: "pw123456" })).body.token;
  assert.notEqual(laptop, laptop2, "two logins in the same second are still different tokens");
  assert.equal((await call("POST", "/api/auth/logout")).status, 401, "needs a login");
  await exec("INSERT INTO revoked_sessions (token_hash, expires_at) VALUES (?1, 1)", "a".repeat(64)); // long expired
  assert.deepEqual((await call("POST", "/api/auth/logout", undefined, phone)).body, { success: true });
  assert.equal((await call("GET", "/api/auth/me", undefined, phone)).status, 401, "the logged-out token no longer works");
  assert.equal((await call("GET", "/api/listings", undefined, phone)).status, 401, "…anywhere");
  assert.equal((await call("POST", "/api/auth/logout", undefined, phone)).status, 401, "logging out twice is refused");
  assert.equal((await call("GET", "/api/auth/me", undefined, laptop)).status, 200, "other device still logged in");
  const rows = (await DB.prepare("SELECT * FROM revoked_sessions").all()).results;
  assert.equal(rows.length, 1, "expired row cleaned up"); assert.match(rows[0].token_hash, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(rows).includes(phone.split(".")[2]), "raw token not stored");
  assert.equal(rows[0].expires_at, payloadOf(phone).exp);
  assert.deepEqual((await call("POST", "/api/auth/logout-all", undefined, laptop)).body, { success: true });
  for (const tk of [laptop, laptop2]) assert.equal((await call("GET", "/api/auth/me", undefined, tk)).status, 401, "every session ended");
  const fresh = await call("POST", "/api/auth/login", { email: "two@example.com", password: "pw123456" });
  assert.equal((await call("GET", "/api/auth/me", undefined, fresh.body.token)).status, 200, "a new login works");
});
await test("A6", "DB trigger: ban / demotion (is_admin or access_status) / un-verify / delete / password change each revoke admin tokens; reversing does NOT revive them", async () => {
  const changes = [
    ["ban", "UPDATE users SET is_banned = 1 WHERE id = ?1", "UPDATE users SET is_banned = 0 WHERE id = ?1"],
    ["is_admin → 0", "UPDATE users SET is_admin = 0 WHERE id = ?1", "UPDATE users SET is_admin = 1 WHERE id = ?1"],
    ["access_status → VIP", "UPDATE users SET access_status = 'VIP' WHERE id = ?1", "UPDATE users SET access_status = 'ADMIN' WHERE id = ?1"],
    ["un-verify email", "UPDATE users SET email_verified = 0 WHERE id = ?1", "UPDATE users SET email_verified = 1 WHERE id = ?1"],
    ["delete", "UPDATE users SET deleted_at = '2026-01-01T00:00:00.000Z' WHERE id = ?1", "UPDATE users SET deleted_at = NULL WHERE id = ?1"],
    ["password change", "UPDATE users SET password_hash = password_hash || '' WHERE id = ?1 AND 0", null],
  ];
  for (const [label, doIt, undo] of changes) {
    await resetDb(); const a = await makeAdmin();
    const tok = (await gate(ADMIN_EMAIL, STRONG)).body.token;
    assert.equal((await stats(tok)).status, 200, label + ": before");
    if (label === "password change") await exec("UPDATE users SET password_hash = ?2 WHERE id = ?1", a.id, await hashPassword("another-strong-pw-1"));
    else await exec(doIt, a.id);
    assert.equal((await stats(tok)).status, 401, label + ": revoked");
    if (undo) { await exec(undo, a.id); assert.equal((await stats(tok)).status, 401, label + ": still revoked after reversing"); }
  }
  // unrelated updates do NOT revoke
  await resetDb(); const b = await makeAdmin();
  const tok = (await gate(ADMIN_EMAIL, STRONG)).body.token;
  await exec("UPDATE users SET bio = 'hello', location = 'Tbilisi', avatar_url = '/api/media/x.png' WHERE id = ?1", b.id);
  assert.equal((await stats(tok)).status, 200, "profile edits keep the session");
});
await test("A7", "/api/admin access matrix: no token 401; bad token 401; user token 403 (also on unknown paths — no route map leak); admin token → unknown path JSON 404", async () => {
  await resetDb(); await makeAdmin();
  await call("POST", "/api/auth/register", { username: "plainvip", email: "vip@example.com", password: "pw123456" });
  await exec("UPDATE users SET access_status = 'VIP' WHERE email = 'vip@example.com'");
  const vipTok = (await call("POST", "/api/auth/login", { email: "vip@example.com", password: "pw123456" })).body.token;
  const adminTok = (await gate(ADMIN_EMAIL, STRONG)).body.token;
  assert.equal((await stats()).status, 401);
  assert.equal((await stats("not.a.token")).status, 401);
  assert.equal((await stats(vipTok)).status, 403);
  assert.equal((await call("GET", "/api/admin/users", undefined, vipTok)).status, 403);
  assert.equal((await call("DELETE", "/api/admin/listings/1", undefined, vipTok)).status, 403);
  const nf = await call("GET", "/api/admin/no-such-route", undefined, adminTok);
  assert.equal(nf.status, 404); assert.deepEqual(nf.body, { error: "Not found" });
});
await test("A8", "forged admin claims: right secret but non-admin user → 403; wrong sv / missing sv / missing exp / bad scope → 401", async () => {
  await resetDb(); await makeAdmin();
  const u = await newUser({ username: "joe", email: "joe@example.com", access_status: "VIP", email_verified: 1 });
  const now = Math.floor(Date.now() / 1000);
  const forged = await sign({ userId: u.id, sv: 0, scope: "admin", iat: now, exp: now + 3600 }, SECRET, "HS256");
  assert.equal((await stats(forged)).status, 403, "admin scope alone is not enough");
  const admin = await one("SELECT id FROM users WHERE email = ?1", ADMIN_EMAIL);
  for (const [label, claims] of [
    ["wrong sv", { userId: admin.id, sv: 5, scope: "admin", iat: now, exp: now + 3600 }],
    ["missing sv", { userId: admin.id, scope: "admin", iat: now, exp: now + 3600 }],
    ["missing exp", { userId: admin.id, sv: 0, scope: "admin", iat: now }],
    ["scope superadmin", { userId: admin.id, sv: 0, scope: "superadmin", iat: now, exp: now + 3600 }],
    ["no scope", { userId: admin.id, sv: 0, iat: now, exp: now + 3600 }],
  ]) assert.equal((await stats(await sign(claims, SECRET, "HS256"))).status, 401, label);
});
await test("A9", "Google is gone: /api/auth/google and /api/auth/admin-google → 404 JSON; /api/config has no googleClientId", async () => {
  await resetDb();
  for (const p of ["/api/auth/google", "/api/auth/admin-google"]) {
    const r = await call("POST", p, { credential: "x" }); assert.equal(r.status, 404, p); assert.deepEqual(r.body, { error: "Not found" });
  }
  const cfg = await call("GET", "/api/config");
  assert.deepEqual(cfg.body, { waitlistEnabled: true, turnstileSiteKey: null, payments: { enabled: false } });
});
await test("A10", "ATTACK: registering the admin's email gives nothing — WAITLIST, user scope, gate refuses (not_admin), nothing promoted", async () => {
  await resetDb();
  const reg = await call("POST", "/api/auth/register", { username: "attacker", email: ADMIN_EMAIL, password: "attacker-long-pw-1" });
  assert.equal(reg.status, 201); assert.equal(reg.body.user.access_status, "WAITLIST"); assert.notEqual(reg.body.user.is_admin, true);
  const g = await gate(ADMIN_EMAIL, "attacker-long-pw-1");
  assert.equal(g.status, 401); assert.equal((await lastAudit()).reason, "not_admin");
  assert.equal((await one("SELECT count(*) AS n FROM users WHERE is_admin = 1 OR access_status = 'ADMIN'")).n, 0);
  assert.equal((await call("PATCH", "/api/auth/me", { is_admin: true, access_status: "ADMIN" }, reg.body.token)).status, 400, "no self-promotion via profile update");
  assert.equal((await byId(reg.body.user.id)).is_admin, 0);
});
await test("A11", "audit log and console never contain the password; console never contains the IP", async () => {
  await resetDb(); await makeAdmin();
  const logs = []; const orig = { log: console.log, warn: console.warn, error: console.error };
  for (const k of ["log", "warn", "error"]) console[k] = (...a) => logs.push(a.join(" "));
  try {
    await gate(ADMIN_EMAIL, "secret-guess-123456", { ip: "203.0.113.77" });
    await gate(ADMIN_EMAIL, STRONG, { ip: "203.0.113.77" });
  } finally { Object.assign(console, orig); }
  const rows = JSON.stringify((await DB.prepare("SELECT * FROM admin_auth_log").all()).results);
  for (const s of ["secret-guess-123456", STRONG]) { assert.ok(!rows.includes(s), "password in audit log"); assert.ok(!logs.join("|").includes(s), "password in console"); }
  assert.ok(!logs.join("|").includes("203.0.113.77"), "IP in console: " + logs.join(" | "));
  assert.ok(rows.includes("203.0.113.77"), "IP is kept in the audit table");
});
await test("A12", "admin password reset by email: new password <12 → 400; ≥12 → works at the gate; old sessions revoked", async () => {
  await resetDb(); await makeAdmin();
  const oldTok = (await gate(ADMIN_EMAIL, STRONG)).body.token;
  const mail = await withMail(() => call("POST", "/api/auth/forgot-password", { email: ADMIN_EMAIL }, undefined, { env: mailEnv() }));
  assert.equal(mail.length, 1); const t = tokenFrom(mail[0]);
  const weak = await call("POST", "/api/auth/reset-password", { token: t, password: "eleven-char" });
  assert.equal(weak.status, 400); assert.match(weak.body.error, /at least 12 characters/);
  const ok = await call("POST", "/api/auth/reset-password", { token: t, password: "brand-new-admin-pw" });
  assert.equal(ok.status, 200); assert.equal(payloadOf(ok.body.token).scope, "user", "reset never hands out an admin session");
  assert.equal((await call("GET", "/api/auth/me", undefined, ok.body.token)).status, 200, "the token returned by reset is current");
  assert.equal((await stats(oldTok)).status, 401, "old admin session revoked");
  assert.equal((await gate(ADMIN_EMAIL, "brand-new-admin-pw")).status, 200);
  assert.equal((await gate(ADMIN_EMAIL, STRONG)).status, 401);
});

// ═══ One-time tokens are stored hashed ═══════════════════════════════════════
await test("H1", "verification + reset tokens: DB holds only a SHA-256 hash; the emailed token works once; the stored hash itself is useless", async () => {
  await resetDb();
  const mails = await withMail(() => call("POST", "/api/auth/register", { username: "hashy", email: "hashy@example.com", password: "pw123456" }, undefined, { env: mailEnv() }));
  const vt = tokenFrom(mails[0]);
  const row = await one("SELECT * FROM auth_tokens WHERE type = 'email_verification'");
  assert.equal(row.token, undefined, "no plaintext column"); assert.match(row.token_hash, /^[0-9a-f]{64}$/); assert.notEqual(row.token_hash, vt);
  const expected = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(vt))).toString("hex");
  assert.equal(row.token_hash, expected);
  assert.equal((await call("POST", "/api/auth/verify-email", { token: row.token_hash })).status, 400, "the hash is not a usable token");
  const v = await call("POST", "/api/auth/verify-email", { token: vt });
  assert.equal(v.status, 200); assert.equal(v.body.user.email_verified, true);
  // Single use: opening it again signs nobody in (no token), it only says "already verified".
  const again = await call("POST", "/api/auth/verify-email", { token: vt });
  assert.deepEqual([again.status, again.body], [200, { success: true, already_verified: true }], "single use");
  const r = await withMail(() => call("POST", "/api/auth/forgot-password", { email: "hashy@example.com" }, undefined, { env: mailEnv() }));
  const rt = tokenFrom(r[0]);
  assert.equal((await call("POST", "/api/auth/validate-reset-token", { token: rt })).body.valid, true);
  assert.equal((await call("POST", "/api/auth/validate-reset-token", { token: (await one("SELECT token_hash FROM auth_tokens WHERE type = 'password_reset'")).token_hash })).body.valid, false);
  await exec("UPDATE auth_tokens SET expires_at = '2000-01-01T00:00:00.000Z' WHERE type = 'password_reset'");
  assert.equal((await call("POST", "/api/auth/reset-password", { token: rt, password: "newpass123" })).status, 400, "expired");
});
await test("H2", "password reset revokes every older session; a token for a deleted account's reset link is refused", async () => {
  await resetDb();
  const reg = await call("POST", "/api/auth/register", { username: "resetter", email: "r@example.com", password: "oldpass1" });
  const t1 = reg.body.token;
  const mail = await withMail(() => call("POST", "/api/auth/forgot-password", { email: "r@example.com" }, undefined, { env: mailEnv() }));
  const ok = await call("POST", "/api/auth/reset-password", { token: tokenFrom(mail[0]), password: "newpass1" });
  assert.equal(ok.status, 200);
  assert.equal((await call("GET", "/api/auth/me", undefined, t1)).status, 401, "old session revoked");
  assert.equal((await call("GET", "/api/auth/me", undefined, ok.body.token)).status, 200);
  assert.equal((await call("POST", "/api/auth/login", { email: "r@example.com", password: "oldpass1" })).status, 401);
  const m2 = await withMail(() => call("POST", "/api/auth/forgot-password", { email: "r@example.com" }, undefined, { env: mailEnv() }));
  await exec("UPDATE users SET deleted_at = '2026-01-01T00:00:00.000Z' WHERE email = 'r@example.com'");
  assert.equal((await call("POST", "/api/auth/reset-password", { token: tokenFrom(m2[0]), password: "hijack123" })).status, 400);
});

// ═══ Regressions: register / login / sessions / limits / gate ════════════════
await test("R1", "register: WAITLIST/unverified, session_version in token; active code → VIP; duplicates → 409; PBKDF2 hash stored", async () => {
  await resetDb(); await exec("INSERT INTO invite_codes (code) VALUES ('PRIVATE1')");
  const a = await call("POST", "/api/auth/register", { username: "plain", email: "Plain@Example.com", password: "plainpw1" });
  assert.equal(a.status, 201); assert.equal(a.body.user.access_status, "WAITLIST"); assert.equal(a.body.user.email_verified, false); assert.equal(a.body.user.email, "plain@example.com");
  assert.equal(a.body.user.session_version, undefined); assert.deepEqual([payloadOf(a.body.token).sv, payloadOf(a.body.token).scope], [0, "user"]);
  assert.equal((await call("POST", "/api/auth/register", { username: "invited", email: "invited@example.com", password: "invitedpw1", inviteCode: "PRIVATE1" })).body.user.access_status, "VIP");
  assert.deepEqual((await call("POST", "/api/auth/register", { username: "plain2", email: "PLAIN@example.com", password: "plainpw1" })).body, { error: "email_taken" });
  assert.deepEqual((await call("POST", "/api/auth/register", { username: "plain", email: "new@example.com", password: "plainpw1" })).body, { error: "username_taken" });
  assert.match((await one("SELECT password_hash FROM users WHERE username = 'plain'")).password_hash, /^pbkdf2_sha256\$100000\$/);
});
await test("R1b", "DB-12: the database refuses usernames that differ only in letter case (insert and rename); parallel sign-ups with Ani / ani → one 201, one 409 username_taken", async () => {
  await resetDb();
  await newUser({ username: "ani", email: "ani@example.com", password_hash: "x" });
  await assert.rejects(newUser({ username: "ANI", email: "ani2@example.com", password_hash: "x" }), /UNIQUE constraint failed: users\.username/);
  const other = await newUser({ username: "nino", email: "nino@example.com", password_hash: "x" });
  await assert.rejects(exec("UPDATE users SET username = 'Ani' WHERE id = ?1", other.id), /UNIQUE constraint failed: users\.username/);
  await resetDb(); await exec("INSERT INTO invite_codes (code) VALUES ('PRIVATE1')");
  const [r1, r2] = await Promise.all([
    call("POST", "/api/auth/register", { username: "Tamari", email: "t1@example.com", password: "pw123456", inviteCode: "PRIVATE1" }),
    call("POST", "/api/auth/register", { username: "tamari", email: "t2@example.com", password: "pw123456", inviteCode: "PRIVATE1" }),
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [201, 409]);
  assert.equal([r1, r2].find((r) => r.status === 409).body.error, "username_taken");
  assert.equal((await one("SELECT count(*) AS n FROM users WHERE username = 'tamari' COLLATE NOCASE")).n, 1);
});
await test("R1c", "SEC-7: resend-verification: 3 emails per hour per account, the 4th → 429 with Retry-After and no email; other accounts unaffected; verified → 400 (not counted)", async () => {
  await resetDb();
  const reg = await call("POST", "/api/auth/register", { username: "slow", email: "slow@example.com", password: "pw123456" });
  const other = await call("POST", "/api/auth/register", { username: "other1", email: "other1@example.com", password: "pw123456" });
  let blocked;
  const sent = await withMail(async () => {
    for (let i = 0; i < 3; i++) assert.equal((await call("POST", "/api/auth/resend-verification", undefined, reg.body.token, { env: mailEnv() })).status, 200, `resend ${i + 1}`);
    blocked = await call("POST", "/api/auth/resend-verification", undefined, reg.body.token, { env: mailEnv() });
    assert.equal((await call("POST", "/api/auth/resend-verification", undefined, other.body.token, { env: mailEnv() })).status, 200, "another account");
  });
  assert.equal(blocked.status, 429); assert.match(blocked.body.error, /Too many emails requested/); assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  assert.equal(sent.length, 4, "3 for the first account + 1 for the other; none for the refused one");
  await exec("UPDATE users SET email_verified = 1 WHERE id = ?1", other.body.user.id);
  const v = await call("POST", "/api/auth/resend-verification", undefined, (await call("POST", "/api/auth/login", { email: "other1@example.com", password: "pw123456" })).body.token);
  assert.equal(v.status, 400);
});
await test("R2", "login: generic 401 for wrong password, unknown, deleted, no-password (old Google) accounts; banned → 403 only after the right password; malformed hash → 401", async () => {
  await resetDb();
  await call("POST", "/api/auth/register", { username: "loginuser", email: "login@example.com", password: "loginpw1" });
  assert.equal((await call("POST", "/api/auth/login", { email: "LOGIN@example.com", password: "loginpw1" })).status, 200);
  for (const [email, pw] of [["login@example.com", "nope1234"], ["ghost@example.com", "nope1234"]]) assert.deepEqual((await call("POST", "/api/auth/login", { email, password: pw })).body, GENERIC);
  await newUser({ username: "nopw", email: "nopw@example.com", email_verified: 1 });
  assert.deepEqual((await call("POST", "/api/auth/login", { email: "nopw@example.com", password: "whatever1" })).body, GENERIC, "no Google hint any more");
  await newUser({ username: "gone", email: "gone@example.com", password_hash: await hashPassword("gonepw12"), deleted_at: new Date().toISOString() });
  assert.deepEqual((await call("POST", "/api/auth/login", { email: "gone@example.com", password: "gonepw12" })).body, GENERIC, "deleted not revealed");
  await newUser({ username: "banned", email: "banned@example.com", password_hash: await hashPassword("bannedpw1"), is_banned: 1 });
  assert.deepEqual((await call("POST", "/api/auth/login", { email: "banned@example.com", password: "wrongpw1" })).body, GENERIC);
  assert.equal((await call("POST", "/api/auth/login", { email: "banned@example.com", password: "bannedpw1" })).status, 403);
  await newUser({ username: "weird", email: "weird@example.com", password_hash: "$2b$10$notpbkdf2" });
  assert.equal((await call("POST", "/api/auth/login", { email: "weird@example.com", password: "whatever1" })).status, 401);
});
await test("R3", "per-ACCOUNT /login limit: 10 tries from 10 IPs, 11th from a new IP → 429", async () => {
  await resetDb();
  await call("POST", "/api/auth/register", { username: "target", email: "t@example.com", password: "targetpw1" });
  for (let i = 0; i < 10; i++) assert.equal((await call("POST", "/api/auth/login", { email: "t@example.com", password: "x" + i + "-guess" }, undefined, { ip: `192.0.2.${i + 1}` })).status, 401);
  assert.equal((await call("POST", "/api/auth/login", { email: "t@example.com", password: "targetpw1" }, undefined, { ip: "192.0.2.200" })).status, 429);
});
await test("S1", "production without JWT_SECRET → 500 before any change; short secret → 500; development without secret works", async () => {
  await resetDb();
  const env = { ...baseEnv(), JWT_SECRET: undefined };
  const r = await call("POST", "/api/auth/register", { username: "nosecret", email: "ns@example.com", password: "pw123456" }, undefined, { env });
  assert.equal(r.status, 500); assert.deepEqual(r.body, { error: "Server is not configured correctly." });
  assert.equal((await gate(ADMIN_EMAIL, STRONG, { env })).status, 500);
  assert.equal((await one("SELECT count(*) AS n FROM users")).n, 0);
  assert.equal((await call("GET", "/api/health", undefined, undefined, { env })).status, 200);
  assert.equal((await call("POST", "/api/auth/login", { email: "a@example.com", password: "x123456" }, undefined, { env: { ...baseEnv(), JWT_SECRET: "short" } })).status, 500);
  const dev = { ...baseEnv(), JWT_SECRET: undefined, APP_ENV: "development" };
  const d = await call("POST", "/api/auth/register", { username: "devuser", email: "dev@example.com", password: "pw123456" }, undefined, { env: dev });
  assert.equal(d.status, 201); assert.equal((await call("GET", "/api/auth/me", undefined, d.body.token, { env: dev })).status, 200);
});
await test("S2", "tokens: tampered, other secret, expired, alg none, string userId → 401; valid → 200", async () => {
  await resetDb();
  const reg = await call("POST", "/api/auth/register", { username: "tok", email: "tok@example.com", password: "pw123456" });
  const id = reg.body.user.id; const now = Math.floor(Date.now() / 1000);
  assert.equal((await call("GET", "/api/auth/me", undefined, reg.body.token)).status, 200);
  const parts = reg.body.token.split("."); const tampered = parts[0] + "." + parts[1].slice(0, -2) + "AA." + parts[2];
  const base = { userId: id, sv: 0, scope: "user", iat: now, exp: now + 3600 };
  const toks = [
    ["tampered", tampered],
    ["other secret", await sign(base, "a-completely-different-secret-1234567890", "HS256")],
    ["expired", await sign({ ...base, iat: now - 7200, exp: now - 3600 }, SECRET, "HS256")],
    ["alg none", Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url") + "." + Buffer.from(JSON.stringify(base)).toString("base64url") + "."],
    ["string userId", await sign({ ...base, userId: String(id) }, SECRET, "HS256")],
  ];
  for (const [label, t] of toks) assert.equal((await call("GET", "/api/auth/me", undefined, t)).status, 401, label);
  assert.equal((await call("GET", "/api/auth/me", undefined, await sign(base, SECRET, "HS256"))).status, 200, "valid control");
});
await test("L1", "login IP limiter 10/15 min; register IP limiter 5/hour", async () => {
  await resetDb();
  for (let i = 0; i < 10; i++) await call("POST", "/api/auth/login", { email: `u${i}@example.com`, password: "nope1234" }, undefined, { ip: "203.0.113.9" });
  const blocked = await call("POST", "/api/auth/login", { email: "z@example.com", password: "nope1234" }, undefined, { ip: "203.0.113.9" });
  assert.equal(blocked.status, 429); assert.ok(Number(blocked.headers.get("Retry-After")) > 0);
  for (let i = 0; i < 5; i++) assert.equal((await call("POST", "/api/auth/register", { username: "r" + i, email: `r${i}@example.com`, password: "pw123456" }, undefined, { ip: "198.51.100.7" })).status, 201);
  assert.equal((await call("POST", "/api/auth/register", { username: "r6", email: "r6@example.com", password: "pw123456" }, undefined, { ip: "198.51.100.7" })).status, 429);
});
await test("G1", "API gate: no token 401; WAITLIST 403; VIP passes; PUBLIC_LAUNCH lets WAITLIST through; ban/delete revoke the token; a current token of a banned account → account_suspended", async () => {
  await resetDb(); await exec("INSERT INTO invite_codes (code) VALUES ('PRIVATE1')");
  const w = await call("POST", "/api/auth/register", { username: "wl", email: "wl@example.com", password: "pw123456" });
  const v = await call("POST", "/api/auth/register", { username: "vip", email: "vip@example.com", password: "pw123456", inviteCode: "PRIVATE1" });
  assert.equal((await call("GET", "/api/listings")).status, 401);
  assert.deepEqual((await call("GET", "/api/listings", undefined, w.body.token)).body, { error: "waitlist_pending" });
  assert.equal((await call("GET", "/api/listings", undefined, v.body.token)).status, 200);
  assert.equal((await call("GET", "/api/listings", undefined, w.body.token, { env: { ...baseEnv(), PUBLIC_LAUNCH: "true" } })).status, 200);
  await exec("UPDATE users SET is_banned = 1 WHERE id = ?1", v.body.user.id);
  assert.equal((await call("GET", "/api/listings", undefined, v.body.token)).status, 401, "ban revoked the session");
  const sv = (await byId(v.body.user.id)).session_version; const now = Math.floor(Date.now() / 1000);
  const current = await sign({ userId: v.body.user.id, sv, scope: "user", iat: now, exp: now + 600 }, SECRET, "HS256");
  assert.deepEqual((await call("GET", "/api/listings", undefined, current)).body, { error: "account_suspended" });
  await exec("UPDATE users SET deleted_at = ?2 WHERE id = ?1", w.body.user.id, new Date().toISOString());
  assert.equal((await call("GET", "/api/listings", undefined, w.body.token)).status, 401);
  for (const p of ["/api/auth/invite/NOPE", "/api/health", "/api/config", "/api/media/none.webp"]) assert.notEqual((await call("GET", p)).status, 401, p + " is public");
});
await test("P1", "/me shape and PATCH /me validation", async () => {
  await resetDb();
  const r = await call("POST", "/api/auth/register", { username: "prof", email: "prof@example.com", password: "pw123456" });
  const me = await call("GET", "/api/auth/me", undefined, r.body.token);
  assert.equal(me.status, 200); assert.equal(me.body.password_hash, undefined); assert.equal(me.body.session_version, undefined);
  for (const k of ["email_verified", "is_admin", "is_verified", "is_banned"]) assert.equal(typeof me.body[k], "boolean", k);
  for (const [b, msg] of [[{ username: "a" }, /at least 2/], [{ username: "bad name!" }, /letters, numbers/], [{}, /No fields/], [{ bio: "x".repeat(201) }, /200 characters/]]) {
    const p = await call("PATCH", "/api/auth/me", b, r.body.token); assert.equal(p.status, 400); assert.match(p.body.error, msg);
  }
  const ok = await call("PATCH", "/api/auth/me", { username: "new.name", bio: "hi", location: "Tbilisi" }, r.body.token);
  assert.equal(ok.status, 200); assert.equal(ok.body.username, "new.name");
  assert.equal((await call("PATCH", "/api/auth/me", { bio: "x".repeat(200) }, r.body.token)).status, 200, "200 characters is fine");
});
await test("P1b", "usernames: 2–15 English letters, numbers, _ and . on sign-up and in Settings; 'Ani' = 'ani'; spaces trimmed; a longer name from before the limit may be kept", async () => {
  await resetDb();
  const reg = (username, n) => call("POST", "/api/auth/register", { username, email: `u${n}@example.com`, password: "pw123456" });
  for (const [name, msg] of [["a", /at least 2/], ["antoniobanderqs3947829292", /15 characters/], ["sixteen_chars_ab", /15 characters/], ["bad name", /letters, numbers/], ["emoji😀", /letters, numbers/], ["ანი", /letters, numbers/]]) {
    const r = await reg(name, Math.random()); assert.equal(r.status, 400, name); assert.match(r.body.error, msg, name);
  }
  assert.equal(await count("users"), 0, "nothing created");
  const ok = await reg("  Ani.Cosplay  ", 1);
  assert.equal(ok.status, 201); assert.equal(ok.body.user.username, "Ani.Cosplay", "spaces trimmed");
  assert.equal((await reg("x".repeat(15), 2)).status, 201, "exactly 15 is fine");
  assert.deepEqual((await reg("ani.cosplay", 3)).body, { error: "username_taken" }, "capital letters don't make a new name");
  // Settings
  const other = await reg("bob", 4);
  assert.equal((await call("PATCH", "/api/auth/me", { username: "ANI.COSPLAY" }, other.body.token)).status, 409);
  assert.match((await call("PATCH", "/api/auth/me", { username: "y".repeat(16) }, other.body.token)).body.error, /15 characters/);
  // an old 25-character name can stay while other fields change, but not be swapped for another long one
  await exec("UPDATE users SET username = ?1 WHERE id = ?2", "legacy_name_with_25_chars", other.body.user.id);
  const keep = await call("PATCH", "/api/auth/me", { username: "legacy_name_with_25_chars", bio: "hello" }, other.body.token);
  assert.equal(keep.status, 200); assert.equal(keep.body.bio, "hello");
  assert.equal((await call("PATCH", "/api/auth/me", { username: "another_name_with_25_char" }, other.body.token)).status, 400);
});
await test("P2c", "cover photo: bytes checked, size limits, old file deleted on change, remove, shown on /me and the public page, gone with the account", async () => {
  await resetDb();
  const r = await call("POST", "/api/auth/register", { username: "cov", email: "cov@example.com", password: "pw123456" });
  // Photo uploads need full access (VIP), not just an account.
  await DB.prepare("UPDATE users SET access_status = 'VIP' WHERE id = ?1").bind(r.body.user.id).run();
  const pic = (w, h, fmt = "webp") => {
    const s = sharp({ create: { width: w, height: h, channels: 3, background: { r: 30, g: 60, b: 200 } } });
    return (fmt === "jpeg" ? s.jpeg() : s.webp()).toBuffer();
  };
  const send = async (buf, type) => { const f = new FormData(); f.append("cover", new Blob([buf], { type }), "c"); return call("POST", "/api/auth/cover", f, r.body.token); };
  assert.equal((await send(new TextEncoder().encode("<svg onload=alert(1)>"), "image/jpeg")).status, 400, "not an image");
  const huge = await send(await pic(3000, 1200), "image/webp");
  assert.equal(huge.status, 400); assert.match(huge.body.error, /dimensions/);
  const up = await send(await pic(1500, 600), "image/webp");
  assert.equal(up.status, 200, up.text); assert.match(up.body.cover_url, /^\/api\/media\/covers\/\d+-\d+-[0-9a-f]{8}\.webp$/);
  assert.equal((await call("GET", "/api/auth/me", undefined, r.body.token)).body.cover_url, up.body.cover_url);
  const up2 = await send(await pic(1200, 500, "jpeg"), "image/jpeg");
  assert.equal(up2.status, 200);
  assert.equal(await MEDIA.head(up.body.cover_url.replace("/api/media/", "")), null, "old cover file deleted");
  const del = await call("DELETE", "/api/auth/cover", undefined, r.body.token);
  assert.equal(del.status, 200); assert.equal(del.body.cover_url, null);
  assert.equal(await MEDIA.head(up2.body.cover_url.replace("/api/media/", "")), null, "removed cover file deleted");
  assert.equal((await call("POST", "/api/auth/cover", undefined, r.body.token)).status, 400, "no file");
  assert.equal((await call("DELETE", "/api/auth/cover")).status, 401, "login needed");
  const up3 = await send(await pic(1000, 400), "image/webp");
  const key3 = up3.body.cover_url.replace("/api/media/", "");
  assert.equal((await call("POST", "/api/auth/delete-account", { confirmation: "DELETE" }, r.body.token)).status, 200);
  assert.equal(await MEDIA.head(key3), null, "cover deleted with the account");
});
await test("P2d", "automatic picture check: UNSAFE refused (nothing stored); SAFE allowed; licence accepted once on first use; AI errors or IMAGE_CHECK=off never block", async () => {
  await resetDb();
  const { _resetForTests, IMAGE_CHECK_MODEL } = await imp("worker/lib/imageCheck.js"); _resetForTests();
  const r = await call("POST", "/api/auth/register", { username: "pics", email: "pics@example.com", password: "pw123456" });
  // Photo uploads need full access (VIP), not just an account.
  await DB.prepare("UPDATE users SET access_status = 'VIP' WHERE id = ?1").bind(r.body.user.id).run();
  const pic = await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 90, g: 90, b: 90 } } }).webp().toBuffer();
  const calls = [];
  let mode = "agree-first";
  const AI = { run: async (model, input) => {
    calls.push(input.prompt === "agree" ? "agree" : "check"); assert.equal(model, IMAGE_CHECK_MODEL);
    if (input.prompt === "agree") return { response: "ok" };
    assert.ok(Array.isArray(input.image) && input.image.length > 100, "the picture is sent");
    if (mode === "agree-first") { mode = "safe"; throw new Error("5016: Prior to using this model, you must submit the prompt 'agree'"); }
    if (mode === "broken") throw new Error("3036: daily free allocation exceeded");
    return { response: mode === "unsafe" ? "UNSAFE" : "SAFE" };
  } };
  const send = (field, path, env) => { const f = new FormData(); f.append(field, new Blob([pic], { type: "image/webp" }), "p"); return call("POST", path, f, r.body.token, { env: { ...baseEnv(), ...env } }); };
  const ok = await send("avatar", "/api/auth/avatar", { AI });
  assert.equal(ok.status, 200, ok.text); assert.deepEqual(calls, ["check", "agree", "check"], "licence accepted once, then checked");
  mode = "unsafe";
  const before = (await MEDIA.list()).objects.length;
  for (const [field, path] of [["avatar", "/api/auth/avatar"], ["cover", "/api/auth/cover"]]) {
    const bad = await send(field, path, { AI });
    assert.equal(bad.status, 400, path); assert.match(bad.body.error, /can't be used on Cosmeo/);
  }
  assert.equal((await MEDIA.list()).objects.length, before, "refused pictures are not stored");
  assert.equal(calls.filter((x) => x === "agree").length, 1, "never asked to agree again");
  mode = "broken";
  assert.equal((await send("cover", "/api/auth/cover", { AI })).status, 200, "an AI failure never blocks an upload");
  mode = "unsafe"; const n = calls.length;
  assert.equal((await send("cover", "/api/auth/cover", { AI, IMAGE_CHECK: "off" })).status, 200, "switched off");
  assert.equal(calls.length, n, "…and the AI is not asked");
  assert.equal((await send("cover", "/api/auth/cover", {})).status, 200, "no AI available (local) → allowed");
});
await test("P2", "avatar upload: bytes checked, stored with real type, old file deleted, media served", async () => {
  await resetDb();
  const r = await call("POST", "/api/auth/register", { username: "ava", email: "ava@example.com", password: "pw123456" });
  // Photo uploads need full access (VIP), not just an account.
  await DB.prepare("UPDATE users SET access_status = 'VIP' WHERE id = ?1").bind(r.body.user.id).run();
  const pic = (w, h, fmt = "webp") => {
    const s = sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 80, b: 160 } } });
    return (fmt === "jpeg" ? s.jpeg() : s.webp()).toBuffer();
  };
  const send = async (buf, type, name = "me") => {
    const f = new FormData(); f.append("avatar", new Blob([buf], { type }), name);
    return call("POST", "/api/auth/avatar", f, r.body.token);
  };
  // Fake bytes (a PNG header only) and a non-image named .jpg are refused.
  const fake = await send(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2]), "image/png", "me.png");
  assert.equal(fake.status, 400); assert.match(fake.body.error, /Unsupported image/);
  const html = await send(new TextEncoder().encode("<html><script>alert(1)</script></html>"), "image/jpeg", "me.jpg");
  assert.equal(html.status, 400);
  // Too many pixels for an avatar.
  const huge = await send(await pic(2000, 1500), "image/webp");
  assert.equal(huge.status, 400); assert.match(huge.body.error, /dimensions/);
  // A real WebP: stored, served with its real type (the declared type is ignored).
  const up = await send(await pic(512, 384), "application/octet-stream");
  assert.equal(up.status, 200, up.text);
  assert.match(up.body.avatar_url, /^\/api\/media\/avatars\/\d+-\d+-[0-9a-f]{8}\.webp$/);
  const got = await call("GET", up.body.avatar_url);
  assert.equal(got.status, 200); assert.equal(got.headers.get("Content-Type"), "image/webp");
  assert.equal(got.headers.get("X-Content-Type-Options"), "nosniff");
  // A second avatar (JPEG) replaces the first, whose file is deleted.
  const up2 = await send(await pic(400, 400, "jpeg"), "image/jpeg");
  assert.equal(up2.status, 200, up2.text); assert.match(up2.body.avatar_url, /\.jpg$/);
  assert.equal((await byId(r.body.user.id)).avatar_url, up2.body.avatar_url);
  assert.equal(await MEDIA.head(up.body.avatar_url.replace("/api/media/", "")), null, "old avatar file deleted");
  // Deleting the account deletes the avatar file too.
  const key2 = up2.body.avatar_url.replace("/api/media/", "");
  assert.ok(await MEDIA.head(key2));
  assert.equal((await call("POST", "/api/auth/delete-account", { confirmation: "DELETE" }, r.body.token)).status, 200);
  assert.equal(await MEDIA.head(key2), null, "avatar file deleted with the account");
});
await test("P3", "account type: cosplayer by default; maker / studio can be chosen; anything else refused", async () => {
  await resetDb();
  const r = await call("POST", "/api/auth/register", { username: "maker1", email: "maker1@example.com", password: "pw123456" });
  assert.equal((await call("GET", "/api/auth/me", undefined, r.body.token)).body.account_type, "cosplayer");
  for (const type of ["maker", "studio", "cosplayer"]) {
    const p = await call("PATCH", "/api/auth/me", { account_type: type }, r.body.token);
    assert.equal(p.status, 200, p.text); assert.equal(p.body.account_type, type);
  }
  for (const bad of ["admin", "", 5, null]) {
    const p = await call("PATCH", "/api/auth/me", { account_type: bad }, r.body.token);
    assert.equal(p.status, 400, String(bad)); assert.equal(p.body.error, "Invalid profile value");
  }
  assert.equal((await byId(r.body.user.id)).account_type, "cosplayer");
});
await test("D1", "delete-account: scrubbed, audit row, sessions revoked, email free again", async () => {
  await resetDb();
  const r = await call("POST", "/api/auth/register", { username: "leaver", email: "leaver@example.com", password: "pw123456" });
  const d = await call("POST", "/api/auth/delete-account", { confirmation: "DELETE" }, r.body.token);
  assert.equal(d.status, 200, d.text);
  const u = await byId(r.body.user.id);
  assert.equal(u.password_hash, null); assert.ok(u.deleted_at); assert.equal(u.session_version, 1);
  assert.equal((await call("GET", "/api/auth/me", undefined, r.body.token)).status, 401);
  assert.equal((await one("SELECT count(*) AS n FROM account_deletion_log")).n, 1);
  const twice = await call("POST", "/api/auth/delete-account", { confirmation: "DELETE" }, r.body.token);
  assert.equal(twice.status, 401, "revoked token cannot delete again");
  assert.equal((await one("SELECT count(*) AS n FROM account_deletion_log")).n, 1, "audit row written once");
  assert.equal((await call("POST", "/api/auth/register", { username: "leaver", email: "leaver@example.com", password: "pw123456" })).status, 201);
});
await test("D2", "admin account deletion needs the email typed; afterwards the admin gate refuses", async () => {
  await resetDb(); await makeAdmin();
  const a = await gate(ADMIN_EMAIL, STRONG);
  const r = await call("POST", "/api/auth/delete-account", { confirmation: "DELETE" }, a.body.token);
  assert.equal(r.status, 400); assert.equal(r.body.error, "admin_confirmation_required");
  const ok = await call("POST", "/api/auth/delete-account", { confirmation: "DELETE", adminConfirmation: " ADMIN@example.com " }, a.body.token);
  assert.equal(ok.status, 200); assert.equal((await one("SELECT was_admin FROM account_deletion_log")).was_admin, 1);
  assert.equal((await stats(a.body.token)).status, 401);
  assert.equal((await gate(ADMIN_EMAIL, STRONG)).status, 401);
});
await test("E1", "email: one Resend call with the link; logs never contain the token or recipient; without a key nothing is sent", async () => {
  await resetDb();
  await call("POST", "/api/auth/register", { username: "mailer", email: "mailer@example.com", password: "pw123456" });
  const logs = []; const orig = { log: console.log, warn: console.warn, error: console.error };
  for (const k of ["log", "warn", "error"]) console[k] = (...a) => logs.push(a.join(" "));
  let mails;
  try { mails = await withMail(() => call("POST", "/api/auth/forgot-password", { email: "mailer@example.com" }, undefined, { env: mailEnv() })); }
  finally { Object.assign(console, orig); }
  assert.equal(mails.length, 1); assert.equal(mails[0].to, "mailer@example.com");
  const tok = tokenFrom(mails[0]);
  assert.ok(mails[0].text.includes(`https://www.cosmeo.shop/reset-password?token=${tok}`));
  assert.ok(!logs.some((l) => l.includes(tok) || l.includes("mailer@example.com")));
  const none = await withMail(() => call("POST", "/api/auth/forgot-password", { email: "mailer@example.com" }));
  assert.equal(none.length, 0, "no key → nothing sent");
});

// ── sign-up protection (migration 0005, worker/lib/accountSignals.js) ───────
const signals = await imp("worker/lib/accountSignals.js");
const reg = (username, email, extra = {}, opts) => call("POST", "/api/auth/register", { username, email, password: "pw123456", ...extra }, undefined, opts);

await test("S1", "one inbox = one account: Gmail dots/+tags and +tags elsewhere count as the same email", async () => {
  await resetDb();
  assert.equal((await reg("anik", "anik@gmail.com")).status, 201);
  for (const variant of ["Ani.K@gmail.com", "a.n.i.k+cosplay@googlemail.com", "ANIK+2@GMAIL.COM"]) {
    const r = await reg("anik_" + variant.length, variant);
    assert.equal(r.status, 409, variant); assert.equal(r.body.error, "email_taken");
  }
  assert.equal((await reg("nino", "nino@outlook.com")).status, 201);
  assert.equal((await reg("nino2", "nino+shop@outlook.com")).body.error, "email_taken");
  assert.equal((await reg("ni.no", "ni.no@outlook.com")).status, 201, "dots only matter for Gmail");
  assert.equal((await reg("anik3", "anik3@gmail.com")).status, 201, "a different inbox is fine");
  // Deleting the account frees the inbox again.
  const login = await call("POST", "/api/auth/login", { email: "anik@gmail.com", password: "pw123456" });
  assert.equal((await call("POST", "/api/auth/delete-account", { confirmation: "DELETE" }, login.body.token)).status, 200);
  assert.equal((await reg("anik_again", "a.nik@gmail.com")).status, 201);
});

await test("S2", "the SQL rule (triggers + backfill) and the JavaScript rule give the same 'same inbox' form", async () => {
  await resetDb();
  const emails = ["Plain@Example.com", "a.b.c@gmail.com", "A.B+x+y@googlemail.com", "x+@yahoo.com", "+only@gmail.com", "dots.stay@mail.ru", "no-at-sign", "two@at@sign.ge", "ა.ბ+გ@gmail.com"];
  for (const [i, email] of emails.entries()) await newUser({ username: `u${i}`, email, password_hash: "x", access_status: "VIP" });
  const check = async (label) => {
    for (const email of emails) {
      const row = await one("SELECT email_canonical FROM users WHERE email = ?1", email);
      assert.equal(row.email_canonical, signals.canonicalEmail(email), `${label}: ${email}`);
    }
  };
  await check("insert trigger");
  await exec("UPDATE users SET email = email || '.ge' WHERE username = 'u0'");
  assert.equal((await one("SELECT email_canonical FROM users WHERE username = 'u0'")).email_canonical, "plain@example.com.ge", "update trigger");
  await exec("UPDATE users SET email = 'Plain@Example.com' WHERE username = 'u0'");
  // The migration's one-off backfill for accounts that existed before it.
  const migration = fs.readFileSync(path.join(REPO, "migrations/0005_signup_protection.sql"), "utf8");
  const backfill = migration.match(/UPDATE users SET email_canonical =[\s\S]*?END;/)[0];
  await exec("UPDATE users SET email_canonical = NULL");
  await exec(backfill.slice(0, -1));
  await check("backfill");
});

await test("S3", "device and network are remembered (scrambled) at sign-up and login; the admin sees linked accounts", async () => {
  await resetDb();
  const device = "11111111-2222-4333-8444-555555555555";
  const a = await reg("main_acc", "main@example.com", { deviceId: device }, { ip: "203.0.113.7" });
  const b = await reg("second_acc", "second@example.com", { deviceId: device }, { ip: "198.51.100.9" });
  const c = await reg("same_wifi", "wifi@example.com", { deviceId: "99999999-2222-4333-8444-555555555555" }, { ip: "203.0.113.7" });
  const d = await reg("stranger", "stranger@example.com", { deviceId: "not a device id!" }, { ip: "192.0.2.44" });
  for (const r of [a, b, c, d]) assert.equal(r.status, 201, r.text);
  const rows = await DB.prepare("SELECT * FROM account_signals").all();
  assert.ok(rows.results.every((r) => /^[0-9a-f]{64}$/.test(r.value_hash)), "only scrambled codes");
  assert.ok(!JSON.stringify(rows.results).includes("203.0.113.7") && !JSON.stringify(rows.results).includes(device), "never the raw IP or device code");
  assert.equal((await one("SELECT count(*) AS n FROM account_signals WHERE user_id = ?1", d.body.user.id)).n, 1, "invalid device code ignored, network kept");
  // Login on the same device again updates last_seen instead of adding rows.
  const before = (await one("SELECT count(*) AS n FROM account_signals")).n;
  assert.equal((await call("POST", "/api/auth/login", { email: "main@example.com", password: "pw123456", deviceId: device }, undefined, { ip: "203.0.113.7" })).status, 200);
  assert.equal((await one("SELECT count(*) AS n FROM account_signals")).n, before);
  // IPv6: the same home connection (/64) with a changing ending counts as one network.
  assert.equal(signals.networkOf("2001:db8:aa:1:1111:2222:3333:4444"), signals.networkOf("2001:0db8:00aa:0001::9"));
  assert.notEqual(signals.networkOf("2001:db8:aa:1::1"), signals.networkOf("2001:db8:aa:2::1"));
  assert.equal(signals.networkOf("::ffff:192.0.2.1"), "192.0.2.1");
  // second_acc also logs in from main_acc's connection: already linked by device,
  // so no extra "same network" line for that pair.
  assert.equal((await call("POST", "/api/auth/login", { email: "second@example.com", password: "pw123456", deviceId: device }, undefined, { ip: "203.0.113.7" })).status, 200);
  // Admin list: who is linked to whom.
  await makeAdmin();
  const tok = (await gate(ADMIN_EMAIL, STRONG)).body.token;
  const list = await call("GET", "/api/admin/users", undefined, tok);
  assert.equal(list.status, 200, list.text);
  const links = Object.fromEntries(list.body.map((u) => [u.username, u.linked_accounts.map((l) => `${l.kind}:${l.username}`).sort()]));
  assert.deepEqual(links.main_acc, ["device:second_acc", "network:same_wifi"]);
  assert.deepEqual(links.second_acc, ["device:main_acc", "network:same_wifi"]);
  assert.deepEqual(links.same_wifi, ["network:main_acc", "network:second_acc"]);
  assert.deepEqual(links.stranger, []);
  // Deleting an account deletes its codes; the link disappears for the others.
  assert.equal((await call("POST", "/api/auth/delete-account", { confirmation: "DELETE" }, b.body.token)).status, 200);
  assert.equal((await one("SELECT count(*) AS n FROM account_signals WHERE user_id = ?1", b.body.user.id)).n, 0);
  const after = await call("GET", "/api/admin/users", undefined, tok);
  assert.deepEqual(after.body.find((u) => u.username === "main_acc").linked_accounts.map((l) => l.username), ["same_wifi"]);
});

await test("S4", "daily job forgets codes not seen for 90 days", async () => {
  await resetDb();
  const u = await newUser({ username: "old", email: "old@example.com", password_hash: "x", access_status: "VIP" });
  const old = new Date(Date.now() - 91 * 86400000).toISOString(), recent = new Date(Date.now() - 89 * 86400000).toISOString();
  await exec("INSERT INTO account_signals (user_id, kind, value_hash, first_seen, last_seen) VALUES (?1, 'device', ?2, ?3, ?3)", u.id, "a".repeat(64), old);
  await exec("INSERT INTO account_signals (user_id, kind, value_hash, first_seen, last_seen) VALUES (?1, 'network', ?2, ?3, ?3)", u.id, "b".repeat(64), recent);
  await signals.pruneSignals(baseEnv());
  const left = await DB.prepare("SELECT kind FROM account_signals").all();
  assert.deepEqual(left.results.map((r) => r.kind), ["network"]);
});

await test("S5", "'I'm human' check: off unless both keys are set; refuses missing/failed tokens; 503 when Cloudflare can't be reached", async () => {
  await resetDb();
  const env = { ...baseEnv(), TURNSTILE_SITE_KEY: "site-key-test", TURNSTILE_SECRET_KEY: "secret-test" };
  assert.equal((await call("GET", "/api/config")).body.turnstileSiteKey, null, "not set up → no check");
  assert.equal((await call("GET", "/api/config", undefined, undefined, { env: { ...baseEnv(), TURNSTILE_SITE_KEY: "site-key-test" } })).body.turnstileSiteKey, null, "half set up → no check");
  assert.equal((await call("GET", "/api/config", undefined, undefined, { env })).body.turnstileSiteKey, "site-key-test");
  const realFetch = globalThis.fetch; const seen = [];
  globalThis.fetch = async (url, init) => {
    if (String(url) !== "https://challenges.cloudflare.com/turnstile/v0/siteverify") return realFetch(url, init);
    const token = init.body.get("response"); seen.push({ secret: init.body.get("secret"), ip: init.body.get("remoteip") });
    if (token === "down") throw new Error("network down");
    return new Response(JSON.stringify(token === "good" ? { success: true } : { success: false, "error-codes": ["invalid-input-response"] }), { headers: { "Content-Type": "application/json" } });
  };
  try {
    const missing = await reg("bot1", "bot1@example.com", {}, { env });
    assert.equal(missing.status, 400); assert.match(missing.body.error, /not a robot/);
    assert.equal((await reg("bot2", "bot2@example.com", { turnstileToken: "bad" }, { env })).status, 400);
    assert.equal((await reg("bot3", "bot3@example.com", { turnstileToken: "down" }, { env })).status, 503);
    const ok = await reg("human", "human@example.com", { turnstileToken: "good" }, { env, ip: "203.0.113.50" });
    assert.equal(ok.status, 201, ok.text);
    assert.equal(seen.at(-1).secret, "secret-test"); assert.equal(seen.at(-1).ip, "203.0.113.50");
    assert.equal((await one("SELECT count(*) AS n FROM users WHERE username LIKE 'bot%'")).n, 0, "no account for refused checks");
    assert.equal((await reg("nocheck", "nocheck@example.com")).status, 201, "without keys sign-up works as before");
  } finally { globalThis.fetch = realFetch; }
});

await proxy.dispose();
const passed = results.filter(Boolean).length;
console.log(`\nAuth v3 tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
