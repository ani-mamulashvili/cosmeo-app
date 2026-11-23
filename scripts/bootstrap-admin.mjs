#!/usr/bin/env node
// One-time creation of the FIRST Cosmeo admin account (owner-run).
//
//   Run from the repository folder, in an interactive terminal:
//     node scripts/bootstrap-admin.mjs            → LOCAL development database
//     node scripts/bootstrap-admin.mjs --remote   → PRODUCTION D1 ("cosmeo")
//
// Safety rules (all enforced here AND in the SQL itself):
//   - Creates a NEW account only. It never promotes or changes an existing
//     account, so a squatter who registered your email first gains nothing.
//   - Refuses if ANY admin already exists (this is for the first admin only).
//   - Refuses if the email or username is already taken.
//   - The password is typed at a hidden prompt (twice). It is never printed,
//     logged, written to disk or passed on the command line. Only its PBKDF2
//     hash — the same format the Worker uses — goes to the database, through a
//     temporary SQL file that is deleted immediately afterwards.
//   - Admin password: at least 12 characters (16+ recommended).
//   - --remote requires typing CREATE ADMIN to confirm.
// The new account: is_admin = 1, access_status = 'ADMIN', email_verified = 1
// (you vouch for your own address; no email service is needed), no Google ID.
// A 'bootstrap' row is written to admin_auth_log.
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { hashPassword, verifyPassword, MAX_PASSWORD_LENGTH } from "../worker/lib/passwords.js";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER = path.join(REPO, "node_modules", "wrangler", "bin", "wrangler.js");
export const ADMIN_MIN_PASSWORD_LENGTH = 12;

const EMAIL_RE = /^[^\s@'"\\]+@[^\s@'"\\]+\.[^\s@'"\\]+$/;
const USERNAME_RE = /^[a-zA-Z0-9_.]{2,30}$/;

export function validateInput({ email, username, password }) {
  const e = String(email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(e) || e.length > 255) return { error: "That does not look like a valid email address." };
  if (!USERNAME_RE.test(String(username || ""))) return { error: "Username: 2–30 characters, letters, numbers, _ and . only." };
  if (typeof password !== "string" || password.length < ADMIN_MIN_PASSWORD_LENGTH) return { error: `Admin passwords must be at least ${ADMIN_MIN_PASSWORD_LENGTH} characters.` };
  if (password.length > MAX_PASSWORD_LENGTH) return { error: "Password is too long." };
  if (password.trim().toLowerCase() === e) return { error: "The password must not be the email address." };
  return { email: e, username: String(username) };
}

// Values are validated above (no quotes possible); quotes are escaped anyway.
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

// Every guard is in the SQL too, so the INSERT can never touch or promote an
// existing row, and never creates a second admin — even if the checks raced.
export function buildBootstrapSql({ email, username, passwordHash }) {
  return [
    `INSERT INTO users (username, email, password_hash, email_verified, is_admin, access_status)
SELECT ${q(username)}, ${q(email)}, ${q(passwordHash)}, 1, 1, 'ADMIN'
WHERE NOT EXISTS (SELECT 1 FROM users WHERE is_admin = 1 OR access_status = 'ADMIN')
  AND NOT EXISTS (SELECT 1 FROM users WHERE email = ${q(email)} OR username = ${q(username)});`,
    `INSERT INTO admin_auth_log (event, user_id, email, reason)
SELECT 'bootstrap', id, email, 'bootstrap_script' FROM users
WHERE email = ${q(email)} AND is_admin = 1 AND access_status = 'ADMIN'
  AND NOT EXISTS (SELECT 1 FROM admin_auth_log WHERE event = 'bootstrap');`,
  ].join("\n");
}

function wrangler(args, { persistTo } = {}) {
  const full = [WRANGLER, ...args, ...(persistTo ? ["--persist-to", persistTo] : [])];
  const r = spawnSync(process.execPath, full, {
    cwd: REPO,
    encoding: "utf8",
    env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" },
  });
  if (r.status !== 0) {
    // wrangler's own error text never contains the password (it never sees it).
    throw new Error(`wrangler ${args.slice(0, 3).join(" ")} failed:\n${(r.stderr || r.stdout || "").slice(-1500)}`);
  }
  return r.stdout;
}

function selectRows(sql, target, opts) {
  const out = wrangler(["d1", "execute", "DB", target, "--json", "--command", sql], opts);
  const start = out.indexOf("[");
  return JSON.parse(out.slice(start))[0].results;
}

// Creates the admin. `target` is "--local" or "--remote".
export async function bootstrapAdmin({ email, username, password }, { target = "--local", persistTo } = {}) {
  const v = validateInput({ email, username, password });
  if (v.error) throw new Error(v.error);
  const opts = { persistTo };

  const [state] = selectRows(
    `SELECT (SELECT count(*) FROM users WHERE is_admin = 1 OR access_status = 'ADMIN') AS admins,
            (SELECT count(*) FROM users WHERE email = ${q(v.email)}) AS email_taken,
            (SELECT count(*) FROM users WHERE username = ${q(v.username)}) AS username_taken`,
    target, opts);
  if (state.admins > 0) throw new Error("An admin already exists. This script only creates the FIRST admin; nothing was changed.");
  if (state.email_taken > 0) throw new Error("An account with that email already exists. This script never promotes existing accounts; nothing was changed.");
  if (state.username_taken > 0) throw new Error("That username is taken; choose another. Nothing was changed.");

  const passwordHash = await hashPassword(password);
  if (!(await verifyPassword(password, passwordHash))) throw new Error("Internal error: hash self-check failed; nothing was changed.");

  const dir = mkdtempSync(path.join(tmpdir(), "cosmeo-bootstrap-"));
  const file = path.join(dir, "bootstrap.sql");
  try {
    writeFileSync(file, buildBootstrapSql({ email: v.email, username: v.username, passwordHash }), { mode: 0o600 });
    wrangler(["d1", "execute", "DB", target, "--file", file, "--yes"], opts);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const [created] = selectRows(
    `SELECT id, is_admin, access_status, email_verified, (password_hash IS NOT NULL) AS has_password,
            (SELECT count(*) FROM users WHERE is_admin = 1 OR access_status = 'ADMIN') AS admins
     FROM users WHERE email = ${q(v.email)}`,
    target, opts);
  if (!created || created.is_admin !== 1 || created.access_status !== "ADMIN" || created.admins !== 1) {
    throw new Error("The admin account was NOT created (another admin may have appeared). Check the database.");
  }
  return { id: created.id, email: v.email, username: v.username };
}

// ── interactive CLI ───────────────────────────────────────────────────────────

function ask(question) {
  return new Promise((resolve) => {
    process.stdout.write(question);
    let buf = "";
    const onData = (chunk) => {
      buf += chunk.toString("utf8");
      const nl = buf.search(/\r?\n/);
      if (nl !== -1) {
        process.stdin.off("data", onData);
        process.stdin.pause();
        resolve(buf.slice(0, nl));
      }
    };
    process.stdin.resume();
    process.stdin.on("data", onData);
  });
}

// Hidden input: shows one * per character; Enter submits; Ctrl-C aborts.
function askHidden(question) {
  return new Promise((resolve) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    let value = "";
    const onData = (chunk) => {
      for (const ch of chunk.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          stdin.off("data", onData);
          stdin.setRawMode(false);
          stdin.pause();
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") { process.stdout.write("\nAborted. Nothing was changed.\n"); process.exit(130); }
        if (ch === "\u007f" || ch === "\b") {
          if (value.length) { value = value.slice(0, -1); process.stdout.write("\b \b"); }
          continue;
        }
        if (ch >= " ") { value += ch; process.stdout.write("*"); }
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const remote = process.argv.includes("--remote");
  const target = remote ? "--remote" : "--local";
  if (!process.stdin.isTTY) {
    console.error("Run this in an interactive terminal (the password prompt must be hidden).");
    process.exit(1);
  }
  console.log(`\nCosmeo — create the FIRST admin account in the ${remote ? "PRODUCTION (remote D1 \"cosmeo\")" : "LOCAL development"} database.`);
  console.log("This creates a NEW account only and never changes an existing one.\n");

  const email = await ask("Admin email: ");
  const username = await ask("Admin username: ");
  const password = await askHidden(`Admin password (min ${ADMIN_MIN_PASSWORD_LENGTH} characters, hidden): `);
  const again = await askHidden("Repeat the password: ");
  if (password !== again) { console.error("The passwords do not match. Nothing was changed."); process.exit(1); }
  const v = validateInput({ email, username, password });
  if (v.error) { console.error(v.error + " Nothing was changed."); process.exit(1); }

  if (remote) {
    const ok = await ask(`\nThis writes to PRODUCTION. Type CREATE ADMIN to create ${v.email}: `);
    if (ok.trim() !== "CREATE ADMIN") { console.log("Cancelled. Nothing was changed."); process.exit(1); }
  }

  try {
    const r = await bootstrapAdmin({ email: v.email, username: v.username, password }, { target });
    console.log(`\nDone: admin account #${r.id} (${r.email}) created in the ${remote ? "production" : "local"} database.`);
    console.log("Sign in at /secret-admin-gate with this email and password.");
  } catch (err) {
    console.error(`\n${err.message}`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main();
