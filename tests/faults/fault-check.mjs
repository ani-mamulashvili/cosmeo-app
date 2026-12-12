// Fault-injection check (P1.2, docs/BUG_PREVENTION_ROADMAP.md).
//
//   node tests/faults/fault-check.mjs              every fault (≈20–30 min)
//   node tests/faults/fault-check.mjs --fast       without the slow browser faults
//   node tests/faults/fault-check.mjs --only a,b   only these fault ids
//
// Proves the safeguards still catch the faults in tests/faults/faults.mjs:
//   1. Copies the project (tracked + new files, as they are now on disk) into
//      two TEMPORARY folders: a pristine reference and a working copy (made
//      a throw-away git repo so git-based checks work). node_modules is linked.
//      The real working tree is only read, never written.
//   2. Control run: every safeguard used must PASS on the unchanged copy,
//      otherwise a later failure would prove nothing.
//   3. For each fault: apply it to the copy, run its safeguards, and record
//      whether one FAILED with the expected reason; then restore the files and
//      check they are byte-identical to the pristine copy again.
// Results: coverage/faults/results.json and results.md (git-ignored).
// Exit 1 if any fault escapes (except ones marked knownEscape), a control
// run fails, or a fault no longer applies to the code. A fault marked
// onlyOn another platform is applied and restored, but its detector isn't
// run; it is counted on its own line, never as detected.
//
// What it does NOT measure: the share of all possible bugs that would be
// caught. It re-proves that these specific, realistic faults are caught.
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gitSnapshot } from "./copy-git.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const args = process.argv.slice(2);
const fast = args.includes("--fast");
const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
const { FAULTS } = await import(pathToFileURL(path.join(HERE, "faults.mjs")).href);

const selected = FAULTS.filter((f) => (!only || only.includes(f.id)) && !(fast && f.slow));
if (only && selected.length !== only.length) { console.error("unknown fault id in --only"); process.exit(2); }

// ── copies ───────────────────────────────────────────────────────────────────
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "cosmeo-faults-"));
const PRISTINE = path.join(ROOT, "pristine");
const COPY = path.join(ROOT, "copy");
process.on("exit", () => { if (!args.includes("--keep")) try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* best effort */ } });

const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: REPO, encoding: "utf8" })
  .split("\n").filter((f) => f && !f.startsWith(".claude/") && fs.existsSync(path.join(REPO, f)));
for (const dir of [PRISTINE, COPY]) {
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(path.join(REPO, f), path.join(dir, f));
  }
  fs.symlinkSync(path.join(REPO, "node_modules"), path.join(dir, "node_modules"), process.platform === "win32" ? "junction" : "dir");
}
// A throw-away git repository, with the linked node_modules kept out of git
// (it is a symlink on Linux, which .gitignore's "node_modules/" doesn't match).
gitSnapshot(COPY);
console.log(`Copied ${files.length} files into ${ROOT}`);

// ── fault helpers (they only ever touch COPY) ───────────────────────────────
const touched = new Map(); // relative path → original content (null = didn't exist)
const links = new Set(); // linked folders created by linkDir (removed as links, never followed)
const P = (rel) => path.join(COPY, rel);
const remember = (rel) => { if (!touched.has(rel)) touched.set(rel, fs.existsSync(P(rel)) ? fs.readFileSync(P(rel), "utf8") : null); };
const helpers = {
  edit(rel, find, replace) {
    remember(rel);
    const src = fs.readFileSync(P(rel), "utf8").replace(/\r\n/g, "\n");
    const n = src.split(find).length - 1;
    if (n !== 1) throw new Error(`anchor found ${n} times in ${rel}: ${find.slice(0, 80)}`);
    fs.writeFileSync(P(rel), src.replace(find, replace));
  },
  append(rel, text) { remember(rel); fs.appendFileSync(P(rel), text); },
  prepend(rel, text) { remember(rel); fs.writeFileSync(P(rel), text + fs.readFileSync(P(rel), "utf8")); },
  create(rel, text) { remember(rel); fs.writeFileSync(P(rel), text); },
  remove(rel) { remember(rel); fs.rmSync(P(rel)); },
  removeLineContaining(rel, needle) {
    remember(rel);
    const lines = fs.readFileSync(P(rel), "utf8").replace(/\r\n/g, "\n").split("\n");
    const i = lines.findIndex((l) => l.includes(needle));
    if (i < 0) throw new Error(`line not found in ${rel}: ${needle}`);
    lines.splice(i, 1);
    fs.writeFileSync(P(rel), lines.join("\n"));
  },
  removeBlock(rel, start, end) {
    remember(rel);
    const src = fs.readFileSync(P(rel), "utf8").replace(/\r\n/g, "\n");
    const a = src.indexOf(start);
    const b = a < 0 ? -1 : src.indexOf(end, a);
    if (a < 0 || b < 0) throw new Error(`block not found in ${rel}: ${start}`);
    fs.writeFileSync(P(rel), src.slice(0, a) + src.slice(b + end.length));
  },
  json(rel, fn) { remember(rel); const j = JSON.parse(fs.readFileSync(P(rel), "utf8")); fn(j); fs.writeFileSync(P(rel), JSON.stringify(j, null, 2) + "\n"); },
  // A linked folder (junction on Windows) at `rel`, pointing to a folder
  // OUTSIDE the copy (inside this run's temporary root) holding `files`.
  linkDir(rel, files) {
    const outside = path.join(ROOT, `outside-${links.size + 1}`);
    for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(outside, name)), { recursive: true }); fs.writeFileSync(path.join(outside, name), text); }
    if (fs.existsSync(P(rel))) throw new Error(`linkDir: ${rel} already exists`);
    fs.symlinkSync(outside, P(rel), process.platform === "win32" ? "junction" : "dir");
    links.add(rel);
  },
  lockMigration(name) {
    const hash = crypto.createHash("sha256").update(fs.readFileSync(P(`migrations/${name}`), "utf8").replace(/\r\n/g, "\n")).digest("hex");
    helpers.json("tests/worker/fixtures/migrations.lock.json", (j) => { j.files[name] = hash; });
  },
};
function restore() {
  for (const rel of links) {
    // Remove the link itself (not its target): rmdir for a Windows junction, unlink elsewhere.
    if (process.platform === "win32") fs.rmdirSync(P(rel)); else fs.unlinkSync(P(rel));
    if (fs.existsSync(P(rel))) throw new Error(`restore failed: link ${rel} still there`);
  }
  links.clear();
  for (const [rel, orig] of touched) {
    if (orig === null) fs.rmSync(P(rel), { force: true });
    else { fs.mkdirSync(path.dirname(P(rel)), { recursive: true }); fs.writeFileSync(P(rel), orig); }
    const now = fs.existsSync(P(rel)) ? fs.readFileSync(P(rel)) : null;
    const want = fs.existsSync(path.join(PRISTINE, rel)) ? fs.readFileSync(path.join(PRISTINE, rel)) : null;
    if (String(now) !== String(want)) throw new Error(`restore failed for ${rel}`);
  }
  touched.clear();
}

// ── safeguards ───────────────────────────────────────────────────────────────
const worker = (suite) => [process.execPath, [path.join(COPY, "tests/worker", suite), COPY], 300_000];
const DETECTORS = {
  authz: () => worker("authz.test.mjs"),
  payments: () => worker("payments.test.mjs"),
  messages: () => worker("messages.test.mjs"),
  marketplace: () => worker("marketplace.test.mjs"),
  "protection-suite": () => worker("protection.test.mjs"),
  "frontend-lib": () => worker("frontend-lib.test.mjs"),
  "frontend-app": () => worker("frontend-app.test.mjs"),
  leaks: () => worker("leaks.test.mjs"),
  seal: () => worker("seal.test.mjs"),
  audit: () => worker("enforcement-audit.test.mjs"),
  // The copy has no git history: the history comes from this checkout, the files from the copy.
  "seal-history": () => [process.execPath, [path.join(COPY, "tests/worker/seal-history.test.mjs")], 600_000, { SEAL_HISTORY_REPO: REPO }],
  community: () => worker("community.test.mjs"),
  migrations: () => worker("migrations.test.mjs"),
  registry: () => worker("regression-registry.test.mjs"),
  protection: () => [process.execPath, [path.join(COPY, "tests/protection/check.mjs"), "--base-dir", PRISTINE, "--current-dir", COPY], 120_000],
  // As .github/workflows/trusted-checks.yml: the reference's own checker judges the copy.
  trusted: () => [process.execPath, [path.join(PRISTINE, "tests/protection/check.mjs"), "--base-dir", PRISTINE, "--current-dir", COPY, "--nested"], 120_000],
  secrets: () => [process.execPath, [path.join(COPY, "scripts/secret-scan.mjs"), "--dir", COPY], 60_000],
};
function runDetector(name) {
  let cmd, cmdArgs, timeout, env = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "" };
  if (name.startsWith("e2e:")) {
    cmd = process.execPath;
    // "e2e:<spec>" runs at desktop size, "e2e:<spec>@phone" at the 360 px phone size.
    const [spec, size = "desktop"] = name.slice(4).split("@");
    cmdArgs = [path.join(COPY, "node_modules/@playwright/test/cli.js"), "test", `${spec}.spec.mjs`, `--project=${size}`, "--reporter=line"];
    timeout = 600_000;
    env = { ...env, E2E_PORT: "8841" };
  } else {
    if (!DETECTORS[name]) throw new Error(`unknown detector ${name}`);
    let extraEnv;
    [cmd, cmdArgs, timeout, extraEnv] = DETECTORS[name]();
    if (extraEnv) env = { ...env, ...extraEnv };
  }
  const t0 = Date.now();
  const r = spawnSync(cmd, cmdArgs, { cwd: COPY, env, encoding: "utf8", timeout, maxBuffer: 64 * 1024 * 1024 });
  return { failed: r.status !== 0, output: `${r.stdout || ""}\n${r.stderr || ""}`, secs: Math.round((Date.now() - t0) / 1000), timedOut: Boolean(r.error) };
}

// ── control run ──────────────────────────────────────────────────────────────
const needed = [...new Set(selected.flatMap((f) => f.detect.map(([d]) => d)))];
console.log(`\nControl run on the unchanged copy: ${needed.join(", ")}`);
const control = {};
for (const d of needed) {
  const r = runDetector(d);
  control[d] = !r.failed;
  console.log(`  ${r.failed ? "FAIL" : "pass"}  ${d} (${r.secs} s)`);
  if (r.failed) console.log(r.output.split("\n").filter((l) => /FAIL|Error|failed/.test(l)).slice(0, 8).map((l) => "        " + l).join("\n"));
}

// ── faults ───────────────────────────────────────────────────────────────────
const results = [];
for (const fault of selected) {
  const rec = { id: fault.id, category: fault.category, what: fault.what, knownEscape: fault.knownEscape || null, detectors: [], status: "" };
  process.stdout.write(`\n[${results.length + 1}/${selected.length}] ${fault.id}: ${fault.what}\n`);
  try {
    // onlyOn: the fault's only detector can run on this platform alone (e.g.
    // the owner's Windows signing preflight). Elsewhere it is still applied,
    // so a stale anchor fails here too, and reported as not applicable: never
    // as detected. Adding onlyOn is a weakening (protection check:
    // faults.exceptions).
    if (fault.onlyOn !== undefined && (!["win32", "linux", "darwin"].includes(fault.onlyOn) || typeof fault.onlyOnWhy !== "string" || !fault.onlyOnWhy.trim())) {
      throw new Error(`onlyOn must be win32, linux or darwin, with a reason in onlyOnWhy (got ${JSON.stringify(fault.onlyOn)})`);
    }
    fault.apply(helpers);
  } catch (e) {
    rec.status = "NOT APPLIED"; rec.error = e.message; results.push(rec);
    console.log(`  NOT APPLIED: ${e.message}`);
    try { restore(); } catch (e2) { console.log("  " + e2.message); }
    continue;
  }
  if (fault.onlyOn && fault.onlyOn !== process.platform) {
    restore();
    rec.status = "not applicable on this platform";
    rec.onlyOn = fault.onlyOn;
    console.log(`  not applicable on ${process.platform} (applied and restored; its detector runs only on ${fault.onlyOn}): ${fault.onlyOnWhy}`);
    results.push(rec);
    continue;
  }
  for (const [d, expect] of fault.detect) {
    if (!control[d]) { rec.detectors.push({ detector: d, result: "inconclusive (control failed)" }); continue; }
    const r = runDetector(d);
    // visible faults: the check must pass AND show the weakening for review.
    // mustNotShow: text that must never appear in a safeguard's output (e.g.
    // a fake token behind a link); showing it counts as NOT caught.
    const leaked = fault.mustNotShow && fault.mustNotShow.test(r.output);
    const result = leaked ? "LEAKED text it must never show"
      : fault.visible
      ? (!r.failed && expect.test(r.output) ? "caught" : r.failed ? "failed (should pass and show it)" : "passed but NOT shown")
      : !r.failed ? "passed (fault NOT caught)" : expect.test(r.output) ? "caught" : r.timedOut ? "timed out" : "failed for another reason";
    rec.detectors.push({ detector: d, result, secs: r.secs, ...(result !== "caught" && r.failed ? { output: r.output.split("\n").filter((l) => l.trim()).slice(-12).join("\n") } : {}) });
    console.log(`  ${result === "caught" ? "CAUGHT " : "       "} by ${d}: ${result} (${r.secs} s)`);
  }
  restore();
  const caught = rec.detectors.some((x) => x.result === "caught");
  rec.status = caught ? "detected" : fault.knownEscape ? "escaped (known limitation)" : "ESCAPED";
  if (!caught && fault.knownEscape) console.log(`  known limitation: ${fault.knownEscape}`);
  results.push(rec);
}

// ── report ───────────────────────────────────────────────────────────────────
const count = (s) => results.filter((r) => r.status === s).length;
const detected = count("detected"), known = count("escaped (known limitation)"), escaped = count("ESCAPED"), notApplied = count("NOT APPLIED"), elsewhere = count("not applicable on this platform");
const controlFailed = Object.entries(control).filter(([, ok]) => !ok).map(([d]) => d);
const lines = [
  `# Fault-injection results (${new Date().toISOString().slice(0, 16)}Z)`, "",
  `${selected.length} faults: **${detected} detected**, ${known} escaped as known limitations, ${escaped} escaped unexpectedly, ${notApplied} could not be applied.`,
  ...(elsewhere ? [`${elsewhere} not applicable on ${process.platform} (onlyOn another platform; applied and restored, detector not run here): ${results.filter((r) => r.status === "not applicable on this platform").map((r) => `${r.id} (${r.onlyOn})`).join(", ")}.`] : []),
  controlFailed.length ? `Control run FAILED for: ${controlFailed.join(", ")}` : "Control run: every safeguard passed on the unchanged copy.", "",
  "| Fault | Category | Result | Caught by |", "|---|---|---|---|",
  ...results.map((r) => `| ${r.id} | ${r.category} | ${r.status} | ${r.detectors.filter((d) => d.result === "caught").map((d) => d.detector).join(", ") || "—"} |`),
  "", "This measures whether these specific faults are caught. It is not the share of all possible bugs that the tests would catch.",
];
const outDir = path.join(REPO, "coverage", "faults");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify({ when: new Date().toISOString(), control, results }, null, 2));
fs.writeFileSync(path.join(outDir, "results.md"), lines.join("\n") + "\n");
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
console.log("\n" + lines.join("\n"));
const bad = escaped || notApplied || controlFailed.length;
console.log(bad ? "\nFAULT CHECK FAILED." : "\nFault check passed.");
process.exit(bad ? 1 : 0);
