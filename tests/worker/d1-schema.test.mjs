// Phase 1 test: applies migrations/ to a FRESH local D1 database (scratch folder,
// not the repo) with `wrangler d1 migrations apply --local`, then verifies the
// schema against the PostgreSQL schema and tests constraints/behaviour.
// Usage: node tests/worker/d1-schema.test.mjs  (or npm run test:worker)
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
const env = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" };
const wrangler = (args) => spawnSync(process.execPath, [path.join(REPO, "node_modules/wrangler/bin/wrangler.js"), ...args], { cwd: REPO, env, encoding: "utf8" });

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(true); console.log("PASS " + name); }
  catch (e) { results.push(false); console.log("FAIL " + name + "\n     " + (e.message || e).toString().split("\n").slice(0, 4).join("\n     ")); }
}

// ── apply migrations twice ───────────────────────────────────────────────────
let first, second;
await test("migration applies cleanly to an empty local D1 database", async () => {
  first = wrangler(["d1", "migrations", "apply", "DB", "--local", "--persist-to", STATE]);
  assert.equal(first.status, 0, (first.stdout + first.stderr).slice(-1500));
  assert.match(first.stdout + first.stderr, /0001_init\.sql/);
  assert.match(first.stdout + first.stderr, /0002_rate_limits\.sql/);
});
await test("re-running apply is a no-op (migration tracked, not re-run)", async () => {
  second = wrangler(["d1", "migrations", "apply", "DB", "--local", "--persist-to", STATE]);
  assert.equal(second.status, 0, (second.stdout + second.stderr).slice(-1500));
  assert.match(second.stdout + second.stderr, /No migrations to apply/i);
});

const req = createRequire(path.join(REPO, "package.json"));
const { getPlatformProxy } = await import(pathToFileURL(req.resolve("wrangler")).href);
// `wrangler ... --persist-to X` stores data under X/v3; getPlatformProxy takes that inner folder.
const proxy = await getPlatformProxy({ configPath: path.join(REPO, "wrangler.jsonc"), remoteBindings: false, persist: { path: path.join(STATE, "v3") } });
const DB = proxy.env.DB;
const all = async (sql, ...b) => (await DB.prepare(sql).bind(...b).all()).results;
const one = async (sql, ...b) => DB.prepare(sql).bind(...b).first();

// ── expected structure, parsed from the PostgreSQL schema ───────────────────
const pg = fs.readFileSync(path.join(REPO, "tests/worker/fixtures/postgres-schema.sql"), "utf8");
const pgCols = {};
for (const m of pg.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\n\);/g)) {
  pgCols[m[1]] = new Set();
  for (const line of m[2].split("\n")) { const w = line.trim().match(/^(\w+)\s/); if (w && !/^(UNIQUE|PRIMARY|FOREIGN|CHECK|CONSTRAINT)$/i.test(w[1])) pgCols[m[1]].add(w[1].toLowerCase()); }
}
for (const m of pg.matchAll(/ALTER TABLE (\w+) ADD COLUMN IF NOT EXISTS (\w+)/g)) pgCols[m[1]].add(m[2].toLowerCase());
const EXPECTED_TABLES = Object.keys(pgCols).sort();

// Worker-only tables added by later migrations (not in the PostgreSQL schema).
const WORKER_ONLY_TABLES = ["rate_limits", "admin_auth_log", "admin_action_log", "account_signals", "blocks", "message_emails", "payments", "follows", "events", "revoked_sessions"]; // migrations 0002, 0003, 0004, 0005, 0007, 0008, 0009, 0011, 0012, 0014
// Intentional column changes by migrations 0003 (auth hardening), 0005 (sign-up protection), 0006 (account type), 0008 (message emails), 0009 (payments), 0012 (events) and 0013 (invite limits, ban reason / end).
const COL_RENAMED = { auth_tokens: { token: "token_hash" } };
const COL_ADDED = { users: ["session_version", "email_canonical", "account_type", "message_emails", "cover_url", "ban_reason", "banned_until"], listings: ["boosted_until", "paid_until", "awaiting_payment", "event_id"], notifications: ["link"], invite_codes: ["max_uses", "uses", "expires_at", "note"] };
const expectedCols = (t) => [...[...pgCols[t]].map((c) => COL_RENAMED[t]?.[c] || c), ...(COL_ADDED[t] || [])];
await test(`exactly the ${EXPECTED_TABLES.length} application tables + ${WORKER_ONLY_TABLES.join(", ")} exist (plus D1/SQLite internals only)`, async () => {
  const rows = await all("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
  const names = rows.map((r) => r.name);
  const app = names.filter((n) => !/^(sqlite_|_cf_|d1_migrations$)/.test(n)).sort();
  assert.deepEqual(app, [...EXPECTED_TABLES, ...WORKER_ONLY_TABLES].sort());
  console.log("     internal tables: " + names.filter((n) => /^(sqlite_|_cf_|d1_migrations$)/.test(n)).join(", "));
});
await test("every table has exactly the same column names as the PostgreSQL schema", async () => {
  let total = 0;
  for (const t of EXPECTED_TABLES) {
    const cols = (await all(`SELECT name FROM pragma_table_info('${t}')`)).map((r) => r.name);
    total += cols.length;
    assert.deepEqual([...cols].sort(), [...expectedCols(t)].sort(), "table " + t);
  }
  console.log("     columns in total: " + total);
});
await test("foreign keys and ON DELETE rules match the PostgreSQL schema", async () => {
  const want = [];
  for (const m of pg.matchAll(/(\w+)\s+INTEGER\s+REFERENCES\s+(\w+)\(id\)\s+ON DELETE (CASCADE|SET NULL)/g)) want.push(m);
  // table for each FK line: walk the CREATE TABLE blocks
  const expected = new Set();
  for (const m of pg.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\n\);/g))
    for (const f of m[2].matchAll(/(\w+)\s+INTEGER\s+REFERENCES\s+(\w+)\(id\)\s+ON DELETE (CASCADE|SET NULL)/g)) expected.add(`${m[1]}.${f[1]} -> ${f[2]} ${f[3]}`);
  const actual = new Set();
  for (const t of EXPECTED_TABLES)
    for (const r of await all(`SELECT "from" AS col, "table" AS ref, on_delete FROM pragma_foreign_key_list('${t}')`)) actual.add(`${t}.${r.col} -> ${r.ref} ${r.on_delete}`);
  // Worker-only foreign keys on application tables (migration 0012: a listing's event tag).
  for (const extra of ["listings.event_id -> events SET NULL"]) expected.add(extra);
  assert.deepEqual([...actual].sort(), [...expected].sort());
  console.log("     foreign keys: " + actual.size);
});
await test("unique constraints present (users.username/email/google_id, tokens, favorites, reviews, waitlist, invite codes)", async () => {
  const uniq = [];
  for (const t of EXPECTED_TABLES)
    for (const ix of await all(`SELECT name, "unique" AS u, origin FROM pragma_index_list('${t}')`))
      if (ix.u === 1 && ix.origin !== "pk") uniq.push(`${t}(${(await all(`SELECT name FROM pragma_index_info('${ix.name}')`)).map((c) => c.name).join(",")})`);
  for (const w of ["users(username)", "users(email)", "users(google_id)", "auth_tokens(token_hash)", "favorites(user_id,listing_id)", "reviews(listing_id,reviewer_id,review_type)", "waitlist(email)", "invite_codes(code)"])
    assert.ok(uniq.includes(w), "missing unique " + w + " in " + uniq.join(" "));
  console.log("     unique constraints: " + uniq.length);
});
await test("foreign-key columns are indexed", async () => {
  const fkCols = [];
  for (const t of EXPECTED_TABLES) for (const r of await all(`SELECT "from" AS col FROM pragma_foreign_key_list('${t}')`)) fkCols.push([t, r.col]);
  for (const [t, c] of fkCols) {
    let covered = false;
    for (const ix of await all(`SELECT name FROM pragma_index_list('${t}')`)) {
      const first = (await all(`SELECT name FROM pragma_index_info('${ix.name}') ORDER BY seqno`))[0]?.name;
      if (first === c) covered = true;
    }
    assert.ok(covered, `${t}.${c} has no index starting with it`);
  }
  console.log("     foreign-key columns checked: " + fkCols.length);
});
await test("nothing is seeded: no users, no invite codes, no settings", async () => {
  for (const t of EXPECTED_TABLES) assert.equal((await one(`SELECT count(*) AS n FROM ${t}`)).n, 0, t);
});

// ── behaviour ────────────────────────────────────────────────────────────────
await test("D1 enforces foreign keys without any PRAGMA", async () => {
  await assert.rejects(DB.prepare("INSERT INTO listings (seller_id, title) VALUES (999999, 'x')").run(), /FOREIGN KEY/i);
});
await test("user defaults: WAITLIST, booleans 0, balance 0, ISO timestamp", async () => {
  const u = await one("INSERT INTO users (username, email) VALUES ('alice', 'alice@example.com') RETURNING *");
  assert.equal(u.access_status, "WAITLIST"); assert.equal(u.is_admin, 0); assert.equal(u.email_verified, 0); assert.equal(u.balance, 0);
  assert.match(u.created_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/); assert.equal(u.password_hash, null);
});
await test("email uniqueness is case-insensitive; username uniqueness unchanged", async () => {
  await assert.rejects(DB.prepare("INSERT INTO users (username, email) VALUES ('alice2', 'ALICE@example.com')").run(), /UNIQUE/i);
  await assert.rejects(DB.prepare("INSERT INTO users (username, email) VALUES ('alice', 'other@example.com')").run(), /UNIQUE/i);
  assert.equal((await one("SELECT id FROM users WHERE email = 'Alice@Example.com'")).id > 0, true, "lookup ignores case");
});
await test("CHECK rules reject bad values", async () => {
  const bad = [
    "INSERT INTO users (username, email, access_status) VALUES ('b1', 'b1@example.com', 'SUPERADMIN')",
    "INSERT INTO users (username, email, is_admin) VALUES ('b2', 'b2@example.com', 2)",
    "INSERT INTO users (username, email) VALUES ('" + "x".repeat(31) + "', 'b3@example.com')",
    "INSERT INTO users (username, email, balance) VALUES ('b4', 'b4@example.com', -1)",
    "INSERT INTO auth_tokens (user_id, token_hash, type, expires_at) VALUES (1, 't1', 'magic_link', '2099-01-01T00:00:00.000Z')",
    "INSERT INTO listings (seller_id, title, status) VALUES (1, 't', 'archived')",
    "INSERT INTO listings (seller_id, title, rental_duration) VALUES (1, 't', '2_weeks')",
    "INSERT INTO listings (seller_id, title, delivery_method) VALUES (1, 't', 'drone')",
    "INSERT INTO listings (seller_id, title, included_items) VALUES (1, 't', 'not json')",
    "INSERT INTO listings (seller_id, title, included_items) VALUES (1, 't', '{\"a\":1}')",
    "INSERT INTO listings (seller_id, title, price) VALUES (1, 't', -5)",
    "INSERT INTO listings (seller_id, title) VALUES (1, '" + "t".repeat(201) + "')",
    "INSERT INTO reviews (reviewer_id, review_type, rating) VALUES (1, 'seller', 6)",
    "INSERT INTO reviews (reviewer_id, review_type, rating) VALUES (1, 'neighbour', 5)",
    "INSERT INTO reports (reporter_id, reason, status) VALUES (1, 'r', 'escalated')",
    "INSERT INTO invite_codes (code) VALUES ('lowercase1')",
  ];
  for (const sql of bad) await assert.rejects(DB.prepare(sql).run(), /CHECK|constraint/i, sql);
});
await test("valid values are accepted (listing defaults, JSON array, uppercase invite code, report statuses)", async () => {
  const l = await one("INSERT INTO listings (seller_id, title, included_items, rental_duration, delivery_method, price) VALUES (1, 'Wig', '[\"wig\",\"cap\"]', '3_days', 'both', 49.99) RETURNING *");
  assert.equal(l.status, "active"); assert.equal(l.is_active, 1); assert.equal(l.is_featured, 0); assert.deepEqual(JSON.parse(l.included_items), ["wig", "cap"]); assert.equal(l.price, 49.99);
  const l2 = await one("INSERT INTO listings (seller_id, title) VALUES (1, 'No items') RETURNING included_items"); assert.equal(l2.included_items, "[]");
  await DB.prepare("INSERT INTO invite_codes (code) VALUES ('PRIV4TE1')").run();
  for (const s of ["open", "reviewed", "resolved", "dismissed", "ignored"]) await DB.prepare("INSERT INTO reports (reporter_id, reason, status) VALUES (1, 'report_reason_other', ?1)").bind(s).run();
  await DB.prepare("DELETE FROM reports").run(); await DB.prepare("DELETE FROM invite_codes").run();
});
await test("ON DELETE behaviour: deleting a listing cascades images/favorites/conversations/messages and clears review/report links", async () => {
  await DB.prepare("INSERT INTO users (username, email) VALUES ('bob', 'bob@example.com')").run(); // id 2
  const L = (await one("INSERT INTO listings (seller_id, title) VALUES (1, 'Sword') RETURNING id")).id;
  await DB.batch([
    DB.prepare("INSERT INTO listing_images (listing_id, image_url) VALUES (?1, '/api/media/a.webp')").bind(L),
    DB.prepare("INSERT INTO favorites (user_id, listing_id) VALUES (2, ?1)").bind(L),
    DB.prepare("INSERT INTO conversations (listing_id, buyer_id, seller_id) VALUES (?1, 2, 1)").bind(L),
  ]);
  const C = (await one("SELECT id FROM conversations WHERE listing_id = ?1", L)).id;
  const M = (await one("INSERT INTO messages (conversation_id, sender_id, recipient_id, body) VALUES (?1, 2, 1, 'hi') RETURNING id", C)).id;
  await DB.batch([
    DB.prepare("INSERT INTO message_attachments (message_id, image_url) VALUES (?1, '/api/media/b.webp')").bind(M),
    DB.prepare("INSERT INTO reviews (listing_id, reviewer_id, seller_id, review_type, rating) VALUES (?1, 2, 1, 'seller', 5)").bind(L),
    DB.prepare("INSERT INTO reports (reporter_id, listing_id, conversation_id, reason) VALUES (2, ?1, ?2, 'report_reason_scam')").bind(L, C),
  ]);
  await DB.prepare("DELETE FROM listings WHERE id = ?1").bind(L).run();
  for (const t of ["listing_images", "favorites", "conversations", "messages", "message_attachments"]) assert.equal((await one(`SELECT count(*) AS n FROM ${t}`)).n, 0, t + " should cascade");
  const r = await one("SELECT listing_id FROM reviews WHERE reviewer_id = 2"); assert.equal(r.listing_id, null, "review kept, listing link cleared");
  const rep = await one("SELECT listing_id, conversation_id FROM reports WHERE reporter_id = 2"); assert.equal(rep.listing_id, null); assert.equal(rep.conversation_id, null);
});
await test("review uniqueness per (listing, reviewer, type)", async () => {
  const L = (await one("INSERT INTO listings (seller_id, title) VALUES (1, 'Cape') RETURNING id")).id;
  await DB.prepare("INSERT INTO reviews (listing_id, reviewer_id, review_type, rating) VALUES (?1, 2, 'seller', 4)").bind(L).run();
  await DB.prepare("INSERT INTO reviews (listing_id, reviewer_id, review_type, rating) VALUES (?1, 2, 'buyer', 4)").bind(L).run();
  await assert.rejects(DB.prepare("INSERT INTO reviews (listing_id, reviewer_id, review_type, rating) VALUES (?1, 2, 'seller', 3)").bind(L).run(), /UNIQUE/i);
  const up = await one("INSERT INTO reviews (listing_id, reviewer_id, review_type, rating) VALUES (?1, 2, 'seller', 2) ON CONFLICT (listing_id, reviewer_id, review_type) DO UPDATE SET rating = excluded.rating RETURNING rating", L);
  assert.equal(up.rating, 2, "upsert used by the reviews route works");
});
await test("ids are never reused after deletion (AUTOINCREMENT)", async () => {
  const a = (await one("INSERT INTO users (username, email) VALUES ('tmp1', 'tmp1@example.com') RETURNING id")).id;
  await DB.prepare("DELETE FROM users WHERE id = ?1").bind(a).run();
  const b = (await one("INSERT INTO users (username, email) VALUES ('tmp2', 'tmp2@example.com') RETURNING id")).id;
  assert.ok(b > a, `new id ${b} must be greater than deleted id ${a}`);
});
await test("ISO timestamps compare correctly as text (token expiry check)", async () => {
  await DB.prepare("INSERT INTO auth_tokens (user_id, token_hash, type, expires_at) VALUES (1, 'past', 'password_reset', '2000-01-01T00:00:00.000Z'), (1, 'future', 'password_reset', '2999-01-01T00:00:00.000Z')").run();
  const valid = await all("SELECT token_hash AS token FROM auth_tokens WHERE expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')");
  assert.deepEqual(valid.map((r) => r.token), ["future"]);
  const jsNow = new Date().toISOString(); // the API will write expiry times this way
  assert.match(jsNow, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
});

await proxy.dispose();
console.log(`\nPhase 1 D1 schema tests: ${results.filter(Boolean).length} passed, ${results.filter((x) => !x).length} failed (of ${results.length})`);
process.exit(results.every(Boolean) ? 0 : 1);
