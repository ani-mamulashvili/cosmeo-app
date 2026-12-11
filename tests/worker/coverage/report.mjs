// Coverage report and gate for the Worker tests (TESTS ONLY, local files only).
//
//   node tests/worker/coverage/report.mjs <coverage dir> [--check]
//
// Reads what tests/worker/run-all.mjs collected while the suites ran:
//   <dir>/routes/*.json  endpoint calls and response statuses (route-recorder.mjs)
//   <dir>/v8/*.json      Node's own V8 coverage (NODE_V8_COVERAGE)
// and prints two measurements:
//   1. Endpoints: every API endpoint the app defines (createApp().routes), how
//      often the tests called it, and whether any call succeeded (2xx/3xx).
//   2. Lines: share of lines in worker/ and shared/ that ran at least once.
// With --check it fails (exit 1) when
//   - an endpoint was never called, or never answered with success, unless it
//     is listed with a reason in exceptions.json;
//   - an exception is stale (the endpoint is gone or is now covered);
//   - line coverage of worker/ + shared/ fell below thresholds.json.
// Writes <dir>/summary.json. Never reads or sends anything outside the repo.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, "..", "..", "..");
const DIR = path.resolve(process.argv[2] || "");
const CHECK = process.argv.includes("--check");
if (!process.argv[2] || !fs.existsSync(DIR)) {
  console.error("usage: node tests/worker/coverage/report.mjs <coverage dir> [--check]");
  process.exit(2);
}
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const problems = [];

// ── 1. Endpoints ──────────────────────────────────────────────────────────────
const { createApp } = await import(pathToFileURL(path.join(REPO, "worker/app.js")).href);
const endpoints = [...new Set(createApp().routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path}`))];

const merged = new Map();
const routeDir = path.join(DIR, "routes");
const suitesSeen = new Set();
for (const f of fs.existsSync(routeDir) ? fs.readdirSync(routeDir) : []) {
  const data = readJson(path.join(routeDir, f));
  suitesSeen.add(data.suite);
  for (const [key, rec] of Object.entries(data.routes)) {
    const m = merged.get(key) || { calls: 0, statuses: {}, suites: new Set() };
    m.calls += rec.calls;
    m.suites.add(data.suite);
    for (const [s, n] of Object.entries(rec.statuses)) m.statuses[s] = (m.statuses[s] || 0) + n;
    merged.set(key, m);
  }
}
const ok = (rec) => Object.keys(rec.statuses).some((s) => /^[23]\d\d$/.test(s));

const exceptions = readJson(path.join(HERE, "exceptions.json")).endpoints;
const excepted = new Map(exceptions.map((e) => [e.endpoint, e]));
const rows = endpoints.map((key) => {
  const rec = merged.get(key);
  const state = !rec ? "UNTESTED" : !ok(rec) ? "NO-SUCCESS" : "ok";
  return { key, state, calls: rec?.calls || 0, statuses: rec?.statuses || {}, suites: rec ? [...rec.suites].sort() : [] };
});

console.log("\n── Endpoint coverage (Worker suites) ──");
for (const r of rows) {
  const flag = r.state === "ok" ? "  ok      " : excepted.has(r.key) ? "  excepted" : `  ${r.state.padEnd(8)}`;
  const st = Object.entries(r.statuses).map(([s, n]) => `${s}×${n}`).join(" ");
  console.log(`${flag}  ${r.key.padEnd(48)} ${String(r.calls).padStart(4)} calls  ${st}`);
}
const covered = rows.filter((r) => r.state === "ok").length;
console.log(`\n${covered} of ${rows.length} endpoints called with at least one success; ` +
  `${rows.filter((r) => r.state === "NO-SUCCESS").length} only with refusals/errors; ` +
  `${rows.filter((r) => r.state === "UNTESTED").length} never called. Suites recorded: ${suitesSeen.size}.`);

for (const r of rows) {
  if (r.state !== "ok" && !excepted.has(r.key)) problems.push(`${r.key}: ${r.state === "UNTESTED" ? "never called by any test" : "no test gets a successful answer"} (add a test, or list it with a reason in tests/worker/coverage/exceptions.json)`);
}
for (const e of exceptions) {
  const r = rows.find((x) => x.key === e.endpoint);
  if (!r) problems.push(`exceptions.json lists ${e.endpoint}, which no longer exists: remove it`);
  else if (r.state === "ok") problems.push(`exceptions.json lists ${e.endpoint}, which is now covered: remove it`);
  if (!e.reason || e.reason.length < 10) problems.push(`exceptions.json: ${e.endpoint} needs a real reason`);
}

// ── 2. Lines (V8 coverage) ────────────────────────────────────────────────────
const v8Dir = path.join(DIR, "v8");
const SCOPES = ["worker", "shared"];
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(m?js)$/.test(e.name)) files.push(p); } };
for (const s of SCOPES) walk(path.join(REPO, s));

// Frontend scope (Phase 2): only the src/lib modules that the Node suites
// import DIRECTLY, so V8 lines map 1:1 to the source. Every src/lib file must
// be listed either as measured or, with a reason, as not measured, so new
// frontend code can't silently fall outside the measurement. Components and
// pages are not line-measured at all; the browser tests cover them.
const scope = readJson(path.join(HERE, "frontend-scope.json"));
const libFiles = fs.readdirSync(path.join(REPO, "src/lib")).filter((f) => /\.(m?js|jsx)$/.test(f)).map((f) => `src/lib/${f}`);
for (const f of libFiles) if (!scope.measured.includes(f) && !scope.notMeasured[f]) problems.push(`${f} is neither measured nor listed as not measured in tests/worker/coverage/frontend-scope.json`);
for (const f of [...scope.measured, ...Object.keys(scope.notMeasured)]) if (!fs.existsSync(path.join(REPO, f))) problems.push(`frontend-scope.json lists ${f}, which no longer exists`);
for (const [f, why] of Object.entries(scope.notMeasured)) if (!why || why.length < 15) problems.push(`frontend-scope.json: ${f} needs a real reason`);
for (const f of scope.measured) if (scope.notMeasured[f]) problems.push(`frontend-scope.json lists ${f} as both measured and not measured`);
const frontFiles = scope.measured.map((f) => path.join(REPO, f));

const byUrl = new Map([...files, ...frontFiles].map((f) => [pathToFileURL(f).href.toLowerCase(), { file: f, src: fs.readFileSync(f, "utf8"), ran: null }]));

let v8Files = 0;
// A file that can't be read is lost coverage data, not untested code: it is
// counted and fails the gate by name (protection.test.mjs P9). Skipping it
// silently once made two overlapping runs look like a coverage drop.
const unreadable = [];
for (const f of fs.existsSync(v8Dir) ? fs.readdirSync(v8Dir) : []) {
  let data;
  try { data = readJson(path.join(v8Dir, f)); } catch (e) { unreadable.push(`${f} (${String(e.message).split("\n")[0].slice(0, 80)})`); continue; }
  v8Files++;
  for (const script of data.result || []) {
    const entry = byUrl.get(String(script.url).toLowerCase());
    if (!entry) continue;
    // Nested ranges are smaller than the range they sit in: apply the biggest
    // first so the innermost count wins (V8 block coverage semantics).
    const counts = new Int32Array(entry.src.length).fill(-1);
    const ranges = script.functions.flatMap((fn) => fn.ranges).sort((a, b) => (b.endOffset - b.startOffset) - (a.endOffset - a.startOffset));
    for (const r of ranges) counts.fill(r.count, r.startOffset, Math.min(r.endOffset, counts.length));
    entry.ran ||= new Uint8Array(entry.src.length);
    for (let i = 0; i < counts.length; i++) if (counts[i] > 0) entry.ran[i] = 1;
  }
}

function lineCoverage(fileList) {
  let totalLines = 0, totalRan = 0;
  const perFile = [];
  for (const f of fileList) {
    const { file, src, ran } = byUrl.get(pathToFileURL(f).href.toLowerCase());
    let lines = 0, hit = 0, offset = 0;
    for (const line of src.split("\n")) {
      const t = line.trim();
      const code = t && !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*");
      if (code) {
        lines++;
        let any = false;
        for (let i = 0; i < line.length && !any; i++) if (ran && ran[offset + i] && line[i].trim()) any = true;
        if (any) hit++;
      }
      offset += line.length + 1;
    }
    totalLines += lines; totalRan += hit;
    perFile.push({ file: path.relative(REPO, file).replace(/\\/g, "/"), lines, ran: hit, pct: lines ? (100 * hit) / lines : 100 });
  }
  perFile.sort((a, b) => a.pct - b.pct);
  return { perFile, totalLines, totalRan, pct: totalLines ? (100 * totalRan) / totalLines : 0 };
}
const show = (title, r) => {
  console.log(`\n── ${title} ──`);
  for (const p of r.perFile) console.log(`  ${p.pct.toFixed(1).padStart(5)}%  ${String(p.ran).padStart(4)}/${String(p.lines).padEnd(4)}  ${p.file}`);
  console.log(`\nTotal: ${r.pct.toFixed(1)}% (${r.totalRan} of ${r.totalLines} code lines), from ${v8Files} V8 coverage files.`);
};
const back = lineCoverage(files);
const front = lineCoverage(frontFiles);
const linePct = back.pct;
show("Line coverage of worker/ + shared/ (code lines that ran at least once)", back);
show(`Line coverage of the measured frontend logic (${frontFiles.length} src/lib modules; components and pages: browser tests only)`, front);
console.log(`Not line-measured in src/lib: ${Object.keys(scope.notMeasured).join(", ")}`);

const thresholds = readJson(path.join(HERE, "thresholds.json"));
if (unreadable.length) {
  const msg = `${unreadable.length} V8 coverage file(s) could not be read (lost coverage data; was another test:worker run using this folder?): ${unreadable.slice(0, 5).join(", ")}${unreadable.length > 5 ? ", …" : ""}`;
  console.log("\n" + msg);
  problems.push(msg);
}
if (!v8Files) problems.push("no V8 coverage was collected (NODE_V8_COVERAGE not set?)");
else {
  if (linePct < thresholds.minLinePct) problems.push(`line coverage ${linePct.toFixed(1)}% is below the floor of ${thresholds.minLinePct}% (tests/worker/coverage/thresholds.json)`);
  if (typeof thresholds.frontendMinLinePct !== "number") problems.push("thresholds.json has no frontendMinLinePct");
  else if (front.pct < thresholds.frontendMinLinePct) problems.push(`frontend line coverage ${front.pct.toFixed(1)}% is below the floor of ${thresholds.frontendMinLinePct}% (tests/worker/coverage/thresholds.json)`);
  for (const p of front.perFile) if (p.ran === 0) problems.push(`${p.file} is listed as measured but no test ran any of it`);
}

fs.writeFileSync(path.join(DIR, "summary.json"), JSON.stringify({
  endpoints: { total: rows.length, covered, rows },
  lines: { pct: Number(linePct.toFixed(2)), ran: back.totalRan, total: back.totalLines, files: back.perFile },
  frontendLines: { pct: Number(front.pct.toFixed(2)), ran: front.totalRan, total: front.totalLines, files: front.perFile, notMeasured: scope.notMeasured },
}, null, 1));

if (CHECK) {
  if (problems.length) {
    console.log(`\nCOVERAGE GATE FAILED (${problems.length}):`);
    for (const p of problems) console.log("  - " + p);
    process.exit(1);
  }
  console.log("\nCoverage gate passed.");
}
