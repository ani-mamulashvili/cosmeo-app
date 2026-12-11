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
// Local only: temporary folders and a throw-away git repository.
import { spawnSync, execFileSync } from "node:child_process";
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

const passed = results.filter(Boolean).length;
console.log(`\nProtection-checker tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
