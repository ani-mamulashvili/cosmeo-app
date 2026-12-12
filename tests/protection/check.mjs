// Protection check (P1.1, docs/BUG_PREVENTION_ROADMAP.md): fails when a
// safeguard was weakened compared with a TRUSTED REFERENCE, unless the
// weakening is justified in tests/protection/changes.json.
//
//   node tests/protection/check.mjs                 reference = the pushed upstream branch
//   node tests/protection/check.mjs --base <ref>    a git commit / branch
//   node tests/protection/check.mjs --base-dir <d>  a folder (used by the fault-injection suite)
//   node tests/protection/check.mjs --current-dir <d>   check another folder (default: the repository)
//
// Why it can't be weakened together with the safeguard it protects:
//   1. The reference is a commit that is already pushed (upstream branch, the
//      pull request's base, or the previous push in CI). A local session can't
//      change it: only the owner can push (Claude guard).
//   2. The facts are extracted from the safeguards themselves (inventory.mjs),
//      not from a hand-written baseline that could be edited at the same time.
//   3. When the reference already contains this checker, that REFERENCE COPY of
//      the checker is run as well. Editing check.mjs / inventory.mjs to look
//      away therefore doesn't help until the change is reviewed and pushed.
//   4. A justification (changes.json) must be NEW since the reference, names
//      the exact weakening, gives a reason, and is printed in every run (and in
//      the GitHub job summary) for review. The log is append-only: removing or
//      editing an old entry is itself a weakening.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inventory, compare, LinkRefused } from "./inventory.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const CURRENT = path.resolve(arg("--current-dir") || path.join(HERE, "..", ".."));
const isNested = process.argv.includes("--nested"); // set when the reference copy runs
const git = (...a) => execFileSync("git", a, { cwd: CURRENT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function fail(msg, code = 1) { console.error(msg); process.exit(code); }

// ── the reference ────────────────────────────────────────────────────────────
let baseDir = arg("--base-dir") && path.resolve(arg("--base-dir"));
let baseLabel = baseDir;
let tmp;
if (!baseDir) {
  let ref = arg("--base");
  if (!ref) {
    try { ref = git("rev-parse", "--abbrev-ref", "@{u}"); }
    catch {
      try { ref = git("merge-base", "HEAD", "origin/main"); }
      catch { fail("No reference to compare with: no upstream branch and no origin/main. Pass --base <commit>.", 2); }
    }
  }
  let sha;
  try { sha = git("rev-parse", "--verify", `${ref}^{commit}`); } catch { fail(`Reference "${ref}" is not a commit here (in CI: fetch-depth 0?).`, 2); }
  // The reference must already be on GitHub (contained in a remote branch):
  // a local commit, e.g. `--base HEAD` after committing a weakening, or a
  // re-pointed upstream to an unpushed branch, would let a change judge itself.
  // Only the owner can push. (Locally this stops accidents, not a deliberate
  // fake remote-tracking ref; CI and the trusted pull-request check decide.)
  // In CI the commit being checked is itself pushed, so comparing it with
  // ITSELF must be refused explicitly: it would compare nothing.
  if (process.env.GITHUB_ACTIONS === "true") {
    let head = "";
    try { head = git("rev-parse", "HEAD"); } catch { /* no HEAD */ }
    if (sha === head) fail(`Reference ${ref} (${sha.slice(0, 7)}) is the commit being checked: comparing a commit with itself checks nothing. Refused.`, 2);
  }
  let onRemote = "";
  try { onRemote = git("branch", "-r", "--contains", sha); } catch { /* none */ }
  if (!onRemote) fail(`Reference ${ref} (${sha.slice(0, 7)}) is not on any remote branch, so it can't be trusted as a reference. Use a pushed commit.`, 2);
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cosmeo-protection-"));
  process.on("exit", () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ } });
  const tarball = execFileSync("git", ["archive", "--format=tar", sha], { cwd: CURRENT, maxBuffer: 512 * 1024 * 1024 });
  const t = spawnSync("tar", ["-x", "-f", "-", "-C", tmp], { input: tarball });
  if (t.status !== 0) fail("could not unpack the reference: " + String(t.stderr), 2);
  baseDir = tmp;
  baseLabel = `${ref} (${sha.slice(0, 7)})`;
}

let base, cur;
try {
  base = inventory(baseDir);
  cur = inventory(CURRENT);
} catch (e) {
  if (e instanceof LinkRefused) fail(`PROTECTION CHECK FAILED: ${e.message}`, 1);
  throw e;
}
const { weaker, stronger } = compare(base, cur);

// ── justifications: entries added since the reference ───────────────────────
const readLog = (d) => { try { return JSON.parse(fs.readFileSync(path.join(d, "tests/protection/changes.json"), "utf8")).entries; } catch { return []; } };
const baseEntries = new Set(readLog(baseDir).map((e) => JSON.stringify(e)));
const newEntries = readLog(CURRENT).filter((e) => !baseEntries.has(JSON.stringify(e)));
const problems = [];
for (const e of newEntries) {
  if (!e.key || !e.reason || e.reason.length < 30 || !e.date || !e.approval) problems.push(`changes.json entry for "${e.key}" needs key, date, approval and a reason of 30+ characters`);
}
const accepted = [], refused = [];
for (const w of weaker) {
  // Every new entry for this key is kept and printed: one file may change in
  // several reviewed steps, each with its own entry (protection.test.mjs P8).
  // It counts as justified only if every one of them is complete.
  const entries = newEntries.filter((e) => e.key === w.key);
  (entries.length && entries.every((e) => e.reason?.length >= 30 && e.approval) ? accepted : refused).push({ ...w, entries });
}
// Keys are exact (no wildcards). Only entries NEW since the reference count,
// so an approval that is already pushed can never cover a later weakening.
// An entry that matches nothing against THIS reference is shown (it may be
// meant for another reference, e.g. a pull request into main).
const unmatched = newEntries.filter((e) => !weaker.some((w) => w.key === e.key));

// ── report ───────────────────────────────────────────────────────────────────
const lines = [];
const out = (s = "") => { lines.push(s); console.log(s); };
out(`Protection check${isNested ? " (reference copy of the checker)" : ""}: current tree vs ${baseLabel}`);
out(`  ${Object.keys(cur).length} safeguard facts; ${stronger.length} strengthened, ${weaker.length} weakened (${accepted.length} justified).`);
if (accepted.length) {
  out("\nJUSTIFIED WEAKENINGS — review these:");
  for (const a of accepted) {
    out(`  - ${a.key}`);
    for (const e of a.entries) out(`      reason: ${e.reason}\n      approval: ${e.approval} (${e.date})`);
    for (const d of a.detail || []) out(`        ${d}`);
  }
}
if (unmatched.length) {
  out(`\nNote: ${unmatched.length} new justification(s) match nothing against this reference (they may be for another one, e.g. main):`);
  for (const e of unmatched) out(`  - ${e.key}`);
}
if (refused.length || problems.length) {
  out("\nPROTECTION WEAKENED WITHOUT A RECORDED REASON:");
  for (const r of refused) {
    out(`  - ${r.key}`);
    for (const d of r.detail || []) out(`        ${d}`);
  }
  for (const p of problems) out(`  - ${p}`);
  out("\nIf this is intended, add one entry per line above to tests/protection/changes.json:");
  out('  { "key": "<the exact line above>", "reason": "<why this is safe>", "approval": "<who approved, where>", "date": "YYYY-MM-DD" }');
  out("and get the change reviewed. Never remove or edit older entries (the log is append-only).");
}
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "### Protection check\n\n```\n" + lines.join("\n") + "\n```\n");
}

let status = refused.length || problems.length ? 1 : 0;

// ── the reference's own checker, if it has one ──────────────────────────────
if (!isNested && fs.existsSync(path.join(baseDir, "tests/protection/check.mjs"))) {
  console.log("\nRunning the reference commit's own copy of the checker…");
  const r = spawnSync(process.execPath, [path.join(baseDir, "tests/protection/check.mjs"), "--base-dir", baseDir, "--current-dir", CURRENT, "--nested"], { cwd: CURRENT, stdio: "inherit" });
  if (r.status !== 0) status = 1;
}

console.log(status ? "\nPROTECTION CHECK FAILED." : "\nProtection check passed.");
process.exit(status);
