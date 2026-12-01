// Audit fixes, batch 2 (26 Nov 2026): heart counts and views, change
// password / sign out everywhere, 8-character passwords, reserved usernames,
// invite codes with limits (admin Invites tab, personal waitlist invites),
// suspensions with a reason and an end, give a waitlisted account access,
// "mark all read", the daily tidy-up, the deletion log without readable
// emails, a payment that couldn't be applied, bilingual emails.
// The REAL Worker app against a REAL local D1 (all migrations) and local R2
// via getPlatformProxy; nothing is sent to Cloudflare or Resend.
// Usage: node tests/worker/batch2.test.mjs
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
const proxy = await getPlatformProxy({ configPath: path.join(REPO, "wrangler.jsonc"), remoteBindings: false, persist: { path: path.join(STATE, "v3") } });
const { DB, MEDIA } = proxy.env;
const { createApp } = await imp("worker/app.js");
const { hashPassword } = await imp("worker/lib/passwords.js");
const { housekeeping } = await imp("worker/jobs/housekeeping.js");
const { applyStatus } = await imp("worker/routes/payments.js");

const app = createApp();
const SECRET = "test-only-jwt-secret-0123456789abcdef-xyz";
const baseEnv = () => ({ DB, MEDIA, JWT_SECRET: SECRET, CLIENT_URL: "https://www.cosmeo.shop", PUBLIC_LAUNCH: "false" });
const mailEnv = () => ({ ...baseEnv(), RESEND_API_KEY: "test-only-key" });
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p), passThroughOnException() {} };
let ipN = 1;
async function call(method, p, body, token, opts = {}) {
  const headers = { "CF-Connecting-IP": opts.ip || `10.11.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}` };
  let reqBody;
  if (body !== undefined) { headers["Content-Type"] = "application/json"; reqBody = JSON.stringify(body); }
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await app.fetch(new Request("http://localhost" + p, { method, headers, body: reqBody }), opts.env || baseEnv(), ctx);
  await Promise.allSettled(pending.splice(0));
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, body: json, text, headers: res.headers };
}
async function withMail(fn) {
  const realFetch = globalThis.fetch; const sent = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://api.resend.com/")) { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: "t" }), { status: 200 }); }
    return realFetch(url, init);
  };
  try { return { sent, out: await fn() }; } finally { globalThis.fetch = realFetch; }
}
const one = (sql, ...b) => DB.prepare(sql).bind(...b).first();
const rows = async (sql, ...b) => (await DB.prepare(sql).bind(...b).all()).results;
const exec = (sql, ...b) => DB.prepare(sql).bind(...b).run();
async function resetDb() {
  for (const t of ["follows", "blocks", "payments", "admin_action_log", "admin_auth_log", "message_emails", "message_attachments", "messages", "reports", "reviews", "favorites", "listing_images", "conversations", "listings", "notifications", "auth_tokens", "account_signals", "account_deletion_log", "waitlist", "invite_codes", "app_settings", "rate_limits", "users"]) await exec(`DELETE FROM ${t}`);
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

const results = [];
async function test(id, name, fn) {
  try { await fn(); results.push(true); console.log(`PASS ${id} ${name}`); }
  catch (e) { results.push(false); console.log(`FAIL ${id} ${name}\n     ${String(e.message || e).split("\n").slice(0, 6).join("\n     ")}`); }
}

// ═══ Hearts and views ════════════════════════════════════════════════════════
await test("G1", "hearts: the catalog, member page and item page say how many members hearted a listing (a number only) and whether I did; the seller sees views", async () => {
  await resetDb();
  const seller = await userWithToken("seller");
  const fans = await Promise.all(["fanone", "fantwo", "fanthree"].map((n) => userWithToken(n)));
  const l = await listingOf(seller);
  for (const f of fans.slice(0, 2)) assert.equal((await call("POST", "/api/favorites", { listing_id: l.id }, f.token)).status, 201);
  const browse = (await call("GET", "/api/listings", undefined, fans[0].token)).body[0];
  assert.equal(browse.favorited_count, 2); assert.equal(browse.is_favorited, true);
  const other = (await call("GET", "/api/listings", undefined, fans[2].token)).body[0];
  assert.equal(other.favorited_count, 2); assert.equal(other.is_favorited, false);
  const page = (await call("GET", `/api/listings/user/${seller.id}`, undefined, fans[1].token)).body[0];
  assert.equal(page.favorited_count, 2); assert.equal(page.is_favorited, true);
  const item = (await call("GET", `/api/listings/${l.id}`, undefined, fans[2].token)).body;
  assert.equal(item.favorited_count, 2); assert.equal(item.is_favorited, false);
  assert.ok(!JSON.stringify([browse, item]).includes("fanone"), "never who");
  await call("GET", `/api/listings/${l.id}`, undefined, seller.token);
  const mine = (await call("GET", "/api/listings/me", undefined, seller.token)).body[0];
  assert.equal(mine.favorited_count, 2);
  assert.equal(mine.views, 1, "one view (the fan who opened it), none for the seller");
});

// ═══ Passwords and sessions ══════════════════════════════════════════════════
await test("G2", "change password: wrong current / too short / same → 400; success → this device gets a new session, every other one ends; old reset links stop working", async () => {
  await resetDb();
  const u = await userWithToken("changer");
  const second = (await call("POST", "/api/auth/login", { email: "changer@example.com", password: "password-changer" })).body.token;
  await exec("INSERT INTO auth_tokens (user_id, token_hash, type, expires_at) VALUES (?1, 'h', 'password_reset', '2099-01-01T00:00:00.000Z')", u.id);
  const cp = (body) => call("POST", "/api/auth/change-password", body, u.token);
  assert.equal((await cp({ current_password: "wrong", new_password: "brand-new-pass" })).status, 400);
  assert.equal((await cp({ current_password: "password-changer", new_password: "short" })).body.error, "Password must be at least 8 characters");
  assert.equal((await cp({ current_password: "password-changer", new_password: "password-changer" })).status, 400);
  const ok = await cp({ current_password: "password-changer", new_password: "brand-new-pass" });
  assert.equal(ok.status, 200, ok.text); assert.ok(ok.body.token); assert.equal(ok.body.user.username, "changer");
  assert.equal((await call("GET", "/api/auth/me", undefined, second)).status, 401, "other devices signed out");
  assert.equal((await call("GET", "/api/auth/me", undefined, u.token)).status, 401, "the old token too");
  assert.equal((await call("GET", "/api/auth/me", undefined, ok.body.token)).status, 200, "the new session works");
  assert.ok((await one("SELECT used_at FROM auth_tokens WHERE user_id = ?1", u.id)).used_at, "reset link used up");
  assert.equal((await call("POST", "/api/auth/login", { email: "changer@example.com", password: "brand-new-pass" })).status, 200);
});

await test("G3", "sign out everywhere: every session of the account stops working; new passwords need 8 characters at sign-up too", async () => {
  await resetDb();
  const u = await userWithToken("leaver");
  const other = (await call("POST", "/api/auth/login", { email: "leaver@example.com", password: "password-leaver" })).body.token;
  assert.equal((await call("POST", "/api/auth/logout-all", undefined, u.token)).status, 200);
  for (const t of [u.token, other]) assert.equal((await call("GET", "/api/auth/me", undefined, t)).status, 401);
  assert.equal((await call("POST", "/api/auth/register", { username: "shorty", email: "s@example.com", password: "1234567" })).body.error, "Password must be at least 8 characters");
  assert.equal((await call("POST", "/api/auth/register", { username: "longer", email: "l@example.com", password: "12345678" })).status, 201);
});

await test("G4", "reserved usernames: names that look like Cosmeo staff are refused at sign-up and when renaming; someone who already has one keeps it", async () => {
  await resetDb();
  const names = ["cosmeo_help", "Admin1", "the.support", "deleted_user_9", "KOSMEO"];
  for (const [i, name] of names.entries()) {
    const r = await call("POST", "/api/auth/register", { username: name, email: `reserved${i}@example.com`, password: "password123" });
    assert.equal(r.status, 400, name); assert.equal(r.body.error, "That username is reserved. Please choose another one.");
  }
  const u = await userWithToken("cosmeo_fan");
  assert.equal((await call("PATCH", "/api/auth/me", { username: "cosmeo_fan", bio: "hi" }, u.token)).status, 200, "own name kept");
  assert.equal((await call("PATCH", "/api/auth/me", { username: "staff_ani" }, u.token)).status, 400);
  assert.equal((await call("PATCH", "/api/auth/me", { username: "ani_cos" }, u.token)).status, 200);
});

// ═══ Invite codes ════════════════════════════════════════════════════════════
await test("G5", "invite codes: a code with 1 place makes ONE VIP; the next sign-up lands on the waitlist; expired codes don't work; a failed sign-up gives the place back", async () => {
  await resetDb();
  await exec("INSERT INTO invite_codes (code, max_uses) VALUES ('ONEPLACE', 1)");
  await exec("INSERT INTO invite_codes (code, expires_at) VALUES ('OLDCODE', '2020-01-01T00:00:00.000Z')");
  await userWithToken("taken");
  const fail = await call("POST", "/api/auth/register", { username: "dupe", email: "taken@example.com", password: "password123", inviteCode: "oneplace" });
  assert.equal(fail.status, 409);
  assert.equal((await one("SELECT uses FROM invite_codes WHERE code = 'ONEPLACE'")).uses, 0, "nothing used");
  assert.equal((await call("GET", "/api/auth/invite/ONEPLACE")).body.valid, true);
  const a = await call("POST", "/api/auth/register", { username: "first", email: "first@example.com", password: "password123", inviteCode: "oneplace" });
  assert.equal(a.body.user.access_status, "VIP");
  assert.equal((await call("GET", "/api/auth/invite/ONEPLACE")).body.valid, false, "used up");
  const b = await call("POST", "/api/auth/register", { username: "second", email: "second@example.com", password: "password123", inviteCode: "ONEPLACE" });
  assert.equal(b.status, 201); assert.equal(b.body.user.access_status, "WAITLIST");
  assert.equal((await call("GET", "/api/auth/invite/OLDCODE")).body.valid, false);
  const c = await call("POST", "/api/auth/register", { username: "third", email: "third@example.com", password: "password123", inviteCode: "OLDCODE" });
  assert.equal(c.body.user.access_status, "WAITLIST");
  assert.equal((await one("SELECT uses FROM invite_codes WHERE code = 'ONEPLACE'")).uses, 1);
});

await test("G6", "admin Invites: create (code made by the server, limits), list with usage, switch off; members can't; codes never in the log", async () => {
  await resetDb();
  const admin = await adminWithToken(); const member = await userWithToken("member");
  assert.equal((await call("GET", "/api/admin/invites", undefined, member.token)).status, 403);
  assert.equal((await call("POST", "/api/admin/invites", { max_uses: 0 }, admin.token)).status, 400);
  assert.equal((await call("POST", "/api/admin/invites", { expires_days: 999 }, admin.token)).status, 400);
  const r = await call("POST", "/api/admin/invites", { max_uses: 2, expires_days: 7, note: "Comic-con helpers" }, admin.token);
  assert.equal(r.status, 201, r.text);
  assert.match(r.body.code, /^[A-HJ-NP-Z2-9]{10}$/); assert.equal(r.body.max_uses, 2); assert.equal(r.body.uses, 0); assert.equal(r.body.is_active, true);
  await call("POST", "/api/auth/register", { username: "helper", email: "h@example.com", password: "password123", inviteCode: r.body.code });
  const list = await call("GET", "/api/admin/invites", undefined, admin.token);
  assert.equal(list.body[0].uses, 1);
  const off = await call("POST", `/api/admin/invites/${r.body.id}/deactivate`, undefined, admin.token);
  assert.equal(off.body.is_active, false);
  assert.equal((await call("GET", `/api/auth/invite/${r.body.code}`)).body.valid, false);
  const log = JSON.stringify(await rows("SELECT action, detail FROM admin_action_log"));
  assert.ok(log.includes("invite_create") && log.includes("invite_deactivate")); assert.ok(!log.includes(r.body.code));
});

// ═══ Suspensions, access ═════════════════════════════════════════════════════
await test("G7", "suspension with a reason and days: signing in shows why and until when; it ends by itself (sign-in or daily job); unban clears it", async () => {
  await resetDb();
  const admin = await adminWithToken(); const u = await userWithToken("rulebreaker"); const v = await userWithToken("other");
  const s = await call("POST", `/api/admin/users/${u.id}/suspend`, { reason: "Scam links in chat", days: 7 }, admin.token);
  assert.equal(s.status, 200, s.text); assert.equal(s.body.user.ban_reason, "Scam links in chat"); assert.ok(s.body.user.banned_until > new Date().toISOString());
  assert.equal((await call("GET", "/api/auth/me", undefined, u.token)).status, 401, "sessions ended");
  const login = await call("POST", "/api/auth/login", { email: "rulebreaker@example.com", password: "password-rulebreaker" });
  assert.equal(login.status, 403); assert.equal(login.body.ban_reason, "Scam links in chat"); assert.ok(login.body.banned_until);
  const wrong = await call("POST", "/api/auth/login", { email: "rulebreaker@example.com", password: "nope-nope" });
  assert.equal(wrong.status, 401); assert.equal(wrong.body.ban_reason, undefined, "no details without the right password");
  // Time is up → the next sign-in works and lifts it.
  await exec("UPDATE users SET banned_until = '2020-01-01T00:00:00.000Z' WHERE id = ?1", u.id);
  const back = await call("POST", "/api/auth/login", { email: "rulebreaker@example.com", password: "password-rulebreaker" });
  assert.equal(back.status, 200, back.text);
  assert.deepEqual({ ...(await one("SELECT is_banned, ban_reason, banned_until FROM users WHERE id = ?1", u.id)) }, { is_banned: 0, ban_reason: null, banned_until: null });
  // The daily job lifts expired suspensions; a ban without an end stays.
  await call("POST", `/api/admin/users/${v.id}/ban`, { reason: "Repeated fraud" }, admin.token);
  await call("POST", `/api/admin/users/${u.id}/suspend`, { days: 1 }, admin.token);
  await exec("UPDATE users SET banned_until = '2020-01-01T00:00:00.000Z' WHERE id = ?1", u.id);
  const job = await housekeeping({ DB });
  assert.equal(job.unbanned, 1);
  assert.equal((await one("SELECT is_banned FROM users WHERE id = ?1", u.id)).is_banned, 0);
  const vb = await one("SELECT is_banned, banned_until FROM users WHERE id = ?1", v.id);
  assert.equal(vb.is_banned, 1); assert.equal(vb.banned_until, null);
  const un = await call("POST", `/api/admin/users/${v.id}/unban`, undefined, admin.token);
  assert.equal(un.body.user.ban_reason, null); assert.equal(un.body.user.is_banned, false);
  assert.equal((await call("POST", `/api/admin/users/${u.id}/suspend`, { days: 0 }, admin.token)).status, 400);
});

await test("G8", "give access: a waitlisted account becomes VIP and is told in the app; logged", async () => {
  await resetDb();
  const admin = await adminWithToken(); const w = await userWithToken("waiting", { access_status: "WAITLIST" });
  assert.equal((await call("GET", "/api/listings", undefined, w.token)).status, 403);
  const g = await call("POST", `/api/admin/users/${w.id}/grant-access`, undefined, admin.token);
  assert.equal(g.status, 200, g.text); assert.equal(g.body.user.access_status, "VIP");
  assert.equal((await call("GET", "/api/listings", undefined, w.token)).status, 200, "same session, full access now");
  assert.match((await one("SELECT message_en FROM notifications WHERE user_id = ?1", w.id)).message_en, /full access/);
  assert.ok(await one("SELECT 1 AS ok FROM admin_action_log WHERE action = 'user_grant_access' AND target_id = ?1", w.id));
});

// ═══ Notifications, tidy-up, privacy, payments, emails ═══════════════════════
await test("G9", "notifications: mark all read; the daily tidy-up forgets read ones after 90 days and any after a year", async () => {
  await resetDb();
  const u = await userWithToken("reader");
  const now = new Date().toISOString();
  const old = new Date(Date.now() - 100 * 86400000).toISOString();
  const ancient = new Date(Date.now() - 400 * 86400000).toISOString();
  await exec(
    "INSERT INTO notifications (user_id, type, message_en, is_read, created_at) VALUES (?1, 'system', 'a', 0, ?2), (?1, 'system', 'b', 0, ?2), (?1, 'system', 'old read', 1, ?3), (?1, 'system', 'ancient', 0, ?4)",
    u.id, now, old, ancient);
  const r = await call("PUT", "/api/notifications/read-all", undefined, u.token);
  assert.equal(r.status, 200); assert.equal(r.body.updated, 3);
  assert.equal((await one("SELECT count(*) AS n FROM notifications WHERE is_read = 0")).n, 0);
  const job = await housekeeping({ DB });
  assert.equal(job.notifications_deleted, 2);
  assert.deepEqual((await rows("SELECT message_en FROM notifications ORDER BY id")).map((x) => x.message_en), ["a", "b"]);
});

await test("G10", "account deletion keeps only a scrambled email in the deletion log", async () => {
  await resetDb();
  const u = await userWithToken("goner");
  assert.equal((await call("POST", "/api/auth/delete-account", { confirmation: "DELETE" }, u.token)).status, 200);
  const row = await one("SELECT email FROM account_deletion_log");
  const expected = "sha256:" + crypto.createHash("sha256").update("goner@example.com").digest("hex");
  assert.equal(row.email, expected); assert.ok(!row.email.includes("@"));
});

await test("G11", "a payment that can't be applied (listing no longer live) is never silent: the member is told", async () => {
  await resetDb();
  const s = await userWithToken("payer");
  const l = await listingOf(s, { status: "sold", is_active: 0, awaiting_payment: 1 });
  const p = await one("INSERT INTO payments (user_id, listing_id, product, amount, status, bank_order_id) VALUES (?1, ?2, 'extra_listing', 2, 'pending', 'ord-1') RETURNING *", s.id, l.id);
  assert.equal(await applyStatus(DB, p, "completed", 2, baseEnv()), "paid_not_applied");
  assert.equal((await one("SELECT status FROM payments WHERE id = ?1", p.id)).status, "paid");
  assert.match((await one("SELECT message_en FROM notifications WHERE user_id = ?1", s.id)).message_en, /refund/);
  assert.equal(await applyStatus(DB, { ...p, status: "paid" }, "completed", 2, baseEnv()), "already_settled", "a repeat doesn't notify again");
  assert.equal((await one("SELECT count(*) AS n FROM notifications")).n, 1);
});

await test("G12", "emails are Georgian first with English below, and keep working links (verification, waitlist)", async () => {
  await resetDb();
  const { sent } = await withMail(() => call("POST", "/api/auth/register", { username: "mailme", email: "mailme@example.com", password: "password123" }, null, { env: mailEnv() }));
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /დაადასტურე ელ-ფოსტა · Verify/);
  assert.ok(sent[0].text.indexOf("დაადასტურე") < sent[0].text.indexOf("Verify your email"), "Georgian first");
  assert.match(sent[0].text, /https:\/\/www\.cosmeo\.shop\/verify-email\?token=[0-9a-f]{96}/);
  const w = await withMail(() => call("POST", "/api/waitlist", { email: "wl@example.com" }, null, { env: mailEnv() }));
  assert.match(w.sent[0].subject, /on the list/); assert.match(w.sent[0].text, /მოლოდინის სიაში ხარ/);
});

const passed = results.filter(Boolean).length;
console.log(`\nBatch 2 tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
await proxy.dispose();
process.exit(passed === results.length ? 0 : 1);
