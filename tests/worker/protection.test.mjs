// Regression tests for the protection checker itself (tests/protection/).
// Each test pins a weakness found in the Phase 1 review (2026-12-08), so it
// can't come back unnoticed:
//   P1  symbolic links / junctions in the checked tree are refused, never
//       followed, and nothing from the link target is printed (review item A)
//   P2  in CI, a reference equal to the commit being checked is refused; a
//       reference that is not on any remote branch is refused (item B)
//   P3  changing how a CI step runs (e.g. which commit the protection step
//       compares with) is reported, not only removing a command (item B)
//   P4  lines ADDED to an existing test that could stop its checks from
//       running (if (false), return, try/catch, …) are reported (item C)
//   P6  the impact map is read the same with LF and CRLF line endings
//       (Windows checkouts), so a weakened impact rule is reported (10 Dec 2026)
//   P7  the secret scan still reports secret-like values in documentation,
//       also written as a label and a value in backticks (10 Dec 2026)
//   P8  every changes.json justification for a key is printed, not only the
//       first (11 Dec 2026)
//   P9  an unreadable V8 coverage file fails the coverage gate by name
//       (11 Dec 2026)
//   P10 a second test:worker run in the same folder is refused before it
//       deletes anything (11 Dec 2026)
//   P11 the impact map's "all browser specs" and "all Worker suites" lists
//       name every spec and suite on disk (11 Dec 2026)
//   P12 weakening the API contract's checking code is reported (11 Dec 2026)
//   P13 the fault-injection job runs on pull requests into integration/combine
//       and CI result fails if it didn't pass there (11 Dec 2026)
//   P14 the fault runner's copy keeps its linked node_modules out of git, so
//       the secret scan can run in it on Linux (11 Dec 2026)
// Local only: temporary folders and a throw-away git repository.
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";

const REPO = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
const { inventory, compare, LinkRefused, RISKY_ADDED_LINE } = await import(pathToFileURL(path.join(REPO, "tests/protection/inventory.mjs")).href);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "cosmeo-protection-test-"));
process.on("exit", () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* best effort */ } });

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(true); console.log("PASS " + name); }
  catch (e) { results.push(false); console.log("FAIL " + name + "\n     " + String(e.message || e).split("\n").slice(0, 8).join("\n     ")); }
}
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const linkDir = (link, target) => fs.symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");

await test("P1 a linked folder in the checked tree is refused, not followed, and its target's content is never printed", () => {
  const outside = path.join(TMP, "p1-outside");
  write(path.join(outside, "REGRESSION_CHECKLIST.md"), "| B2 | x | `payments.test.mjs` Y5 |\n\textraheader = AUTHORIZATION: basic LEAKMARKER\n");
  const tree = path.join(TMP, "p1-tree");
  fs.mkdirSync(tree, { recursive: true });
  linkDir(path.join(tree, "docs"), outside);
  assert.throws(() => inventory(tree), (e) => e instanceof LinkRefused && /docs\/REGRESSION_CHECKLIST\.md/.test(e.message) && !/LEAKMARKER/.test(e.message));
  // A linked folder in a walked area (tests/) is refused as well.
  const tree2 = path.join(TMP, "p1-tree2");
  fs.mkdirSync(path.join(tree2, "tests"), { recursive: true });
  linkDir(path.join(tree2, "tests", "worker"), outside);
  assert.throws(() => inventory(tree2), LinkRefused);
});

// A throw-away git repo whose only commit is marked as pushed (a fake
// remote-tracking ref), so the "is it on a remote branch" rule is satisfied
// and the self-reference rule is what's tested.
const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "core.autocrlf=false", ...a], { cwd, encoding: "utf8" });
const repo = path.join(TMP, "p2-repo");
write(path.join(repo, "package.json"), "{}\n");
write(path.join(repo, "README.md"), "x\n");
git(repo, "init", "-q");
git(repo, "add", "-A");
git(repo, "commit", "-q", "-m", "c1");
const check = (args, env = {}) => spawnSync(process.execPath, [path.join(REPO, "tests/protection/check.mjs"), "--current-dir", repo, ...args], { cwd: REPO, encoding: "utf8", env: { ...process.env, GITHUB_ACTIONS: "", ...env } });

await test("P2 in CI a reference equal to the commit being checked is refused; outside CI an unpushed reference is refused", () => {
  let r = check(["--base", "HEAD"]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /not on any remote branch/);
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD"); // now "pushed"
  r = check(["--base", "HEAD"], { GITHUB_ACTIONS: "true" });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /is the commit being checked/);
});

const ciWith = (baseLine) => `name: CI
on:
  push:
  pull_request:
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - name: Protection check (no safeguard weakened without a recorded reason)
        env:
          BEFORE: \${{ github.event.before }}
        run: |
          case "$EVENT" in
            ${baseLine}
          esac
          node tests/protection/check.mjs --base "$BASE"
`;
await test("P3 changing how a CI step runs (the protection step's reference) is reported as a weakening", () => {
  const a = path.join(TMP, "p3-a"), b = path.join(TMP, "p3-b");
  write(path.join(a, ".github/workflows/ci.yml"), ciWith('push) BASE="$BEFORE" ;;'));
  write(path.join(b, ".github/workflows/ci.yml"), ciWith('push) BASE="HEAD" ;;'));
  const keys = compare(inventory(a), inventory(b)).weaker.map((w) => w.key);
  assert.ok(keys.includes("ci.step:ci.yml/check/Protection check (no safeguard weakened without a recorded reason) :: changed"), keys.join("\n"));
});

const testFile = (inner) => `test("T1 real", async () => {\n  const r = await call();\n${inner}\n});\n`;
await test("P4 an added line that could switch an existing assertion off is reported; added assertions are not", () => {
  const base = path.join(TMP, "p4-base");
  write(path.join(base, "tests/worker/x.test.mjs"), testFile("  assert.equal(r.status, 403);"));
  for (const [label, inner] of [
    ["if (false)", "  if (false)\n  assert.equal(r.status, 403);"],
    ["early return", "  return;\n  assert.equal(r.status, 403);"],
    ["try/catch", "  try {\n  assert.equal(r.status, 403);\n  } catch {}"],
    ["never-called wrapper", "  const later = async () => {\n  assert.equal(r.status, 403);\n  };"],
    ["assert redefined", "  const assert = { equal() {} };\n  assert.equal(r.status, 403);"],
    // Found after the review fixes: an UNCHANGED assertion line can also be
    // disabled by a line before it that ends in an operator or opens text.
    ["short-circuit &&", "  false &&\n  assert.equal(r.status, 403);"],
    ["short-circuit ||", "  true ||\n  assert.equal(r.status, 403);"],
    ["arrow with expression body", "  const later = () =>\n  assert.equal(r.status, 403);"],
    ["template string", "  const s = `\n  assert.equal(r.status, 403);\n  `;"],
    ["string continuation", "  const s = \"\\\n  assert.equal(r.status, 403);\n  \";"],
  ]) {
    const cur = path.join(TMP, `p4-${label.replace(/\W+/g, "-")}`);
    write(path.join(cur, "tests/worker/x.test.mjs"), testFile(inner));
    const keys = compare(inventory(base), inventory(cur)).weaker.map((w) => w.key);
    assert.ok(keys.includes("pinned:x.test.mjs::T1 real :: control flow added"), `${label}: ${keys.join("; ") || "nothing reported"}`);
  }
  const more = path.join(TMP, "p4-more");
  write(path.join(more, "tests/worker/x.test.mjs"), testFile("  assert.equal(r.status, 403);\n  assert.match(r.text, /denied/);"));
  assert.deepEqual(compare(inventory(base), inventory(more)).weaker, [], "an added assertion is not a weakening");
  for (const ok of ["assert.equal(r.status, 403);", "await expect(page.getByText(x)).toBeVisible();", "import fs from \"node:fs\";", "tokens.erin = (await back.json()).token;"]) assert.ok(!RISKY_ADDED_LINE.test(ok), ok);
});

// P5: the REAL protection step script from .github/workflows/ci.yml, run in a
// throw-away repo standing in for main on a weekly (scheduled) run. Found in
// the final review: "where this branch left main" is HEAD itself there, which
// the self-reference rule refuses, so every weekly run would have failed.
const { createRequire } = await import("node:module");
const yaml = createRequire(path.join(REPO, "package.json"))("js-yaml");
const stepScript = yaml.load(fs.readFileSync(path.join(REPO, ".github/workflows/ci.yml"), "utf8")).jobs.check.steps.find((s) => /^Protection check/.test(s.name)).run;
function findBash() {
  if (process.platform !== "win32") return "bash";
  const gitRoot = path.resolve(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "..", "..", "..");
  return [path.join(gitRoot, "usr", "bin", "bash.exe"), path.join(gitRoot, "bin", "bash.exe")].find((p) => fs.existsSync(p)) || "bash";
}
await test("P5 the CI protection step on a weekly run on main passes, and still catches a weakening in the latest commit", () => {
  const main = path.join(TMP, "p5-main");
  fs.cpSync(path.join(REPO, "tests/protection"), path.join(main, "tests/protection"), { recursive: true });
  write(path.join(main, "package.json"), "{}\n");
  write(path.join(main, "tests/worker/coverage/thresholds.json"), JSON.stringify({ minLinePct: 95 }) + "\n");
  write(path.join(main, "step.sh"), stepScript);
  git(main, "init", "-q");
  git(main, "add", "-A");
  git(main, "commit", "-q", "-m", "c1");
  write(path.join(main, "README.md"), "x\n");
  git(main, "add", "-A");
  git(main, "commit", "-q", "-m", "c2");
  const run = () => {
    git(main, "update-ref", "refs/remotes/origin/main", "HEAD"); // this IS main, pushed
    return spawnSync(findBash(), ["-e", "step.sh"], { cwd: main, encoding: "utf8", env: { ...process.env, GITHUB_ACTIONS: "true", EVENT: "schedule", BEFORE: "", PR_BASE: "" } });
  };
  let r = run();
  assert.equal(r.status, 0, "weekly run on main must pass: " + (r.stdout + r.stderr).slice(-600));
  assert.match(r.stdout, /the commit before HEAD/);
  write(path.join(main, "tests/worker/coverage/thresholds.json"), JSON.stringify({ minLinePct: 50 }) + "\n");
  git(main, "add", "-A");
  git(main, "commit", "-q", "-m", "c3 lowers the floor");
  r = run();
  assert.equal(r.status, 1, "a weakening in the latest commit must still fail the weekly run: " + (r.stdout + r.stderr).slice(-600));
  assert.match(r.stdout, /coverage\.minLinePct :: lowered from 95 to 50/);
});

// The impact-map rules were read with a pattern that needed LF line endings, so
// on a Windows checkout (CRLF) none of them were read and removing a browser
// test from a rule went unreported (found 10 Dec 2026, fault impact-rule-weakened).
await test("P6 the impact map is read the same with LF and CRLF line endings, and a browser test removed from a rule is reported with either", () => {
  const map = fs.readFileSync(path.join(REPO, "scripts/impact-map.mjs"), "utf8").replace(/\r\n/g, "\n");
  const areas = [...map.matchAll(/\{\s*area:\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(areas.length >= 20, `only ${areas.length} rules found in scripts/impact-map.mjs: did its format change?`);
  // The first rule with an explicit browser-test list loses its first test.
  const m = map.match(/\{\s*area:\s*"([^"]+)"[^\n]*?e2e:\s*\[\s*"([^"]+)",\s*/);
  assert.ok(m, "a rule with an explicit browser-test list");
  const [whole, area, spec] = m;
  const weaker = map.replace(whole, whole.replace(/"[^"]+",\s*$/, ""));
  const crlf = (s) => s.replace(/\n/g, "\r\n");
  const inv = {};
  for (const [name, text] of Object.entries({ lf: map, crlf: crlf(map), lfWeaker: weaker, crlfWeaker: crlf(weaker) })) {
    write(path.join(TMP, `p6-${name}`, "scripts/impact-map.mjs"), text);
    inv[name] = inventory(path.join(TMP, `p6-${name}`));
  }
  for (const name of ["lf", "crlf"]) {
    const read = areas.filter((a) => Array.isArray(inv[name][`impact.e2e:${a}`]));
    assert.equal(read.length, areas.length, `${name.toUpperCase()}: ${read.length} of ${areas.length} impact rules read`);
  }
  const same = compare(inv.lf, inv.crlf);
  assert.deepEqual([same.weaker.map((w) => w.key), same.stronger], [[], []], "only the line endings differ: nothing to report");
  const want = `impact.e2e:${area} :: removed "${spec}"`;
  for (const [base, cur] of [["lf", "lfWeaker"], ["crlf", "crlfWeaker"], ["lf", "crlfWeaker"], ["crlf", "lfWeaker"]]) {
    const keys = compare(inv[base], inv[cur]).weaker.map((w) => w.key);
    assert.ok(keys.includes(want), `${base} → ${cur}: expected "${want}", got: ${keys.join(", ") || "nothing"}`);
  }
});

// The secret scan flagged a handover line (a fault name in backticks after
// "Secrets:"). It can't tell that from a real secret written the same way, so
// the fix was the wording, not the scanner. This pins that real secret-like
// values in documentation, in that exact shape too, are still reported.
// The values are built in pieces so this file itself holds no secret-like text.
await test("P7 the secret scan still reports secret-like values in documentation, including a label and a value in backticks", () => {
  const dir = path.join(TMP, "p7");
  const tick = "`";
  const passphrase = ["correct", "horse", "battery", "staple", "42"].join("-");
  const tokenLike = "Zq8vN3kL" + "p1Rt6Wx9" + "Bm4Hd7Jc";
  const faultName = "secret-allowlisted-in-app-code";
  const lines = [
    "- Secret scanning: " + tick + faultName + tick + ".",          // 1: the handover's wording now: not an assignment
    "- Secrets: " + tick + faultName + tick + ".",                  // 2: the old wording: still reported (looks like one)
    "- Secrets: " + tick + passphrase + tick + ".",                 // 3: a passphrase in that shape
    "API token: " + tick + tokenLike + tick,                        // 4: a token in prose
    "db_" + "password = '" + tokenLike + "'",                       // 5: a plain assignment
  ];
  write(path.join(dir, "tests/protection/secret-allowlist.json"), '{ "allowed": [] }\n');
  write(path.join(dir, "docs/notes.md"), lines.join("\n") + "\n");
  write(path.join(dir, "docs/notes-crlf.md"), lines.join("\r\n") + "\r\n");
  git(dir, "init", "-q");
  const r = spawnSync(process.execPath, [path.join(REPO, "scripts/secret-scan.mjs"), "--dir", dir], { encoding: "utf8" });
  assert.equal(r.status, 1, "secret-like values must fail the scan: " + r.stdout.slice(-400));
  for (const file of ["docs/notes.md", "docs/notes-crlf.md"]) {
    const flagged = [...r.stdout.matchAll(new RegExp(`${file.replace(/[.]/g, "\\.")}:(\\d+)  secret-like assignment`, "g"))].map((x) => Number(x[1]));
    assert.deepEqual(flagged, [2, 3, 4, 5], `${file}: reported lines`);
  }
  for (const v of [passphrase, tokenLike]) assert.ok(!r.stdout.includes(v) && !r.stderr.includes(v), "a value is never printed");
});

// When several changes.json entries justify the same key (one file changed in
// several reviewed steps), the checker printed only the first entry's reason,
// so the later ones were never shown for review (found 11 Dec 2026).
await test("P8 every justification for a weakened key is printed for review, not only the first", () => {
  const base = path.join(TMP, "p8-base"), cur = path.join(TMP, "p8-cur");
  const key = "coverage.minLinePct :: lowered from 95 to 50";
  write(path.join(base, "tests/worker/coverage/thresholds.json"), JSON.stringify({ minLinePct: 95 }) + "\n");
  write(path.join(base, "tests/protection/changes.json"), JSON.stringify({ entries: [] }) + "\n");
  write(path.join(cur, "tests/worker/coverage/thresholds.json"), JSON.stringify({ minLinePct: 50 }) + "\n");
  const entries = [
    { key, reason: "first reviewed step: the floor moved while the suites were reorganised", approval: "test approval one", date: "2026-12-11" },
    { key, reason: "second reviewed step: a later change to the same floor, reviewed separately", approval: "test approval two", date: "2026-12-11" },
  ];
  write(path.join(cur, "tests/protection/changes.json"), JSON.stringify({ entries }, null, 2) + "\n");
  const r = spawnSync(process.execPath, [path.join(REPO, "tests/protection/check.mjs"), "--base-dir", base, "--current-dir", cur], { encoding: "utf8" });
  assert.equal(r.status, 0, "both entries are valid, so the weakening is justified: " + (r.stdout + r.stderr).slice(-600));
  assert.match(r.stdout, /1 weakened \(1 justified\)/);
  for (const e of entries) {
    assert.ok(r.stdout.includes(`reason: ${e.reason}`), `reason shown: ${e.reason}\n${r.stdout.slice(-900)}`);
    assert.ok(r.stdout.includes(`approval: ${e.approval}`), `approval shown: ${e.approval}`);
  }
});

// The coverage report skipped a V8 coverage file it could not read without a
// word, so lost coverage data looked like untested code (found 10 Dec 2026,
// two test runs in one folder). An unreadable file must fail the gate by name.
await test("P9 the coverage gate fails, naming the file, when a V8 coverage file can't be read", () => {
  const dir = path.join(TMP, "p9");
  write(path.join(dir, "v8", "coverage-ok.json"), JSON.stringify({ result: [] }));
  write(path.join(dir, "v8", "coverage-broken.json"), '{"result": [ { "url": "file:///x.js", "functions"');
  fs.mkdirSync(path.join(dir, "routes"), { recursive: true });
  const r = spawnSync(process.execPath, [path.join(REPO, "tests/worker/coverage/report.mjs"), dir, "--check"], { encoding: "utf8", cwd: REPO });
  assert.equal(r.status, 1, "the gate must fail");
  assert.match(r.stdout, /1 V8 coverage file\(s\) could not be read[^\n]*coverage-broken\.json/, r.stdout.slice(-900));
  assert.ok(!/could not be read[^\n]*coverage-ok\.json/.test(r.stdout), "the readable file is not reported");
});

// Two `npm run test:worker` runs in one folder deleted each other's coverage
// data (each deletes coverage/worker/ when it starts and the raw V8 files when
// it ends), so both coverage gates failed (found 10 Dec 2026). A second run in
// the same folder must now stop before deleting anything.
await test("P10 a second test:worker run in the same folder is refused before it deletes anything; a stale lock is taken over", async () => {
  const { acquireRunLock } = await import(pathToFileURL(path.join(REPO, "tests/worker/coverage/run-lock.mjs")).href);
  const lockFile = path.join(TMP, "p10", "worker.lock");
  const first = acquireRunLock(lockFile);
  assert.ok(fs.existsSync(lockFile), "the lock file is written");
  assert.throws(() => acquireRunLock(lockFile), new RegExp(`already running[\\s\\S]*${process.pid}`), "a live holder refuses a second run");
  first.release();
  assert.ok(!fs.existsSync(lockFile), "release removes the lock");
  const again = acquireRunLock(lockFile);
  again.release();
  // A lock left by a process that has ended (e.g. killed) is stale and taken over.
  const ended = spawnSync(process.execPath, ["-e", ""]);
  write(lockFile, JSON.stringify({ pid: ended.pid, started: "2026-12-11T00:00:00.000Z" }));
  const takeover = acquireRunLock(lockFile);
  assert.equal(JSON.parse(fs.readFileSync(lockFile, "utf8")).pid, process.pid, "the stale lock now names this process");
  takeover.release();
  // The real case: ANOTHER process that is still running holds the lock.
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "ignore" });
  try {
    write(lockFile, JSON.stringify({ pid: other.pid, started: new Date().toISOString() }));
    assert.throws(() => acquireRunLock(lockFile), new RegExp(`Another test:worker run is already running[\\s\\S]*${other.pid}`), "a live other run refuses this one");
    assert.equal(JSON.parse(fs.readFileSync(lockFile, "utf8")).pid, other.pid, "the other run's lock is left alone");
  } finally { other.kill(); fs.rmSync(lockFile, { force: true }); }
  // run-all.mjs must take the lock BEFORE it deletes the coverage folder.
  const runAll = fs.readFileSync(path.join(REPO, "tests/worker/run-all.mjs"), "utf8");
  const lockAt = runAll.indexOf("acquireRunLock("), deleteAt = runAll.indexOf("fs.rmSync(COVERAGE");
  assert.ok(lockAt > 0 && deleteAt > 0 && lockAt < deleteAt, "run-all.mjs takes the lock before deleting coverage/worker/");
});

// The impact map's "everything" lists missed the two Phase 2 browser specs,
// so rules that say "run every browser test" never suggested them (found in
// the Phase 2 review, 11 Dec 2026). The protection inventory only records
// these lists as "*all*", so nothing else would notice.
await test("P11 the impact map's lists of all browser specs and all Worker suites name every one on disk", () => {
  const map = fs.readFileSync(path.join(REPO, "scripts/impact-map.mjs"), "utf8");
  const listOf = (name) => [...(map.match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`))?.[1] || "").matchAll(/"([\w-]+)"/g)].map((m) => m[1]);
  const specs = fs.readdirSync(path.join(REPO, "tests/e2e")).filter((f) => f.endsWith(".spec.mjs")).map((f) => f.replace(".spec.mjs", "")).sort();
  const suites = fs.readdirSync(path.join(REPO, "tests/worker")).filter((f) => f.endsWith(".test.mjs")).map((f) => f.replace(".test.mjs", "")).sort();
  assert.deepEqual([...listOf("ALL_E2E")].sort(), specs, "ALL_E2E = every tests/e2e/*.spec.mjs");
  assert.deepEqual([...listOf("ALL_WORKER")].sort(), suites, "ALL_WORKER = every tests/worker/*.test.mjs");
});

// The inventory tracked the API contract's declarations but not the code that
// enforces them, so e.g. `bareRoute = () => ":"` made test C2 pass whatever
// the frontend read, unreported (found in the Phase 2 review, 11 Dec 2026).
await test("P12 weakening the API contract's checking code is reported; adding a contracted field is not a tooling change", () => {
  const real = fs.readFileSync(path.join(REPO, "tests/worker/api-contract.mjs"), "utf8");
  const anchor = "export const bareRoute = (key) => key.replace(/:[A-Za-z_]*/g, \":\");";
  assert.ok(real.includes(anchor), "bareRoute is where this test expects it");
  const field = 'const MEMBER_ROW = { id: "number",';
  assert.ok(real.includes(field), "MEMBER_ROW is where this test expects it");
  const trees = {
    base: real,
    weakened: real.replace(anchor, "export const bareRoute = () => \":\";"),
    widened: real.replace(field, 'const MEMBER_ROW = { id: "number", review_extra: "string",'),
  };
  const inv = {};
  for (const [name, text] of Object.entries(trees)) {
    write(path.join(TMP, `p12-${name}`, "tests/worker/api-contract.mjs"), text);
    inv[name] = inventory(path.join(TMP, `p12-${name}`));
  }
  const key = "tooling:tests/worker/api-contract.mjs :: changed";
  assert.ok(compare(inv.base, inv.weakened).weaker.map((w) => w.key).includes(key), "a change to the checking code is reported");
  const widened = compare(inv.base, inv.widened);
  assert.ok(!widened.weaker.map((w) => w.key).includes(key), "adding a field is not a tooling change");
  assert.ok(widened.stronger.some((s) => /^contract\.fields :: added "review_extra:string"/.test(s)), "…it is a stronger contract: " + widened.stronger.join(", "));
});

// The fault-injection job ran only on the weekly schedule and "Run workflow",
// which GitHub offers on the default branch only; main had no workflow, so it
// never ran on GitHub (found 11 Dec 2026, PR #1). It now also runs on pull
// requests into integration/combine, and CI result must not accept it being
// skipped there. The real CI result script from ci.yml is run on made-up job
// results.
await test("P13 the fault-injection job runs on pull requests into integration/combine, and CI result fails if it didn't pass there", () => {
  const ci = yaml.load(fs.readFileSync(path.join(REPO, ".github/workflows/ci.yml"), "utf8"));
  const cond = String(ci.jobs.faults.if);
  for (const part of ["github.event_name == 'schedule'", "github.event_name == 'workflow_dispatch'", "(github.event_name == 'pull_request' && github.base_ref == 'integration/combine')"]) {
    assert.ok(cond.includes(part), `faults runs when: ${part}\n(its if: ${cond})`);
  }
  assert.equal(ci.jobs.faults["runs-on"], "ubuntu-latest", "on GitHub's Linux runner");
  assert.ok(ci.jobs.faults.steps.some((s) => s.run === "npm run faults"), "the full fault suite, not a subset");
  const step = ci.jobs.result.steps.find((s) => s.name === "Every job passed");
  const js = step.run.match(/node -e '([\s\S]*)'\s*$/)?.[1];
  assert.ok(js, "the CI result script is where this test expects it");
  const verdict = (faults, EVENT, BASE_REF = "") => spawnSync(process.execPath, ["-e", js], {
    encoding: "utf8",
    env: { ...process.env, EVENT, BASE_REF, RESULTS: JSON.stringify({ check: { result: "success" }, e2e: { result: "success" }, dependencies: { result: "success" }, faults: { result: faults } }) },
  }).status === 0 ? "pass" : "fail";
  const cases = [
    ["skipped", "pull_request", "integration/combine", "fail"],
    ["failure", "pull_request", "integration/combine", "fail"],
    ["success", "pull_request", "integration/combine", "pass"],
    ["skipped", "pull_request", "main", "pass"],
    ["skipped", "push", "", "pass"],
    ["skipped", "schedule", "", "fail"],
    ["skipped", "workflow_dispatch", "", "fail"],
    ["success", "schedule", "", "pass"],
  ];
  for (const [faults, event, base, want] of cases) {
    assert.equal(verdict(faults, event, base), want, `CI result with faults ${faults} on ${event}${base ? ` into ${base}` : ""}`);
  }
});

// On GitHub's Linux runner the fault runner's copy linked node_modules with a
// symlink, which .gitignore's "node_modules/" doesn't match: git tracked it,
// the secret scan tried to read the folder (EISDIR), its control run failed
// and three secret faults went unproven (found 11 Dec 2026, first GitHub run).
await test("P14 the fault runner's copy keeps its linked node_modules out of git, so the secret scan can run in it", async () => {
  const { gitSnapshot } = await import(pathToFileURL(path.join(REPO, "tests/faults/copy-git.mjs")).href);
  const target = path.join(TMP, "p14-target");
  write(path.join(target, "pkg", "index.js"), "module.exports = 1;\n");
  const makeCopy = (name) => {
    const dir = path.join(TMP, name);
    write(path.join(dir, ".gitignore"), "node_modules/\n");
    write(path.join(dir, "a.txt"), "hello\n");
    write(path.join(dir, "tests/protection/secret-allowlist.json"), '{ "allowed": [] }\n');
    let kind = "symlink";
    try { fs.symlinkSync(target, path.join(dir, "node_modules"), "dir"); }
    catch { kind = "junction"; linkDir(path.join(dir, "node_modules"), target); } // Windows without symlink rights
    return { dir, kind };
  };
  // Control: plain git, as before the fix, tracks the symlink (on a junction it doesn't).
  const plain = makeCopy("p14-plain");
  git(plain.dir, "init", "-q");
  git(plain.dir, "add", "-A");
  const plainSees = git(plain.dir, "ls-files", "-co", "--exclude-standard").split("\n").includes("node_modules");
  if (plain.kind === "symlink") assert.ok(plainSees, "control: plain git tracks a symlinked node_modules (the original bug)");
  // The fix.
  const fixed = makeCopy("p14-fixed");
  gitSnapshot(fixed.dir);
  const listed = git(fixed.dir, "ls-files", "-co", "--exclude-standard").split("\n").filter(Boolean);
  assert.ok(!listed.some((f) => f === "node_modules" || f.startsWith("node_modules/")), `git can't see the link (${fixed.kind}): ${listed.join(", ")}`);
  assert.ok(listed.includes("a.txt"), "the copy's own files are still tracked");
  const scan = spawnSync(process.execPath, [path.join(REPO, "scripts/secret-scan.mjs"), "--dir", fixed.dir], { encoding: "utf8" });
  assert.equal(scan.status, 0, `the secret scan runs in the copy (${fixed.kind}): ${(scan.stdout + scan.stderr).slice(-400)}`);
  assert.ok(fs.existsSync(path.join(target, "pkg", "index.js")), "the link target is untouched");
});

// Only fault ids were recorded, so a fault could be exempted (knownEscape, or
// onlyOn another platform) without the check noticing. Two Windows-only
// faults escaped on Linux CI (PR #5, 12 Dec 2026); they are now marked
// onlyOn win32, and every such mark is a recorded weakening.
await test("P15 exempting a fault (onlyOn another platform, or knownEscape) is reported as a weakening; today only the two Windows preflight faults are exempt", () => {
  const real = fs.readFileSync(path.join(REPO, "tests/faults/faults.mjs"), "utf8");
  const anchor = '{ id: "authz-waitlist-gate",';
  assert.ok(real.includes(anchor), "the first fault is where this test expects it");
  const trees = {
    base: real,
    onlyOn: real.replace(anchor, `${anchor} onlyOn: "darwin", onlyOnWhy: "x",`),
    known: real.replace(anchor, `${anchor} knownEscape: "not caught",`),
  };
  const inv = {};
  for (const [name, text] of Object.entries(trees)) {
    write(path.join(TMP, `p15-${name}`, "tests/faults/faults.mjs"), text);
    inv[name] = inventory(path.join(TMP, `p15-${name}`));
  }
  const exempt = inv.base["faults.exceptions"];
  assert.ok(Array.isArray(exempt), "the fault exemptions are recorded");
  assert.deepEqual([...exempt].sort(), ["seal-preflight-any-location onlyOn win32", "seal-preflight-any-publisher onlyOn win32"],
    "only the two Windows preflight faults are exempt (adding one needs a recorded reason in changes.json and an update here)");
  const weaker = (name) => compare(inv.base, inv[name]).weaker.map((w) => w.key);
  assert.ok(weaker("onlyOn").includes('faults.exceptions :: added "authz-waitlist-gate onlyOn darwin"'), "onlyOn added is a weakening: " + weaker("onlyOn").join(", "));
  assert.ok(weaker("known").includes('faults.exceptions :: added "authz-waitlist-gate knownEscape"'), "knownEscape added is a weakening: " + weaker("known").join(", "));
  assert.ok(compare(inv.onlyOn, inv.base).stronger.some((s) => s.startsWith('faults.exceptions :: removed "authz-waitlist-gate onlyOn darwin"')), "removing an exemption is stronger");
});

const passed = results.filter(Boolean).length;
console.log(`\nProtection-checker tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
