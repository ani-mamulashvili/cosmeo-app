// Response-field leak checks (Phase 2, P2.4; LOCAL ONLY: real Worker app,
// local D1/R2 in a temporary folder).
//
// Every endpoint's answer is collected from the right kinds of caller (a
// visitor, another member, the admin, the account owner) and checked for
// data that must not be in it:
//   K1 never, to anyone (admin and the owner included): password hashes,
//      token / device hashes, session versions, canonical emails, Google ids
//   K2 never to OTHER members or visitors: another member's email address
//      (searched as text, so link previews and nested objects count too),
//      and private account fields (IP, user agent, suspension reason, warnings,
//      balance, sign-up state)
//   K3 the checks themselves catch a leak (self-check on a planted answer)
//   K4 shapeUser() still strips secret columns from a full row (second net)
// Usage: node tests/worker/leaks.test.mjs  (or npm run test:worker)
//        node tests/worker/leaks.test.mjs --discover   prints every field each caller sees
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";

const REPO = path.resolve(process.argv.find((a, i) => i >= 2 && !a.startsWith("--")) || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
const DISCOVER = process.argv.includes("--discover");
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
const { shapeUser } = await imp("worker/lib/db.js");
const { CONTRACT, NOT_CONTRACTED, contractProblems, frontendReads, bareRoute } = await import("./api-contract.mjs");

const app = createApp();
const SECRET = "test-only-jwt-secret-0123456789abcdef-leaks";
// ASSETS serves the site's real index.html, so the link-preview pages
// (/item/:id, /u/:username: what Facebook, Instagram and others fetch) are
// rendered and checked too.
const INDEX_HTML = fs.readFileSync(path.join(REPO, "index.html"), "utf8");
const ASSETS = { fetch: async () => new Response(INDEX_HTML, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }) };
const env = () => ({ DB, MEDIA, ASSETS, JWT_SECRET: SECRET, CLIENT_URL: "https://www.cosmeo.shop", PUBLIC_LAUNCH: "false" });
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p), passThroughOnException() {} };
let ipN = 1;
async function call(method, p, body, token) {
  const headers = { "CF-Connecting-IP": `10.88.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}`, "User-Agent": "LeakTestAgent/1.0" };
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

// ── people with distinctive private data ────────────────────────────────────
const PW = "leaks-test-password-1";
const mail = (u) => `${u}.private-mailbox@example.com`;
async function person(username, fields = {}) {
  const u = await one("INSERT INTO users (username, email, email_canonical, password_hash, email_verified, access_status, bio) VALUES (?1, ?2, ?2, ?3, 1, ?4, ?5) RETURNING *",
    username, mail(username), await hashPassword(PW), fields.access_status || "VIP", `bio of ${username}`);
  for (const [k, v] of Object.entries(fields)) if (k !== "access_status") await exec(`UPDATE users SET ${k} = ?1 WHERE id = ?2`, v, u.id);
  return u;
}
// Sign-in answers are kept and checked too. The admin sign-in used to answer
// with the FULL user row (password hash included), relying on shapeUser() to
// remove it; since the N13 fix it answers with the ordinary readMe() field
// list, and shapeUser() is the second safety net (K4). Found by fault
// injection: without these answers a removed safeguard there went unnoticed.
const signIns = [];
const login = async (who, route = "/api/auth/login") => {
  const r = await call("POST", route, { email: mail(who), password: PW, deviceId: `device-of-${who}-0123456789` });
  assert.equal(r.status, 200, `${who}: ${r.text}`);
  signIns.push({ caller: who, key: `POST ${route}`, status: r.status, text: r.text, body: r.body, self: true });
  return r.body.token;
};
const alice = await person("alice", { warning_count: 2, balance: 15.5 });
await person("bob");
const carol = await person("carol");
await person("boss", { access_status: "ADMIN", is_admin: 1 });
const dave = await person("dave");
const T = { alice: await login("alice"), bob: await login("bob"), carol: await login("carol"), admin: await login("boss", "/api/auth/admin/login") };
await exec("UPDATE users SET is_banned = 1, ban_reason = 'PRIVATE-BAN-REASON', banned_until = '2099-01-01T00:00:00.000Z' WHERE id = ?1", dave.id);

const img = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 120, g: 90, b: 200 } } }).webp().toBuffer();
async function photos(token) {
  const f = new FormData();
  f.append("images", new Blob([await img(640, 480)], { type: "image/webp" }), "p");
  f.append("thumbs", new Blob([await img(300, 225)], { type: "image/webp" }), "t");
  const r = await call("POST", "/api/upload/multiple", f, token);
  assert.equal(r.status, 200, r.text);
  return r.body.urls;
}
const listingBody = (images, extra = {}) => ({ title: "Alice's Raiden costume", description: "Full costume, worn once, very good condition.", category: "outfit", is_for_sale: true, is_for_rent: false, price: 120, images, delivery_method: "pickup", ...extra });
const created = await call("POST", "/api/listings", listingBody(await photos(T.alice)), T.alice);
assert.equal(created.status, 201, created.text);
const L = created.body.id ?? created.body.listing?.id;
const conv = await call("POST", "/api/messages/conversations", { listing_id: L, body: "Hi, is it available?" }, T.carol);
const C = conv.body.conversation_id;
await call("POST", `/api/messages/conversations/${C}`, { body: "Yes it is" }, T.alice);
await call("POST", `/api/follows/${alice.id}`, undefined, T.carol);
await call("POST", "/api/reports", { reported_user_id: alice.id, reason: "report_reason_scam", detail: "test report" }, T.carol);
await exec("INSERT INTO notifications (user_id, type, message_en, message_ka) VALUES (?1, 'test', 'x', 'x')", alice.id);
const P = (await one("INSERT INTO payments (user_id, listing_id, product, amount, status, bank_order_id) VALUES (?1, ?2, 'boost', 5, 'pending', 'BOG-ORDER-PRIVATE') RETURNING id", alice.id, L)).id;
const R = (await one("SELECT id FROM reports ORDER BY id DESC LIMIT 1")).id;
await exec("INSERT INTO waitlist (email) VALUES ('waiting.person@example.com')");

// ── collect every answer ─────────────────────────────────────────────────────
const inventory = [...new Set(app.routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path}`))];
const fill = (p) => p
  .replace(":userId", String(alice.id)).replace(":listingId", String(L)).replace(":username", "alice").replace(":code", "NOPE")
  .replace("/*", "/uploads/x.webp")
  .replace(/\/api\/payments\/:id/, `/api/payments/${P}`)
  .replace(/\/api\/messages\/conversations\/:id/, `/api/messages/conversations/${C}`)
  .replace(/\/api\/admin\/reports\/:id/, `/api/admin/reports/${R}`)
  .replace(":id", String(L));
const answers = []; // { caller, key, self, admin, text, body }
const keep = (caller, key, r, kind = {}) => answers.push({ caller, key, status: r.status, text: r.text, body: r.body, ...kind });
for (const key of inventory.filter((k) => k.startsWith("GET "))) {
  const p = fill(key.slice(4));
  if (p.startsWith("/api/admin/")) { keep("admin", key, await call("GET", p, undefined, T.admin), { admin: true }); continue; }
  keep("visitor", key, await call("GET", p));
  keep("carol", key, await call("GET", p, undefined, T.carol), { self: key === "GET /api/auth/me" });
}
// Answers to writes: what a member gets back when they act.
keep("bob", "POST /api/listings", await call("POST", "/api/listings", listingBody(await photos(T.bob), { title: "Bob's silver wig" }), T.bob), { self: true });
const bc = await call("POST", "/api/messages/conversations", { listing_id: L, body: "Bob asks too" }, T.bob);
keep("bob", "POST /api/messages/conversations", bc);
keep("bob", "POST /api/messages/conversations/:id", await call("POST", `/api/messages/conversations/${bc.body.conversation_id}`, { body: "again" }, T.bob));
keep("bob", "POST /api/follows/:userId", await call("POST", `/api/follows/${alice.id}`, undefined, T.bob));
keep("bob", "POST /api/blocks/:userId", await call("POST", `/api/blocks/${carol.id}`, undefined, T.bob));
keep("bob", "POST /api/favorites", await call("POST", "/api/favorites", { listing_id: L }, T.bob));
keep("bob", "POST /api/reports", await call("POST", "/api/reports", { reported_user_id: alice.id, listing_id: L, reason: "report_reason_scam" }, T.bob));
keep("bob", "PATCH /api/auth/me", await call("PATCH", "/api/auth/me", { bio: "bob's new bio" }, T.bob), { self: true });
keep("bob", "POST /api/auth/login", await call("POST", "/api/auth/login", { email: mail("bob"), password: PW }), { self: true });
keep("visitor", "POST /api/waitlist", await call("POST", "/api/waitlist", { email: "someone.new@example.com" }));
// Sign-up returns the new account (its row includes session_version, which
// shapeUser() must remove), and every sign-in answer collected above.
const reg = await call("POST", "/api/auth/register", { username: "newbie", email: mail("newbie"), password: PW, deviceId: "device-of-newbie-0123456789" });
assert.equal(reg.status, 201, "sign-up must work for this check: " + reg.text);
keep("newbie", "POST /api/auth/register", reg, { self: true });
answers.push(...signIns);

// Field names in an answer (nested objects and arrays included).
const keysOf = (v, out = new Set()) => {
  if (Array.isArray(v)) v.forEach((x) => keysOf(x, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { out.add(k); keysOf(x, out); }
  return out;
};

// The shape of an answer: field names with their types (for writing contracts).
const shapeOf = (v) => Array.isArray(v) ? (v.length ? [shapeOf(v[0])] : []) : v === null ? "null" : typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shapeOf(x)])) : typeof v;
if (process.argv.includes("--shapes")) {
  for (const a of answers.filter((x) => !x.admin && x.status < 300)) console.log(`${a.caller} ${a.key}
  ${JSON.stringify(shapeOf(a.body))}`);
  await proxy.dispose();
  process.exit(0);
}
if (DISCOVER) {
  for (const a of answers.filter((x) => !x.admin)) console.log(`${a.caller.padEnd(8)} ${String(a.status).padEnd(4)} ${a.key.padEnd(44)} ${[...keysOf(a.body)].sort().join(" ")}`);
  await proxy.dispose();
  process.exit(0);
}

const NEVER_KEYS = ["password_hash", "token_hash", "value_hash", "session_version", "email_canonical", "google_id", "user_agent", "ip"];
const NEVER_TEXT = [/pbkdf2_sha256\$/, /device-of-[a-z]+-0123456789/];
const PRIVATE_KEYS = ["email", "ban_reason", "banned_until", "warning_count", "balance", "access_status", "email_verified", "message_emails"];
const otherEmails = (caller) => ["alice", "bob", "carol", "boss", "dave"].filter((u) => u !== caller).map(mail).concat(["waiting.person@example.com"]);

function k1Problems(list) {
  const out = [];
  for (const a of list) {
    const keys = keysOf(a.body);
    for (const k of NEVER_KEYS) if (keys.has(k)) out.push(`${a.caller} ${a.key}: field "${k}"`);
    for (const re of NEVER_TEXT) if (re.test(a.text)) out.push(`${a.caller} ${a.key}: matches ${re}`);
  }
  return out;
}
function k2Problems(list) {
  const out = [];
  for (const a of list.filter((x) => !x.admin)) {
    for (const e of otherEmails(a.caller)) if (a.text.includes(e)) out.push(`${a.caller} ${a.key}: contains the email of ${e.split(".")[0]}`);
    if (a.text.includes("PRIVATE-BAN-REASON")) out.push(`${a.caller} ${a.key}: contains a suspension reason`);
    if (a.text.includes("BOG-ORDER-PRIVATE")) out.push(`${a.caller} ${a.key}: contains someone else's bank order id`);
    if (a.self) continue; // their own account answer: own email etc. are fine
    const keys = keysOf(a.body);
    for (const k of PRIVATE_KEYS) if (keys.has(k)) out.push(`${a.caller} ${a.key}: field "${k}"`);
  }
  return out;
}

await test(`K1 no password hash, token or device hash, session version, canonical email, IP or user agent in any of ${answers.length} answers (admin and own account included)`, () => {
  assert.ok(answers.length >= 70, `only ${answers.length} answers collected`);
  assert.deepEqual(k1Problems(answers), []);
});

await test("K2 visitors and other members never see another member's email, suspension reason, bank order or private account fields", () => {
  assert.deepEqual(k2Problems(answers), []);
});

await test("K3 self-check: a planted leak in each category is reported", () => {
  const planted = [
    { caller: "carol", key: "GET /x", text: JSON.stringify({ user: { password_hash: "pbkdf2_sha256$1$a$b" } }), body: { user: { password_hash: "pbkdf2_sha256$1$a$b" } } },
    { caller: "carol", key: "GET /y", text: `<meta content="${mail("alice")}">`, body: undefined },
    { caller: "carol", key: "GET /z", text: JSON.stringify({ seller: { email: "x" } }), body: { seller: { email: "x" } } },
  ];
  assert.equal(k1Problems([planted[0]]).length, 2, "hash field and hash text");
  assert.ok(k2Problems([planted[1]]).some((p) => /email of alice/.test(p)), "an email inside HTML");
  assert.ok(k2Problems([planted[2]]).some((p) => /field "email"/.test(p)), "a nested email field");
  // The real answers include the ones that matter most.
  for (const must of ["GET /api/users/:username", "GET /api/listings/:id", "GET /item/:id", "GET /u/:username", "GET /api/messages/conversations/:id", "GET /api/reviews/:userId"]) {
    assert.ok(answers.some((a) => a.key === must && a.status === 200), `${must} was answered (200) and checked`);
  }
  assert.ok(answers.some((a) => a.admin && a.status === 200 && a.text.includes(mail("alice"))), "admin answers were collected (they may show emails)");
});

await test("K4 second safety net: shapeUser() removes the password hash, session version and Google id even from a full user row", async () => {
  // Every answer today passes an explicit column list (see N13), so K1 alone
  // would not notice if this net were removed; this checks it directly.
  const row = await one("SELECT * FROM users WHERE id = ?1", alice.id);
  assert.ok("password_hash" in row && "session_version" in row && "google_id" in row, "the users table still has these columns");
  const shaped = shapeUser(row);
  for (const k of ["password_hash", "session_version", "google_id"]) assert.equal(k in shaped, false, `${k} removed`);
  assert.equal(shaped.username, "alice", "the rest is kept");
});

// ── API response contract (tests/worker/api-contract.mjs) ───────────────────
// Data so that every list the frontend reads has at least one row to check.
const bobRow = await one("SELECT id FROM users WHERE username = 'bob'");
await call("POST", "/api/favorites", { listing_id: L }, T.carol);
const EV = (await one("INSERT INTO events (title, kind, starts_on, place, description) VALUES ('Contract fest', 'convention', '2099-05-01', 'Tbilisi', 'x') RETURNING id")).id;
await exec("INSERT INTO notifications (user_id, type, message_en, message_ka, link) VALUES (?1, 'new_listing', 'x', 'x', ?2)", carol.id, `/item/${L}`);
const sellerReview = await call("POST", "/api/reviews", { listing_id: L, rating: 5, comment: "Great", seller_id: alice.id }, T.carol);
const buyerReview = await call("POST", "/api/reviews", { listing_id: L, rating: 4, review_type: "buyer", buyer_id: carol.id }, T.alice);
const PC = (await one("INSERT INTO payments (user_id, listing_id, product, amount, status, bank_order_id) VALUES (?1, ?2, 'boost', 5, 'paid', 'BOG-CONTRACT-1') RETURNING id", carol.id, L)).id;
await call("POST", `/api/blocks/${bobRow.id}`, undefined, T.carol);
const contractPath = (route) => route.slice(4)
  .replace("/api/auth/search-user", "/api/auth/search-user?q=ali")
  .replace(":code", "NOPE").replace(":username", "alice")
  .replace("/api/reviews/buyer/:userId", `/api/reviews/buyer/${carol.id}`)
  .replace(":userId", String(alice.id))
  .replace("/api/events/:id", `/api/events/${EV}`)
  .replace("/api/payments/:id", `/api/payments/${PC}`)
  .replace("/api/messages/conversations/:id", `/api/messages/conversations/${C}`)
  .replace(":id", String(L));
const contractAnswers = [];
for (const entry of CONTRACT) {
  const token = entry.as === "visitor" ? undefined : T[entry.as];
  const r = await call("GET", contractPath(entry.route), undefined, token);
  contractAnswers.push({ entry, r });
}

await test(`C1 every answer the frontend reads has its fields with the right types (${CONTRACT.length} contracts)`, () => {
  assert.equal(sellerReview.status, 201, "fixture: carol reviews alice: " + sellerReview.text);
  assert.equal(buyerReview.status, 201, "fixture: alice reviews carol as a buyer: " + buyerReview.text);
  const problems = [];
  for (const { entry, r } of contractAnswers) {
    if (r.status !== 200) { problems.push(`${entry.route} as ${entry.as}: status ${r.status} ${r.text.slice(0, 120)}`); continue; }
    problems.push(...contractProblems(entry, r.body));
  }
  assert.deepEqual(problems, []);
});

await test("C2 every read in src/lib/api.js has a contract or a recorded reason (and no stale reasons)", () => {
  const reads = frontendReads(fs.readFileSync(path.join(REPO, "src/lib/api.js"), "utf8"));
  assert.ok(reads.length >= 25, `only ${reads.length} reads found: the extraction broke`);
  const contracted = new Set(CONTRACT.map((e) => bareRoute(e.route)));
  const excused = new Set(Object.keys(NOT_CONTRACTED).map(bareRoute));
  assert.deepEqual(reads.filter((r) => !contracted.has(bareRoute(r)) && !excused.has(bareRoute(r))), [], "reads with no contract and no reason");
  assert.deepEqual([...excused].filter((x) => !reads.map(bareRoute).includes(x)), [], "reasons for reads the frontend no longer makes");
  const inventory = new Set(app.routes.map((r) => bareRoute(`${r.method} ${r.path}`)));
  assert.deepEqual(CONTRACT.map((e) => e.route).filter((x) => !inventory.has(bareRoute(x))), [], "contracts for routes the Worker doesn't have");
});

await test("C3 the contract answers carry no secrets and no one else's private data", () => {
  const OWN = new Set(["GET /api/auth/me", "GET /api/listings/me", "GET /api/payments/:id"]);
  const list = contractAnswers.map(({ entry, r }) => ({ caller: entry.as, key: entry.route, status: r.status, text: r.text, body: r.body, self: OWN.has(entry.route) }));
  assert.deepEqual([...k1Problems(list), ...k2Problems(list)], []);
});

await test("C4 self-check: a renamed field, a changed type and an empty list are reported", () => {
  const item = contractAnswers.find((x) => x.entry.route === "GET /api/listings/:id");
  const { title, ...renamed } = item.r.body;
  assert.ok(contractProblems(item.entry, { ...renamed, name: title }).includes("GET /api/listings/:id .title: missing"));
  assert.ok(contractProblems(item.entry, { ...item.r.body, price: String(item.r.body.price) }).some((p) => /\.price: string, expected number\|null/.test(p)));
  const catalog = contractAnswers.find((x) => x.entry.route === "GET /api/listings");
  assert.match(contractProblems(catalog.entry, [])[0], /expected a non-empty list/);
});

await proxy.dispose();
const passed = results.filter(Boolean).length;
console.log(`\nLeak tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
