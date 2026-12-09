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

const passed = results.filter(Boolean).length;
console.log(`\nProtection-checker tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
