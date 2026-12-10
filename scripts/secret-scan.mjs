// Secret scan (P1.6): fails when a tracked or new file contains something
// that looks like a real credential. Local only; never prints the value.
//
//   npm run secrets                              scan the repository (tracked + new files)
//   node scripts/secret-scan.mjs --dir <folder>  scan another git folder
//   node scripts/secret-scan.mjs --suggest       print allowlist entries for the
//                                                current generic findings (hashes only)
//
// Two kinds of rule:
//   - KEY FORMATS (GitHub, Resend, AWS, Stripe, Slack, Google, private keys,
//     JWTs): never allowed anywhere; there is no allowlist for them.
//   - GENERIC "secret = '…long value…'" assignments: allowed only when that
//     exact value in that exact file is listed in
//     tests/protection/secret-allowlist.json (file + SHA-256 of the value +
//     reason). The value itself is never stored or printed. A NEW secret-like
//     value, even in a test file, therefore needs its own entry, and adding
//     one is reported by the protection check.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const i = process.argv.indexOf("--dir");
const DIR = path.resolve(i > 0 ? process.argv[i + 1] : path.join(HERE, ".."));
const suggest = process.argv.includes("--suggest");

const KEY_FORMATS = [
  ["private key", /-----BEGIN (?:RSA |EC |OPENSSH |PGP |DSA )?PRIVATE KEY-----/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ["GitHub fine-grained token", /\bgithub_pat_[A-Za-z0-9_]{40,}\b/],
  ["Resend API key", /\bre_[A-Za-z0-9]{8,}_?[A-Za-z0-9]{8,}\b/],
  ["AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["Stripe live key", /\b[rs]k_live_[A-Za-z0-9]{16,}\b/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["JSON Web Token", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
];
// The keyword may be anywhere in the name (API_TOKEN, JWT_SECRET,
// dbPassword, RESEND_API_KEY): fault injection showed a name that merely
// ENDED in the keyword slipped through.
const GENERIC = /\b\w*(?:secret|token|password|passwd|api[_-]?key|private[_-]?key|client[_-]?secret)\w*["']?\s*[:=]\s*["'`]([^"'`\s]{16,})["'`]/gi;
// Values that are obviously not secrets (web addresses, placeholders, env lookups).
const PLACEHOLDER = /^(?:https?:\/\/|\$\{|process\.env|<|x{6,}|\*{6,}|your[_-]|change[_-]?me|example|placeholder|REDACTED)/i;
const hashOf = (v) => crypto.createHash("sha256").update(v).digest("hex");

const allowAll = JSON.parse(fs.readFileSync(path.join(DIR, "tests/protection/secret-allowlist.json"), "utf8")).allowed;
// Narrow scope (Phase 2 review, 2026-12-10): an entry may only cover a
// TEST-ONLY file (the Worker test suites, the browser tests, the local test
// site's data), never application code or configuration, and must give a real
// reason. Any other entry is refused, so the allowlist can't hide a credential
// in worker/, src/, scripts/ or a config file, even with its exact hash.
const TEST_ONLY_FILE = /^(?:tests\/(?:worker|e2e)\/[\w.-]+\.(?:test|spec)\.mjs|scripts\/test-site-data\.mjs)$/;
const entryProblem = (a) =>
  !TEST_ONLY_FILE.test(String(a.file)) ? "is not for a test-only file"
  : !/^[0-9a-f]{64}$/.test(String(a.sha256)) ? "has no valid SHA-256"
  : String(a.why || "").trim().length < 30 || /\bTODO\b/i.test(a.why) ? "has no real reason (at least 30 characters, no TODO)"
  : null;
const refusedEntries = allowAll.filter(entryProblem);
const allow = allowAll.filter((a) => !entryProblem(a));
const allowed = (f, h) => allow.some((a) => a.file === f && a.sha256 === h);
const SKIP = /\.(png|jpe?g|webp|gif|ico|woff2?|ttf|otf|pdf|zip|gz|mp4|heic)$|^package-lock\.json$/;

const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: DIR, encoding: "utf8" }).split("\n")
  .filter((f) => f && !SKIP.test(f) && !f.startsWith(".claude/") && fs.existsSync(path.join(DIR, f)));
const findings = [];
const suggestions = new Map();
const used = new Set();
for (const f of files) {
  const full = path.join(DIR, f);
  if (fs.statSync(full).size > 2_000_000) continue;
  const lines = fs.readFileSync(full, "utf8").split("\n");
  lines.forEach((line, n) => {
    for (const [name, re] of KEY_FORMATS) if (re.test(line)) findings.push(`${f}:${n + 1}  ${name}`);
    for (const g of line.matchAll(GENERIC)) {
      if (PLACEHOLDER.test(g[1])) continue;
      const h = hashOf(g[1]);
      if (allowed(f, h)) { used.add(`${f} ${h}`); continue; }
      findings.push(`${f}:${n + 1}  secret-like assignment (sha256 ${h.slice(0, 12)}…)`);
      suggestions.set(`${f} ${h}`, { file: f, sha256: h, why: "TODO: say why this is a fixed test value, not a real credential" });
    }
  });
}
// Entries that match nothing any more must be removed (no stale permissions).
for (const a of allow) if (!used.has(`${a.file} ${a.sha256}`)) findings.push(`${a.file}  allowlist entry ${a.sha256.slice(0, 12)}… matches nothing: remove it`);
for (const a of refusedEntries) findings.push(`${a.file}  allowlist entry ${String(a.sha256).slice(0, 12)}… refused: it ${entryProblem(a)}`);

if (suggest) { console.log(JSON.stringify([...suggestions.values()], null, 2)); process.exit(0); }
console.log(`Secret scan: ${files.length} files, ${allow.length} allowlisted test values (test-only files).`);
if (findings.length) {
  console.log(`\nPOSSIBLE SECRETS (${findings.length}); values are not shown:`);
  for (const x of findings) console.log("  - " + x);
  console.log("\nRemove real credentials (and rotate them: they are in git history once committed).");
  console.log("A fixed TEST value can be listed in tests/protection/secret-allowlist.json (file + sha256 + why; see --suggest).");
  process.exit(1);
}
console.log("No secrets found.");
