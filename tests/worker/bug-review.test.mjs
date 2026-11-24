// Bug review (24 Nov 2026): double submits, requests racing each other, odd
// inputs, and the email-verification link opened twice — against the REAL
// Worker app, a REAL local D1 (all migrations) and local R2 (getPlatformProxy).
// LOCAL ONLY. Usage: node tests/worker/bug-review.test.mjs  (or npm run test:worker)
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
const proxy = await getPlatformProxy({ configPath: path.join(REPO, "wrangler.jsonc"), persist: { path: path.join(STATE, "v3") } });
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
  const headers = { "CF-Connecting-IP": opts.ip || `10.7.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}` };
  let reqBody;
  if (body instanceof FormData) reqBody = body;
  else if (opts.raw !== undefined) { headers["Content-Type"] = "application/json"; reqBody = opts.raw; }
  else if (body !== undefined) { headers["Content-Type"] = "application/json"; reqBody = JSON.stringify(body); }
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await app.fetch(new Request("http://localhost" + p, { method, headers, body: reqBody }), opts.env || baseEnv(), ctx);
  await Promise.allSettled(pending.splice(0));
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, body: json, text };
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
const one = (sql, ...b) => DB.prepare(sql).bind(...b).first();
const exec = (sql, ...b) => DB.prepare(sql).bind(...b).run();
async function resetDb() {
  for (const t of ["admin_action_log", "admin_auth_log", "message_attachments", "messages", "reports", "reviews", "favorites", "listing_images", "conversations", "listings", "notifications", "auth_tokens", "account_deletion_log", "waitlist", "invite_codes", "app_settings", "rate_limits", "users"]) await exec(`DELETE FROM ${t}`);
  let cursor;
  do { const l = await MEDIA.list({ cursor }); await Promise.all(l.objects.map((o) => MEDIA.delete(o.key))); cursor = l.truncated ? l.cursor : undefined; } while (cursor);
}
async function userWithToken(username, fields = {}) {
  const pw = "password-" + username;
  const cols = { username, email: `${username}@example.com`, password_hash: await hashPassword(pw), email_verified: 1, access_status: "VIP", ...fields };
  const k = Object.keys(cols);
  const u = await one(`INSERT INTO users (${k.join(",")}) VALUES (${k.map((_, i) => "?" + (i + 1)).join(",")}) RETURNING *`, ...Object.values(cols));
  const t = (await call("POST", "/api/auth/login", { email: `${username}@example.com`, password: pw })).body.token;
  return { ...u, token: t };
}
const img = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 120, g: 60, b: 200 } } }).webp().toBuffer();
async function uploadPhotos(token, n = 1) {
  const f = new FormData();
  for (let i = 0; i < n; i++) { f.append("images", new Blob([await img(640, 480)], { type: "image/webp" }), "p"); f.append("thumbs", new Blob([await img(300, 225)], { type: "image/webp" }), "t"); }
  const r = await call("POST", "/api/upload/multiple", f, token);
  assert.equal(r.status, 200, r.text);
  return r.body.urls;
}
const validListing = (images) => ({
  title: "Genshin Raiden cosplay set", description: "Full costume, worn once, very good condition.",
  category: "outfit", is_for_sale: true, is_for_rent: false, price: 120, images, delivery_method: "pickup",
});

const results = [];
async function test(id, name, fn) {
  try { await fn(); results.push(true); console.log(`PASS ${id} ${name}`); }
  catch (e) { results.push(false); console.log(`FAIL ${id} ${name}\n     ${String(e.message || e).split("\n").slice(0, 6).join("\n     ")}`); }
}

// ═══ Double submits / racing requests ════════════════════════════════════════
await test("R1", "double-clicked Publish (two creates with the SAME photos at once) → exactly one listing; the photos belong to it only; no half-made listing left", async () => {
  await resetDb(); const a = await userWithToken("alice");
  const urls = await uploadPhotos(a.token, 2);
  const res = await Promise.all([0, 1, 2].map(() => call("POST", "/api/listings", validListing(urls), a.token)));
  const ok = res.filter((r) => r.status === 201);
  assert.equal(ok.length, 1, "one success: " + res.map((r) => r.status).join(","));
  for (const r of res.filter((x) => x.status !== 201)) {
    assert.ok([400, 409].includes(r.status), r.text);
    assert.match(r.body.error, /already used/);
  }
  assert.equal((await one("SELECT count(*) AS n FROM listings")).n, 1, "no half-made listings");
  assert.equal((await one("SELECT count(*) AS n FROM listing_images")).n, 2);
  assert.equal((await one("SELECT count(DISTINCT listing_id) AS n FROM listing_images")).n, 1);
});
await test("R2", "double-clicked Report (two identical reports at once) → exactly one open report; the other gets the 'already reported' answer", async () => {
  await resetDb(); const a = await userWithToken("alice"); const b = await userWithToken("bob");
  const body = { reported_user_id: b.id, reason: "report_reason_scam", detail: "asks to pay outside the site" };
  const res = await Promise.all([0, 1, 2].map(() => call("POST", "/api/reports", body, a.token)));
  assert.deepEqual(res.map((r) => r.status).sort(), [201, 409, 409], res.map((r) => r.text).join(" | "));
  assert.equal((await one("SELECT count(*) AS n FROM reports")).n, 1);
  assert.equal(res.find((r) => r.status === 409).body.error, "You already have an open report for this target");
});
await test("R3b", "a listing flagged by moderators: its seller gets a clear 'being checked by our moderators' answer (409) instead of 'not found'; other users still get 404", async () => {
  await resetDb(); const a = await userWithToken("alice"); const b = await userWithToken("bob");
  const id = (await call("POST", "/api/listings", validListing(await uploadPhotos(a.token, 1)), a.token)).body.id;
  await exec("UPDATE listings SET is_flagged = 1 WHERE id = ?1", id);
  const own = await call("PATCH", `/api/listings/${id}/sold`, undefined, a.token);
  assert.equal(own.status, 409); assert.match(own.body.error, /moderators/);
  assert.equal((await call("PATCH", `/api/listings/${id}/sold`, undefined, b.token)).status, 404, "not revealed to others");
  await exec("UPDATE listings SET status = 'sold', is_active = 0 WHERE id = ?1", id);
  assert.equal((await call("PATCH", `/api/listings/${id}/available`, undefined, a.token)).status, 409);
});
await test("R3", "sold / available sent twice in a row: the second is refused cleanly (404), the listing ends in the right state", async () => {
  await resetDb(); const a = await userWithToken("alice");
  const id = (await call("POST", "/api/listings", validListing(await uploadPhotos(a.token, 1)), a.token)).body.id;
  const sold = await Promise.all([0, 1].map(() => call("PATCH", `/api/listings/${id}/sold`, undefined, a.token)));
  assert.deepEqual(sold.map((r) => r.status).sort(), [200, 404]);
  assert.equal((await one("SELECT status FROM listings WHERE id = ?1", id)).status, "sold");
  const back = await Promise.all([0, 1].map(() => call("PATCH", `/api/listings/${id}/available`, undefined, a.token)));
  assert.deepEqual(back.map((r) => r.status).sort(), [200, 404]);
  assert.equal((await one("SELECT status FROM listings WHERE id = ?1", id)).status, "active");
});
await test("R4", "favorite added twice at once / removed twice at once → stays consistent, no errors", async () => {
  await resetDb(); const a = await userWithToken("alice"); const b = await userWithToken("bob");
  const id = (await call("POST", "/api/listings", validListing(await uploadPhotos(b.token, 1)), b.token)).body.id;
  const add = await Promise.all([0, 1, 2].map(() => call("POST", "/api/favorites", { listing_id: id }, a.token)));
  assert.deepEqual(add.map((r) => r.status), [201, 201, 201]);
  assert.equal((await one("SELECT count(*) AS n FROM favorites")).n, 1);
  const del = await Promise.all([0, 1].map(() => call("DELETE", `/api/favorites/${id}`, undefined, a.token)));
  assert.deepEqual(del.map((r) => r.status), [200, 200]);
  assert.equal((await one("SELECT count(*) AS n FROM favorites")).n, 0);
});
await test("R5", "password reset link used twice at once → exactly one reset succeeds; the other is refused", async () => {
  await resetDb(); await userWithToken("alice");
  const mails = await withMail(() => call("POST", "/api/auth/forgot-password", { email: "alice@example.com" }, undefined, { env: mailEnv() }));
  const token = mails[0].text.match(/token=([0-9a-f]+)/)[1];
  const res = await Promise.all(["new-password-one", "new-password-two"].map((p) => call("POST", "/api/auth/reset-password", { token, password: p })));
  assert.deepEqual(res.map((r) => r.status).sort(), [200, 400]);
  const winner = res[0].status === 200 ? "new-password-one" : "new-password-two";
  assert.equal((await call("POST", "/api/auth/login", { email: "alice@example.com", password: winner })).status, 200);
});
await test("R6", "account deletion sent twice at once → deleted once, one audit row, no error page", async () => {
  await resetDb(); const a = await userWithToken("alice");
  const res = await Promise.all([0, 1].map(() => call("POST", "/api/auth/delete-account", { confirmation: "DELETE" }, a.token)));
  assert.ok(res.some((r) => r.status === 200), res.map((r) => r.text).join(" | "));
  assert.ok(res.every((r) => r.status < 500));
  assert.equal((await one("SELECT count(*) AS n FROM account_deletion_log")).n, 1);
});

// ═══ Email verification link opened twice ═══════════════════════════════════
await test("V1", "verification link: first open verifies + signs in; opening it again says 'already verified' WITHOUT a new session; a random link is still refused", async () => {
  await resetDb();
  const mails = await withMail(() => call("POST", "/api/auth/register", { username: "newbie", email: "newbie@example.com", password: "newbie-pass-1" }, undefined, { env: mailEnv() }));
  const token = mails[0].text.match(/token=([0-9a-f]+)/)[1];
  const first = await call("POST", "/api/auth/verify-email", { token });
  assert.equal(first.status, 200); assert.ok(first.body.token, "first open signs in"); assert.equal(first.body.user.email_verified, true);
  const again = await call("POST", "/api/auth/verify-email", { token });
  assert.equal(again.status, 200, again.text);
  assert.deepEqual(again.body, { success: true, already_verified: true }, "no token, no user data for a used link");
  assert.equal((await call("POST", "/api/auth/verify-email", { token: "f".repeat(96) })).status, 400);
  // If the account later lost its verification, the old link must not claim success.
  await exec("UPDATE users SET email_verified = 0 WHERE email = 'newbie@example.com'");
  assert.equal((await call("POST", "/api/auth/verify-email", { token })).status, 400);
});

// ═══ Odd inputs ══════════════════════════════════════════════════════════════
await test("O1", "profile location must be text: an object / array / number → 400 (was a 500); text and empty still work", async () => {
  await resetDb(); const a = await userWithToken("alice");
  for (const bad of [{}, { a: 1 }, [1, 2], 42, true]) assert.equal((await call("PATCH", "/api/auth/me", { location: bad }, a.token)).status, 400, JSON.stringify(bad));
  assert.equal((await call("PATCH", "/api/auth/me", { location: "Tbilisi" }, a.token)).body.location, "Tbilisi");
  assert.equal((await call("PATCH", "/api/auth/me", { location: "" }, a.token)).body.location, null);
  assert.equal((await call("PATCH", "/api/auth/me", { location: null }, a.token)).body.location, null);
});
await test("O2", "odd-input sweep: strange values in every field of every write route → never a server error (5xx), except the deliberate 'withdrawals not available yet' (501)", async () => {
  await resetDb(); const a = await userWithToken("alice"); const b = await userWithToken("bob");
  await exec("UPDATE users SET is_admin = 1, access_status = 'ADMIN' WHERE id = ?1", a.id);
  const adm = (await call("POST", "/api/auth/admin/login", { email: "alice@example.com", password: "password-alice" })).body.token;
  assert.ok(adm, "admin token");
  await exec("INSERT INTO listings (seller_id, title, description, category, is_for_sale, price) VALUES (?1, 'Probe listing', 'probe description', 'outfit', 1, 10)", b.id);
  const ODD = [null, true, 0, -1, 1.5, 1e308, "", " ", "x".repeat(20000), "🦄💥", "<script>alert(1)</script>", "' OR 1=1 --", "%_\\", [], [1, 2], {}, { a: 1 }, "9999999999999999999999"];
  const ROUTES = [
    ["POST", "/api/auth/register", ["username", "email", "password", "inviteCode", "bio", "deviceId", "turnstileToken"]],
    ["POST", "/api/auth/login", ["email", "password", "deviceId"]],
    ["POST", "/api/auth/admin/login", ["email", "password"]],
    ["PATCH", "/api/auth/me", ["username", "bio", "location"], a.token],
    ["POST", "/api/auth/forgot-password", ["email"]],
    ["POST", "/api/auth/reset-password", ["token", "password"]],
    ["POST", "/api/auth/verify-email", ["token"]],
    ["POST", "/api/waitlist", ["email"]],
    ["POST", "/api/listings", ["title", "description", "category", "is_for_sale", "price", "images", "included_items"], b.token],
    ["POST", "/api/favorites", ["listing_id"], b.token],
    ["POST", "/api/messages/conversations", ["listing_id", "body", "image_url"], a.token],
    ["POST", "/api/reviews", ["listing_id", "rating", "comment", "review_type"], a.token],
    ["POST", "/api/reports", ["reported_user_id", "listing_id", "reason", "detail"], b.token],
    ["PATCH", "/api/admin/reports/1", ["status", "resolution_note"], adm],
  ];
  const problems = [];
  for (const [m, p, fields, tok] of ROUTES) {
    for (const raw of ["{", "null", "[]", "\"str\"", "123"]) { const r = await call(m, p, undefined, tok, { raw }); if (r.status >= 500) problems.push(`${m} ${p} raw ${raw} → ${r.status}`); }
    for (const f of fields) for (const v of ODD) { const r = await call(m, p, { [f]: v }, tok); if (r.status >= 500) problems.push(`${m} ${p} {${f}: ${JSON.stringify(v).slice(0, 20)}} → ${r.status}`); }
  }
  for (const id of ["0", "-1", "abc", "1.5", "99999999999999999999", "%00"]) for (const [m, tpl, tok] of [
    ["GET", "/api/listings/{}", a.token], ["DELETE", "/api/listings/{}", a.token], ["PATCH", "/api/listings/{}/sold", a.token],
    ["GET", "/api/messages/conversations/{}", a.token], ["PUT", "/api/notifications/{}/read", a.token], ["GET", "/api/reviews/{}", a.token],
    ["POST", "/api/admin/users/{}/warn", adm], ["DELETE", "/api/admin/listings/{}", adm],
  ]) { const r = await call(m, tpl.replace("{}", id), undefined, tok); if (r.status >= 500) problems.push(`${m} ${tpl.replace("{}", id)} → ${r.status}`); }
  const w = await call("POST", "/api/wallet/withdraw", { amount: "x" }, a.token);
  assert.equal(w.status, 501, "withdrawals are deliberately off");
  assert.deepEqual(problems, []);
});
await test("O3", "sign-up protection inputs: a SUCCESSFUL sign-up and login with a strange device code never fail or crash (the code is just ignored or stored safely)", async () => {
  await resetDb();
  const ODD_DEVICE = [null, true, 0, -1, 1e308, "", " ", "x".repeat(20000), "🦄💥", "<script>", "' OR 1=1 --", [], [1, 2], {}, { a: 1 }];
  const problems = [];
  for (let i = 0; i < ODD_DEVICE.length; i++) {
    const email = `odd${i}@example.com`;
    const reg = await call("POST", "/api/auth/register", { username: `odd${i}`, email, password: "odd-device-pass-1", deviceId: ODD_DEVICE[i] });
    if (reg.status !== 201) problems.push(`register deviceId=${JSON.stringify(ODD_DEVICE[i]).slice(0, 20)} → ${reg.status} ${reg.text.slice(0, 80)}`);
    const log = await call("POST", "/api/auth/login", { email, password: "odd-device-pass-1", deviceId: ODD_DEVICE[i] });
    if (log.status !== 200) problems.push(`login deviceId=${JSON.stringify(ODD_DEVICE[i]).slice(0, 20)} → ${log.status} ${log.text.slice(0, 80)}`);
  }
  assert.deepEqual(problems, []);
});

await proxy.dispose();
const passed = results.filter(Boolean).length;
console.log(`\nBug review tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
