// Migration safety (LOCAL ONLY: scratch databases in a temporary folder, a
// throw-away wrangler config with a dummy database id; never Cloudflare).
//
//   node tests/worker/migrations.test.mjs            run the checks (also in npm run test:worker)
//   node tests/worker/migrations.test.mjs --lock-new add NEW migration files to the lock
//
// What it proves:
//   M1  migration files are numbered 0001, 0002, … with no gap or duplicate.
//   M2  a migration that was already written and locked is never edited
//       afterwards (tests/worker/fixtures/migrations.lock.json). Production
//       keeps a record of the files it applied by NAME only: an edited file is
//       never re-run there, so production and a fresh database would differ.
//   M3  statements that remove or rewrite data (DROP TABLE/COLUMN/INDEX,
//       DELETE, UPDATE, RENAME) appear only in files reviewed for it: listed
//       in the lock's "reviewedDataChanges" or marked in the file with
//       `-- migration-review: <why this is safe>`.
//   U1  UPGRADE: a database at the production state (the lock's
//       "productionApplied") filled with representative data in every table
//       takes all newer migrations through the real `wrangler d1 migrations
//       apply`: no row is lost, integrity (quick_check; D1 refuses integrity_check) and foreign-key checks pass, and the
//       real app still signs members in and reads their listings and chats.
//   U2  migration 0015 (usernames unique in any letter case) refuses a
//       database with "Mika" and "mika", changes nothing, and applies after
//       the duplicate is renamed (the production precondition in ROADMAP 0.3).
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";

const REPO = path.resolve(process.argv.find((a, i) => i >= 2 && !a.startsWith("--")) || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
const MIG_DIR = path.join(REPO, "migrations");
const LOCK_FILE = path.join(REPO, "tests/worker/fixtures/migrations.lock.json");
const sha = (file) => crypto.createHash("sha256").update(fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n")).digest("hex");
const migrationFiles = () => fs.readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const lock = JSON.parse(fs.readFileSync(LOCK_FILE, "utf8"));

if (process.argv.includes("--lock-new")) {
  // Adds files that are not locked yet. Never changes a locked hash: an edited
  // locked migration must be reverted and the change made in a NEW migration.
  const added = [];
  for (const f of migrationFiles()) if (!lock.files[f]) { lock.files[f] = sha(path.join(MIG_DIR, f)); added.push(f); }
  fs.writeFileSync(LOCK_FILE, JSON.stringify(lock, null, 2) + "\n");
  console.log(added.length ? "Locked: " + added.join(", ") : "Nothing new to lock.");
  process.exit(0);
}

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(true); console.log("PASS " + name); }
  catch (e) { results.push(false); console.log("FAIL " + name + "\n     " + (e.message || e).toString().split("\n").slice(0, 8).join("\n     ")); }
}

// ── static checks ─────────────────────────────────────────────────────────────
await test("M1 migration files are numbered 0001… in order, no gap, no duplicate, lower-case names", () => {
  const files = migrationFiles();
  files.forEach((f, i) => {
    assert.match(f, /^\d{4}_[a-z0-9_]+\.sql$/, `bad file name ${f}`);
    assert.equal(Number(f.slice(0, 4)), i + 1, `expected migration number ${String(i + 1).padStart(4, "0")}, found ${f}`);
  });
  const other = fs.readdirSync(MIG_DIR).filter((f) => !f.endsWith(".sql"));
  assert.deepEqual(other, [], "only .sql files belong in migrations/");
});

await test("M2 locked migrations are unchanged, every migration is locked, production point exists", () => {
  const files = migrationFiles();
  for (const [f, hash] of Object.entries(lock.files)) {
    assert.ok(files.includes(f), `${f} is locked but was deleted or renamed: never remove an applied migration`);
    assert.equal(sha(path.join(MIG_DIR, f)), hash, `${f} was EDITED after it was locked. Revert it and put the change in a new migration.`);
  }
  const unlocked = files.filter((f) => !lock.files[f]);
  assert.deepEqual(unlocked, [], "new migration(s) not locked yet: review them, then run `node tests/worker/migrations.test.mjs --lock-new`");
  assert.ok(files.some((f) => f.startsWith(lock.productionApplied + "_")), `productionApplied ${lock.productionApplied} has no file`);
});

// Statements that remove or rewrite data. Trigger bodies are left out: they
// describe future behaviour, they don't change data when the migration runs.
const DATA_CHANGE = /\b(DROP\s+(TABLE|INDEX|VIEW|TRIGGER)|ALTER\s+TABLE\s+\w+\s+(DROP|RENAME)|DELETE\s+FROM|UPDATE\s+\w+\s+SET|REPLACE\s+INTO|INSERT\s+OR\s+REPLACE)\b/i;
const statementsOf = (sql) => sql
  .replace(/--.*$/gm, "")
  .replace(/CREATE\s+TRIGGER[\s\S]*?\bEND\s*;/gi, "")
  .split(";").map((s) => s.trim()).filter(Boolean);
await test("M3 statements that remove or rewrite data appear only in reviewed migrations", () => {
  const unreviewed = [];
  for (const f of migrationFiles()) {
    const sql = fs.readFileSync(path.join(MIG_DIR, f), "utf8");
    const risky = statementsOf(sql).filter((s) => DATA_CHANGE.test(s));
    if (!risky.length) continue;
    const reviewed = lock.reviewedDataChanges.includes(f) || /^--\s*migration-review:\s*\S.{9,}/m.test(sql);
    if (!reviewed) unreviewed.push(`${f}: ${risky.map((s) => s.split("\n")[0].slice(0, 70)).join(" | ")}`);
  }
  for (const f of lock.reviewedDataChanges) assert.ok(migrationFiles().includes(f), `reviewedDataChanges lists missing file ${f}`);
  assert.deepEqual(unreviewed, [], "add `-- migration-review: <why no data is lost>` to the file after checking it");
});

await test("M3b the data-change scan really finds data changes (self-check)", () => {
  for (const s of ["DROP TABLE x;", "ALTER TABLE a DROP COLUMN b;", "ALTER TABLE a RENAME TO b;", "DELETE FROM users;", "UPDATE users SET a = 1;", "INSERT OR REPLACE INTO t VALUES (1);"]) {
    assert.ok(statementsOf(s).some((x) => DATA_CHANGE.test(x)), s);
  }
  for (const s of ["CREATE TABLE t (a INTEGER);", "ALTER TABLE t ADD COLUMN b TEXT;", "CREATE INDEX i ON t(a);", "CREATE TRIGGER tr AFTER UPDATE ON t BEGIN UPDATE t SET a = 1; END;", "-- DELETE FROM users"]) {
    assert.ok(!statementsOf(s).some((x) => DATA_CHANGE.test(x)), s);
  }
});

// ── scratch databases ────────────────────────────────────────────────────────
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "cosmeo-migrations-"));
process.on("exit", () => { try { fs.rmSync(SCRATCH, { recursive: true, force: true }); } catch { /* best effort */ } });
const wenv = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" };
const req = createRequire(path.join(REPO, "package.json"));
const { getPlatformProxy } = await import(pathToFileURL(req.resolve("wrangler")).href);

// A database whose migrations folder holds only the files we copy into it.
function scratchDb(name) {
  const dir = path.join(SCRATCH, name);
  const m = path.join(dir, "migrations");
  fs.mkdirSync(m, { recursive: true });
  const config = path.join(dir, "wrangler.json");
  // Dummy id and names: this config can only ever point at a local database.
  fs.writeFileSync(config, JSON.stringify({
    name: "cosmeo-migration-test", compatibility_date: "2026-11-01", compatibility_flags: ["nodejs_compat"],
    d1_databases: [{ binding: "DB", database_name: "cosmeo-migration-test", database_id: "00000000-0000-4000-8000-000000000000", migrations_dir: m }],
    r2_buckets: [{ binding: "MEDIA", bucket_name: "cosmeo-migration-test-media" }],
  }));
  const state = path.join(dir, "state");
  return {
    copy: (files) => { for (const f of files) fs.copyFileSync(path.join(MIG_DIR, f), path.join(m, f)); },
    apply: () => spawnSync(process.execPath, [path.join(REPO, "node_modules/wrangler/bin/wrangler.js"), "d1", "migrations", "apply", "DB", "--local", "--persist-to", state, "-c", config], { cwd: REPO, env: wenv, encoding: "utf8" }),
    open: () => getPlatformProxy({ configPath: config, remoteBindings: false, persist: { path: path.join(state, "v3") } }),
  };
}
const all = migrationFiles();
const upToProd = all.filter((f) => f.slice(0, 4) <= lock.productionApplied);
const newer = all.filter((f) => f.slice(0, 4) > lock.productionApplied);
const appTables = async (DB) => (await DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY name").all()).results.map((r) => r.name);
const counts = async (DB, tables) => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, (await DB.prepare(`SELECT count(*) AS n FROM "${t}"`).first()).n])));

const { hashPassword } = await import(pathToFileURL(path.join(REPO, "worker/lib/passwords.js")).href);
const PW = "upgrade-test-password-1";
const ago = (days) => new Date(Date.now() - days * 86400e3).toISOString();

// Representative data at the production schema: every table, normal and odd
// rows (admin, suspended, deleted, waitlisted; sold/deleted/flagged listings;
// Georgian text; NULLs where allowed).
async function seed(DB) {
  const hash = await hashPassword(PW);
  const run = (sql, ...b) => DB.prepare(sql).bind(...b).run();
  const users = [
    [1, "alice", "alice@example.com", "VIP", 0, 0, null],
    [2, "bob", "bob@example.com", "VIP", 0, 0, null],
    [3, "owner", "owner@example.com", "ADMIN", 1, 0, null],
    [4, "banned1", "banned@example.com", "VIP", 0, 1, null],
    [5, "gone", "gone@example.com", "VIP", 0, 0, ago(3)],
    [6, "waiter", "waiter@example.com", "WAITLIST", 0, 0, null],
  ];
  for (const [id, u, e, access, admin, banned, deleted] of users) {
    await run("INSERT INTO users (id, username, email, password_hash, bio, email_verified, is_admin, is_banned, access_status, deleted_at, email_canonical, location) VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?7, ?8, ?9, ?3, ?10)",
      id, u, e, hash, id === 1 ? "კოსპლეერი თბილისიდან" : "", admin, banned, access, deleted, id === 2 ? null : "Tbilisi");
  }
  await run("INSERT INTO events (id, title, kind, starts_on, ends_on, place, description, created_by) VALUES (1, 'Tbilisi Comic Con', 'convention', '2027-03-01', '2027-03-02', 'Expo Georgia', 'ფესტივალი', 3)");
  const listings = [
    [1, 1, "Raiden Shogun cosplay", "active", 1, 0, 120, null, null],
    [2, 1, "Sold wig", "sold", 0, 0, 40, null, ago(2)],
    [3, 2, "Deleted cloak", "deleted", 0, 0, null, 15, null],
    [4, 2, "ჯენშინის კოსტიუმი", "active", 1, 1, 80, 20, null],
  ];
  for (const [id, seller, title, status, active, flagged, price, rent, soldAt] of listings) {
    await run("INSERT INTO listings (id, seller_id, title, description, price, rent_price, is_for_sale, is_for_rent, category, status, is_active, is_flagged, sold_at, included_items, event_id) VALUES (?1, ?2, ?3, 'desc', ?4, ?5, ?6, ?7, 'outfit', ?8, ?9, ?10, ?11, '[\"wig\"]', ?12)",
      id, seller, title, price, rent, price === null ? 0 : 1, rent === null ? 0 : 1, status, active, flagged, soldAt, id === 1 ? 1 : null);
    await run("INSERT INTO listing_images (listing_id, image_url, sort_order) VALUES (?1, ?2, 0)", id, `/api/media/uploads/${id}/a.webp`);
  }
  await run("INSERT INTO favorites (user_id, listing_id) VALUES (2, 1), (1, 4)");
  await run("INSERT INTO conversations (id, listing_id, buyer_id, seller_id) VALUES (1, 1, 2, 1)");
  await run("INSERT INTO messages (id, conversation_id, sender_id, recipient_id, body, is_read) VALUES (1, 1, 2, 1, 'გამარჯობა! still available?', 1), (2, 1, 1, 2, NULL, 0)");
  await run("INSERT INTO message_attachments (message_id, image_url, thumb_url) VALUES (2, '/api/media/chat/1/x.webp', '/api/media/chat/1/x_t.webp')");
  await run("INSERT INTO message_emails (user_id, conversation_id, sent_at) VALUES (1, 1, ?1)", ago(1));
  await run("INSERT INTO reviews (listing_id, reviewer_id, seller_id, buyer_id, review_type, rating, comment) VALUES (1, 2, 1, 2, 'seller', 5, 'great'), (1, 1, 1, 2, 'buyer', 4, NULL)");
  await run("INSERT INTO reports (reporter_id, reported_user_id, listing_id, conversation_id, reason, detail, status) VALUES (2, 1, 1, 1, 'spam', 'x', 'open'), (1, NULL, 4, NULL, 'fake', '', 'resolved')");
  await run("INSERT INTO notifications (user_id, type, message_en, message_ka, link) VALUES (1, 'message', 'New message', 'ახალი შეტყობინება', '/chat/1')");
  await run("INSERT INTO waitlist (email, status, link_sent, vip_invited) VALUES ('w1@example.com', 'pending', 0, 0), ('w2@example.com', 'invited', 1, 1)");
  await run("INSERT INTO invite_codes (code, is_active) VALUES ('BETA2026', 1), ('OLDCODE', 0)");
  await run("INSERT INTO app_settings (key, value) VALUES ('beta_listing_limit', '5')");
  await run("INSERT INTO account_deletion_log (user_id, email, username, listings_removed) VALUES (5, 'hash-only', 'gone', 0)");
  await run("INSERT INTO rate_limits (key, window_start, count) VALUES ('login:1.2.3.4', ?1, 2)", Date.now());
  await run("INSERT INTO admin_auth_log (event, user_id, email, reason) VALUES ('login_success', 3, 'owner@example.com', NULL)");
  await run("INSERT INTO admin_action_log (admin_id, action, target_type, target_id, detail) VALUES (3, 'hide', 'listing', 4, 'test')");
  await run("INSERT INTO account_signals (user_id, kind, value_hash, first_seen, last_seen) VALUES (1, 'device', ?1, ?2, ?2)", "a".repeat(64), ago(5));
  await run("INSERT INTO blocks (blocker_id, blocked_id) VALUES (1, 4)");
  await run("INSERT INTO follows (follower_id, followed_id) VALUES (2, 1)");
  await run("INSERT INTO payments (user_id, listing_id, product, amount, status, bank_order_id) VALUES (1, 1, 'boost', 5, 'paid', 'BOG-1')");
  await run("INSERT INTO auth_tokens (user_id, token_hash, type, expires_at) VALUES (1, ?1, 'password_reset', ?2)", "b".repeat(64), new Date(Date.now() + 3600e3).toISOString());
}

let before, tablesAtProd;
await test(`U1 upgrade from production (${lock.productionApplied}) with data in every table: ${newer.join(", ") || "no newer migrations"}`, async () => {
  const db = scratchDb("upgrade");
  db.copy(upToProd);
  let r = db.apply();
  assert.equal(r.status, 0, "applying up to production failed:\n" + (r.stdout + r.stderr).slice(-1500));

  let proxy = await db.open();
  try {
    await seed(proxy.env.DB);
    tablesAtProd = await appTables(proxy.env.DB);
    before = await counts(proxy.env.DB, tablesAtProd);
    const empty = Object.entries(before).filter(([, n]) => n === 0).map(([t]) => t);
    assert.deepEqual(empty, [], "seed() must put rows in every table that production has (extend it for new tables)");
  } finally { await proxy.dispose(); }

  db.copy(newer);
  r = db.apply();
  assert.equal(r.status, 0, "upgrade failed:\n" + (r.stdout + r.stderr).slice(-1500));

  proxy = await db.open();
  try {
    const DB = proxy.env.DB;
    const after = await counts(DB, tablesAtProd);
    assert.deepEqual(after, before, "rows were lost or added by the upgrade");
    assert.equal((await DB.prepare("PRAGMA quick_check").first()).quick_check, "ok");
    assert.deepEqual((await DB.prepare("PRAGMA foreign_key_check").all()).results, [], "foreign keys broken after upgrade");
    const applied = (await DB.prepare("SELECT name FROM d1_migrations ORDER BY id").all()).results.map((x) => x.name);
    assert.deepEqual(applied, all, "d1_migrations must list every migration once, in order");
    // Old rows read correctly with the new columns' defaults.
    const code = await DB.prepare("SELECT max_uses, uses, expires_at FROM invite_codes WHERE code = 'BETA2026'").first();
    assert.deepEqual({ ...code }, { max_uses: null, uses: 0, expires_at: null }, "existing invite codes must keep working unchanged");
    const alice = await DB.prepare("SELECT bio, ban_reason, banned_until FROM users WHERE id = 1").first();
    assert.deepEqual({ ...alice }, { bio: "კოსპლეერი თბილისიდან", ban_reason: null, banned_until: null });

    // The real app on the upgraded database.
    const { createApp } = await import(pathToFileURL(path.join(REPO, "worker/app.js")).href);
    const app = createApp();
    const env = { DB, MEDIA: proxy.env.MEDIA, JWT_SECRET: "test-only-jwt-secret-0123456789abcdef-upgrade", CLIENT_URL: "https://www.cosmeo.shop", PUBLIC_LAUNCH: "false" };
    const ctx = { waitUntil() {}, passThroughOnException() {} };
    let ip = 1;
    const call = async (method, p, body, token) => {
      const headers = { "CF-Connecting-IP": `10.9.0.${ip++}` };
      if (body) headers["Content-Type"] = "application/json";
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await app.fetch(new Request("http://localhost" + p, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, ctx);
      return { status: res.status, body: await res.json().catch(() => undefined) };
    };
    const login = await call("POST", "/api/auth/login", { email: "Alice@Example.com", password: PW });
    assert.equal(login.status, 200, "existing member can't sign in after the upgrade: " + JSON.stringify(login.body));
    const t = login.body.token;
    assert.equal((await call("GET", "/api/auth/me", null, t)).body.username, "alice");
    const browse = await call("GET", "/api/listings?search=" + encodeURIComponent("ჯენშინის"), null, t);
    assert.equal(browse.status, 200);
    const mine = await call("GET", "/api/listings/me", null, t);
    assert.deepEqual(mine.body.map((l) => l.title).sort(), ["Raiden Shogun cosplay", "Sold wig"].sort(), "seller's own listings");
    const inbox = await call("GET", "/api/messages/conversations", null, t);
    assert.equal(inbox.status, 200);
    assert.equal(inbox.body.length, 1, "existing conversation must still be listed");
    const chat = await call("GET", "/api/messages/conversations/1", null, t);
    assert.equal(chat.status, 200);
    assert.equal((await call("GET", "/api/auth/invite/BETA2026")).body.valid, true, "old invite code must still work");
    assert.equal((await call("GET", "/api/auth/invite/OLDCODE")).body.valid, false, "deactivated code must stay off");
    assert.equal((await call("POST", "/api/auth/login", { email: "banned@example.com", password: PW })).status, 403, "suspended member must stay suspended");
    assert.equal((await call("POST", "/api/auth/login", { email: "gone@example.com", password: PW })).status, 401, "deleted account must stay closed");
  } finally { await proxy.dispose(); }
});

const nocase = all.find((f) => /username_nocase/.test(f));
await test(`U2 ${nocase}: refused with "Mika" + "mika", nothing changed; applies once one is renamed`, async () => {
  assert.ok(nocase, "the username_nocase migration is missing");
  const db = scratchDb("nocase");
  db.copy(all.filter((f) => f < nocase));
  let r = db.apply();
  assert.equal(r.status, 0, (r.stdout + r.stderr).slice(-1500));
  let proxy = await db.open();
  try {
    await proxy.env.DB.prepare("INSERT INTO users (id, username, email) VALUES (1, 'Mika', 'm1@example.com'), (2, 'mika', 'm2@example.com')").run();
  } finally { await proxy.dispose(); }

  db.copy([nocase]);
  r = db.apply();
  assert.notEqual(r.status, 0, "the migration must refuse case-duplicate usernames");
  proxy = await db.open();
  try {
    const DB = proxy.env.DB;
    const applied = (await DB.prepare("SELECT name FROM d1_migrations").all()).results.map((x) => x.name);
    assert.ok(!applied.includes(nocase), "a failed migration must not be recorded as applied");
    assert.equal(await DB.prepare("SELECT 1 AS x FROM sqlite_master WHERE name = 'idx_users_username_nocase'").first(), null, "no half-created index");
    assert.equal((await DB.prepare("SELECT count(*) AS n FROM users").first()).n, 2, "no account touched");
    await DB.prepare("UPDATE users SET username = 'mika2' WHERE id = 2").run();
  } finally { await proxy.dispose(); }

  r = db.apply();
  assert.equal(r.status, 0, "after renaming, the migration must apply:\n" + (r.stdout + r.stderr).slice(-1500));
  proxy = await db.open();
  try {
    const DB = proxy.env.DB;
    assert.ok(await DB.prepare("SELECT 1 AS x FROM sqlite_master WHERE name = 'idx_users_username_nocase'").first());
    await assert.rejects(DB.prepare("INSERT INTO users (username, email) VALUES ('MIKA', 'm3@example.com')").run(), /UNIQUE/i);
  } finally { await proxy.dispose(); }
});

const passed = results.filter(Boolean).length;
console.log(`\n${passed} of ${results.length} migration checks passed.`);
process.exit(passed === results.length ? 0 : 1);
