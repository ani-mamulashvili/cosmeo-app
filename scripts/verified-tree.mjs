// Verified-tree stamp (P1.7): ties a commit to a passing `npm run verify`.
//
//   node scripts/verified-tree.mjs --write        (called by verify.mjs after a full pass)
//   node scripts/verified-tree.mjs --status       is the working tree still the verified one?
//   node scripts/verified-tree.mjs --pre-commit   (scripts/hooks/pre-commit) refuse unverified commits
//
// The fingerprint covers every tracked file (as it is on disk) plus new,
// not-ignored files in the code folders. It is stored in .verify-stamp.json
// (git-ignored). The pre-commit hook allows a commit only when:
//   1. a FULL verify (not --quick) passed and nothing changed since;
//   2. nothing tracked is left unstaged (what is committed = what was verified);
//   3. no new file in a code folder is left out of the commit (verify ran with it).
// The hook is opt-in: `npm run hooks:install` (sets git's core.hooksPath for
// this clone, owner's decision). `git commit --no-verify` skips it visibly.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = process.env.VERIFIED_TREE_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const STAMP = path.join(REPO, ".verify-stamp.json");
const CODE = ["src/", "worker/", "shared/", "tests/", "scripts/", "migrations/", ".github/", "public/"];
const git = (...a) => execFileSync("git", a, { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const lines = (s) => s.split("\n").filter(Boolean);
const inCode = (f) => CODE.some((p) => f.startsWith(p)) || /^package(-lock)?\.json$/.test(f);

export function fingerprint() {
  const tracked = lines(git("ls-files", "--cached"));
  const fresh = lines(git("ls-files", "--others", "--exclude-standard")).filter(inCode);
  const all = [...new Set([...tracked, ...fresh])].filter((f) => fs.existsSync(path.join(REPO, f)) && fs.statSync(path.join(REPO, f)).isFile()).sort();
  // Hash the bytes ourselves (line endings normalised), not with git
  // hash-object: its result depends on git's line-ending settings, which
  // differ between a direct call and a hook run (found in the hook test).
  const h = crypto.createHash("sha256");
  for (const f of all) {
    const bytes = fs.readFileSync(path.join(REPO, f));
    const text = bytes.includes(0) ? bytes : Buffer.from(bytes.toString("latin1").replace(/\r\n/g, "\n"), "latin1");
    h.update(`${f}\0${crypto.createHash("sha256").update(text).digest("hex")}\n`);
  }
  return { fingerprint: h.digest("hex"), files: all.length };
}

// Command line only when run directly (verify.mjs imports fingerprint()).
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const mode = isMain ? process.argv[2] : null;
if (!isMain) {
  // imported: nothing to do
} else if (mode === "--write") {
  const fp = fingerprint();
  fs.writeFileSync(STAMP, JSON.stringify({ ...fp, head: git("rev-parse", "HEAD").trim(), when: new Date().toISOString(), full: !process.argv.includes("--quick") }, null, 2));
  console.log(`Verified-tree stamp written (${fp.files} files).`);
} else if (mode === "--status" || mode === "--pre-commit") {
  const problems = [];
  let stamp = null;
  try { stamp = JSON.parse(fs.readFileSync(STAMP, "utf8")); } catch { problems.push("no passing `npm run verify` recorded (.verify-stamp.json missing)"); }
  if (stamp) {
    if (!stamp.full) problems.push("the last verify was --quick (browser tests not run)");
    if (stamp.fingerprint !== fingerprint().fingerprint) problems.push(`files changed since the last passing verify (${stamp.when})`);
  }
  if (mode === "--pre-commit") {
    const unstaged = lines(git("diff", "--name-only"));
    if (unstaged.length) problems.push(`tracked changes not staged (the commit would differ from what was verified): ${unstaged.slice(0, 5).join(", ")}${unstaged.length > 5 ? ", …" : ""}`);
    const left = lines(git("ls-files", "--others", "--exclude-standard")).filter(inCode);
    if (left.length) problems.push(`new files that verify used but the commit leaves out: ${left.slice(0, 5).join(", ")}${left.length > 5 ? ", …" : ""}`);
  }
  if (problems.length) {
    console.error(`${mode === "--pre-commit" ? "COMMIT REFUSED" : "NOT VERIFIED"}:`);
    for (const p of problems) console.error("  - " + p);
    if (mode === "--pre-commit") console.error("Run `npm run verify` on exactly what you commit (stage everything it checked), or use `git commit --no-verify` and say why in the message.");
    process.exit(1);
  }
  console.log("The working tree is exactly what the last full `npm run verify` checked.");
} else {
  console.error("usage: node scripts/verified-tree.mjs --write | --status | --pre-commit");
  process.exit(2);
}
