#!/usr/bin/env node
// Local TEST SITE: a complete Cosmeo on this computer with its own fresh
// database and ready-made test data. Nothing is sent to Cloudflare and no
// secret or production data is used.
//
//   npm run test-site                 build, fresh database, seed, serve
//   npm run test-site -- --no-build   reuse the existing dist/ build
//   npm run test-site -- --keep       keep the database from the last run
//   npm run test-site -- --port 8790  choose the port (default 8790)
//
// Open http://localhost:8790 and sign in with one of the test accounts it
// prints. Stop with Ctrl+C. The browser tests (npm run test:e2e) start it
// the same way.
//
// How it works: `vite build`, then `wrangler dev --local` serves the built
// site and the API on ONE address (like production), with its database and
// photo storage in .wrangler/test-site-<port>/ (git-ignored). The data is created
// through the real API (sign-up, photo upload, listing, chat), plus a few
// local SQL lines for what only an admin or an email could do (an invite
// code, an admin account, verified emails, an event).
//
// Email links (verification, password reset) are not sent: the Worker prints
// them in this terminal (APP_ENV=development, EMAIL_LOG_BODIES=true).
// The automatic picture check is off (IMAGE_CHECK=off): it would need
// Cloudflare's AI service.
//
// The test accounts and data are in scripts/test-site-data.mjs (fixed TEST
// passwords for this local site only).
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { TEST_ACCOUNTS, TEST_INVITE, TEST_LISTINGS, TEST_CHAT, TEST_EVENT_TITLE } from "./test-site-data.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const PORT = Number(option("--port", process.env.TEST_SITE_PORT || "8790"));
// When set, a tiny "ready" answer on this port once the test data exists
// (the browser tests wait for it; the site itself is up a moment earlier).
const READY_PORT = Number(option("--ready-port", "0"));
// One database folder per port: a test site opened by hand and the browser
// tests' own test site can run at the same time without touching each other.
const STATE = path.join(REPO, ".wrangler", `test-site-${PORT}`);
const WRANGLER = path.join(REPO, "node_modules", "wrangler", "bin", "wrangler.js");
const BASE = `http://localhost:${PORT}`;
const env = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" };

function run(cmd, cmdArgs, label) {
  const r = spawnSync(cmd, cmdArgs, { cwd: REPO, env, encoding: "utf8", shell: false });
  if (r.status !== 0) {
    console.error(`✗ ${label} failed:\n${(r.stdout || "") + (r.stderr || "")}`.slice(-4000));
    process.exit(1);
  }
}
const sql = (command) => run(process.execPath, [WRANGLER, "d1", "execute", "DB", "--local", "--persist-to", STATE, "--command", command], "database update");

async function api(p, { method = "GET", token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + "/api" + p, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${p} → ${res.status} ${JSON.stringify(data)}`);
  return data;
}

async function photo(sharp, color, w, h) {
  return sharp({ create: { width: w, height: h, channels: 3, background: color } }).webp({ quality: 80 }).toBuffer();
}

async function seed() {
  const sharp = createRequire(path.join(REPO, "package.json"))("sharp");
  sql(`INSERT OR IGNORE INTO invite_codes (code, is_active) VALUES ('${TEST_INVITE}', 1)`);
  const tokens = {};
  for (const a of Object.values(TEST_ACCOUNTS)) {
    const r = await api("/auth/register", { method: "POST", body: { username: a.username, email: a.email, password: a.password, inviteCode: TEST_INVITE } });
    tokens[a.username] = r.token;
  }
  sql("UPDATE users SET email_verified = 1, location = 'Tbilisi'");
  sql("UPDATE users SET is_admin = 1, access_status = 'ADMIN' WHERE username = 'owner'");
  const inTenDays = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
  sql(`INSERT INTO events (title, kind, starts_on, place, description) VALUES ('${TEST_EVENT_TITLE}', 'convention', '${inTenDays}', 'Tbilisi, Expo Georgia', 'A test festival on the local test site.')`);

  const ids = [];
  for (const [seller, title, category, price, rent, color] of TEST_LISTINGS) {
    const form = new FormData();
    for (const c of [color, "#222244"]) {
      form.append("images", new Blob([await photo(sharp, c, 900, 1200)], { type: "image/webp" }), "photo.webp");
      form.append("thumbs", new Blob([await photo(sharp, c, 300, 400)], { type: "image/webp" }), "thumb.webp");
    }
    const up = await api("/upload/multiple", { method: "POST", token: tokens[seller], form });
    const created = await api("/listings", { method: "POST", token: tokens[seller], body: {
      title, description: "Test listing on the local test site, good condition.", category,
      is_for_sale: price != null, is_for_rent: rent != null, price, rent_price: rent,
      deposit_amount: rent ? 100 : null, rental_duration: rent ? "3_days" : null,
      size: "M", condition: "like_new", location: "Tbilisi", images: up.urls, delivery_method: "both",
    } });
    ids.push(created.id);
  }
  // bob asks alice about her costume; she answers.
  const conv = await api("/messages/conversations", { method: "POST", token: tokens.bob, body: { listing_id: ids[0], body: TEST_CHAT[0] } });
  await api(`/messages/conversations/${conv.conversation_id}`, { method: "POST", token: tokens.alice, body: { body: TEST_CHAT[1] } });
  // Seeding used up the sign-up limit (5 per hour from one address) creating
  // the test accounts. Reset this local database's counters so the site starts
  // like a fresh one and a sign-up through the form works (browser tests).
  sql("DELETE FROM rate_limits");
  return { listingIds: ids, conversationId: conv.conversation_id };
}

// ── start ────────────────────────────────────────────────────────────────────
if (!flag("--no-build") || !fs.existsSync(path.join(REPO, "dist", "index.html"))) {
  console.log("• Building the site (vite build)…");
  run(process.execPath, [path.join(REPO, "node_modules", "vite", "bin", "vite.js"), "build", "--logLevel", "warn"], "build");
}
if (!flag("--keep")) fs.rmSync(STATE, { recursive: true, force: true });
const fresh = !fs.existsSync(STATE);
fs.mkdirSync(STATE, { recursive: true });
console.log("• Preparing the test database…");
run(process.execPath, [WRANGLER, "d1", "migrations", "apply", "DB", "--local", "--persist-to", STATE], "database migrations");

console.log(`• Starting the test site on ${BASE} …`);
const child = spawn(process.execPath, [WRANGLER, "dev", "--local", "--port", String(PORT), "--ip", "127.0.0.1", "--persist-to", STATE,
  // "log" (wrangler's default): the Worker's email links are console.log
  // lines and must reach this terminal; "warn" and "info" hide them.
  "--log-level", "log", "--show-interactive-dev-session=false",
  "--var", "APP_ENV:development", "--var", `CLIENT_URL:${BASE}`, "--var", "IMAGE_CHECK:off", "--var", "EMAIL_LOG_BODIES:true",
  // A fixed test-only signing key, so a restart with --keep keeps people signed in.
  "--var", "JWT_SECRET:test-site-only-signing-key-not-a-real-secret-0123456789"],
  { cwd: REPO, env, stdio: ["ignore", "pipe", "inherit"] });
// The site's output still reaches this terminal, and is ALSO kept in
// <test database folder>/site.log (git-ignored, removed with the folder), so
// the browser tests can follow the email links the site prints instead of
// sending (tests/e2e/helpers.mjs emailLink).
const siteLog = fs.createWriteStream(path.join(STATE, "site.log"), { flags: "a" });
child.stdout.on("data", (chunk) => { process.stdout.write(chunk); siteLog.write(chunk); });
const stop = () => { try { child.kill(); } catch { /* already stopped */ } };
process.on("SIGINT", () => { stop(); process.exit(0); });
process.on("SIGTERM", () => { stop(); process.exit(0); });
process.on("exit", stop);
child.on("exit", (code) => { console.log(`test site stopped (${code ?? "signal"})`); process.exit(code ?? 0); });

let up = false;
for (let i = 0; i < 240 && !up; i++) {
  await new Promise((r) => setTimeout(r, 500));
  try { up = (await fetch(BASE + "/api/health")).ok; } catch { /* not up yet */ }
}
if (!up) { console.error("✗ The test site did not start within 2 minutes."); stop(); process.exit(1); }

if (fresh) {
  console.log("• Adding test data…");
  try { await seed(); } catch (err) { console.error("✗ Adding test data failed:", err.message); stop(); process.exit(1); }
}
if (READY_PORT) createServer((_, res) => { res.writeHead(200); res.end("ready"); }).listen(READY_PORT, "127.0.0.1");

console.log(`
✓ Cosmeo test site is running: ${BASE}
  Test accounts (local test site only):
${Object.values(TEST_ACCOUNTS).map((a) => `    ${a.email.padEnd(20)} ${a.password.padEnd(26)} ${a.about}`).join("\n")}
  Members-only pages need a sign-in: open ${BASE}/login.
  Email links appear in this terminal. Stop with Ctrl+C.
`);
