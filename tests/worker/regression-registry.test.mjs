// Regression registry check (static, no database).
//
// docs/REGRESSION_CHECKLIST.md lists every fixed bug and the test that keeps it
// from coming back. This suite makes that list binding: every guard it names
// must still exist. A guard is a test file in backticks (`payments.test.mjs`,
// `site-sweep`, `chat.spec`, `titles.spec.mjs`), optionally followed by test
// IDs (`site-sweep` S1, S2). Deleting or renaming a guard test, or listing a
// guard that was never written, fails here.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

const REPO = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
const CHECKLIST = path.join(REPO, "docs/REGRESSION_CHECKLIST.md");
const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log("PASS " + name); }
  catch (e) { results.push(false); console.log("FAIL " + name + "\n     " + String(e.message || e).split("\n").slice(0, 12).join("\n     ")); }
}

// `name` → test file, or null when the backticked text is not a test file.
function resolveGuard(name) {
  const n = name.replace(/\.mjs$/, "");
  const candidates = [
    path.join(REPO, "tests/worker", `${n}.mjs`),
    path.join(REPO, "tests/worker", `${n}.test.mjs`),
    path.join(REPO, "tests/e2e", `${n}.mjs`),
    path.join(REPO, "tests/e2e", `${n}.spec.mjs`),
  ];
  return candidates.find((f) => fs.existsSync(f)) || null;
}
// A test named with this ID: the ID right after a quote, then a quote, space or colon.
const hasTestId = (src, id) => new RegExp(`["'\`]${id}["'\`\\s:]`).test(src);
const looksLikeTestFile =(name) => /^[a-z0-9-]+(\.test|\.spec)?(\.mjs)?$/.test(name) && !/^\d/.test(name);
const KNOWN_SUITE_WORDS = new Set(fs.readdirSync(path.join(REPO, "tests/worker")).filter((f) => f.endsWith(".test.mjs")).map((f) => f.replace(".test.mjs", "")));
for (const f of fs.readdirSync(path.join(REPO, "tests/e2e"))) if (f.endsWith(".spec.mjs")) KNOWN_SUITE_WORDS.add(f.replace(".mjs", ""));

const text = fs.readFileSync(CHECKLIST, "utf8");
// Only the fixed-bug part: the "Known open issues" table lists bugs that
// have no fix (and so maybe no test) yet.
const fixedPart = text.split(/^## Known open issues/m)[0];
const rows = fixedPart.split("\n").filter((l) => /^\|/.test(l) && !/^\|\s*-/.test(l) && !/^\|\s*(#|Round)\s*\|/.test(l));

test("the checklist has fixed-bug rows to check", () => {
  assert.ok(rows.length >= 20, `only ${rows.length} rows found: did the table format change?`);
});

const problems = [];
let guards = 0, ids = 0;
for (const row of rows) {
  const cells = row.split("|").map((c) => c.trim());
  const guardCell = cells[cells.length - 2] || "";
  const label = cells[1];
  // Each backticked name, and the text after it up to the next backtick or "(".
  const parts = [...guardCell.matchAll(/`([^`]+)`([^`(]*)/g)];
  const named = parts.filter(([, name]) => looksLikeTestFile(name) && (KNOWN_SUITE_WORDS.has(name.replace(/\.mjs$/, "").replace(/\.test$/, "")) || /\.(test|spec)/.test(name) || resolveGuard(name)));
  if (!named.length) { problems.push(`${label}: names no test file as its guard`); continue; }
  for (const [, name, after] of named) {
    const file = resolveGuard(name);
    if (!file) { problems.push(`${label}: guard \`${name}\` does not exist`); continue; }
    guards++;
    const src = fs.readFileSync(file, "utf8");
    for (const [id] of after.matchAll(/\b[A-Z]{1,2}\d+[a-z]?\b/g)) {
      ids++;
      if (!hasTestId(src, id)) problems.push(`${label}: test ${id} not found in ${path.relative(REPO, file)}`);
    }
  }
}

test(`every fixed bug names an existing guard test (${rows.length} rows, ${guards} guard files, ${ids} test IDs)`, () => {
  assert.deepEqual(problems, []);
});

test("self-check: a missing guard file and a missing test ID are reported", () => {
  assert.equal(resolveGuard("no-such-suite"), null);
  assert.ok(resolveGuard("site-sweep"));
  assert.ok(resolveGuard("chat.spec"));
  // The test-name styles the suites use: test("Y5", …) and test("S1 seller …").
  const src = 'await test("Y5", "x"); await test("S1 seller delete", f);';
  for (const id of ["Y5", "S1"]) assert.ok(hasTestId(src, id), id);
  for (const id of ["Y50", "Y99", "S12"]) assert.ok(!hasTestId(src, id), id);
});

// ── the change-impact map (scripts/impact-map.mjs, npm run impact) ──────────
const { IMPACT_RULES, MUST_MAP, matchRules } = await import(pathToFileURL(path.join(REPO, "scripts/impact-map.mjs")).href);
test("impact map: every test it names exists", () => {
  const missing = [];
  for (const r of IMPACT_RULES) {
    for (const w of r.worker) if (!fs.existsSync(path.join(REPO, "tests/worker", `${w}.test.mjs`))) missing.push(`${r.area}: worker suite ${w}`);
    for (const e of r.e2e) if (!fs.existsSync(path.join(REPO, "tests/e2e", `${e}.spec.mjs`))) missing.push(`${r.area}: browser spec ${e}`);
  }
  assert.deepEqual(missing, []);
});
test("impact map: every file (tracked or new) in worker/, shared/, src/, migrations/, scripts/, tests/, .github/ has an impact rule", () => {
  const tracked = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: REPO, encoding: "utf8" }).split("\n").filter((f) => MUST_MAP.some((p) => f.startsWith(p)));
  assert.ok(tracked.length > 100, `only ${tracked.length} files found`);
  assert.deepEqual(tracked.filter((f) => !matchRules(f).length), [], "add a rule for these to scripts/impact-map.mjs");
});

// ── the real import graph (scripts/import-graph.mjs) ─────────────────────────
const { buildGraph, dependents } = await import(pathToFileURL(path.join(REPO, "scripts/import-graph.mjs")).href);
const { computeImpact } = await import(pathToFileURL(path.join(REPO, "scripts/impact.mjs")).href);
const graph = buildGraph(REPO);
test("import graph: every local import in src/, worker/, shared/ resolves to a file (so the impact report misses nothing)", () => {
  assert.ok(graph.files.length > 100, `only ${graph.files.length} files in the graph`);
  assert.deepEqual(graph.unresolved, []);
});
test("impact report follows imports: a shared component reaches every page that uses it, with that page's tests", () => {
  // Self-check on real code: ListingCard is used by the event page, which the
  // hand-written map's "shared components" rule doesn't list.
  assert.ok(dependents(graph, "src/components/ListingCard.jsx").includes("src/pages/events/EventDetail.jsx"));
  const imp = computeImpact(["src/components/ListingCard.jsx"], graph);
  assert.ok([...imp.areas.keys()].includes("Events and info pages"), "the event page's area is included");
  assert.ok(imp.worker.has("events"), "and its Worker suite");
  // Every file reached through imports contributes all of its own rules.
  for (const [dep] of imp.reached) for (const r of matchRules(dep)) for (const e of r.e2e) assert.ok(imp.e2e.has(e), `${dep}: ${e}`);
});

const passed = results.filter(Boolean).length;
console.log(`\n${passed} of ${results.length} regression-registry checks passed.`);
process.exit(passed === results.length ? 0 : 1);
