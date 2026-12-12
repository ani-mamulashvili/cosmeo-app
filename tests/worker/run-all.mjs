// Runs every Worker test suite one after another (LOCAL ONLY: local D1/R2 via
// wrangler/miniflare in temporary folders; no Cloudflare account, no network
// except Resend calls, which the suites intercept).
//   npm run test:worker            (builds nothing — run `npm run build` first,
//                                   the runtime smoke test serves dist/)
//   node tests/worker/run-all.mjs auth marketplace
//                                  only the named suites (no coverage gate)
//
// While the suites run, it measures which API endpoints they call and which
// lines of worker/ and shared/ run (tests/worker/coverage/). After a full run
// the coverage gate (tests/worker/coverage/report.mjs --check) must pass too:
// every endpoint tested with at least one successful answer (or listed with a
// reason in coverage/exceptions.json), and line coverage not below the floor
// in coverage/thresholds.json. The report is kept in coverage/worker/.
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { acquireRunLock } from "./coverage/run-lock.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, "..", "..");
const SUITES = [
  "migrations.test.mjs",
  "d1-schema.test.mjs",
  "auth.test.mjs",
  "frontend-lib.test.mjs",
  "frontend-app.test.mjs",
  "authz.test.mjs",
  "leaks.test.mjs",
  "admin-routes.test.mjs",
  "marketplace.test.mjs",
  "messages.test.mjs",
  "payments.test.mjs",
  "events.test.mjs",
  "community.test.mjs",
  "media-cleanup.test.mjs",
  "translations.test.mjs",
  "site-sweep.test.mjs",
  "bug-review.test.mjs",
  "audit-fixes.test.mjs",
  "batch2.test.mjs",
  "bootstrap-admin.test.mjs",
  "regression-registry.test.mjs",
  "protection.test.mjs",
  "seal.test.mjs",
  "seal-history.test.mjs",
  "enforcement-audit.test.mjs",
  "runtime-smoke.test.mjs",
];

// Every *.test.mjs file must be in SUITES: a new suite that is never run
// protects nothing.
const onDisk = fs.readdirSync(HERE).filter((f) => f.endsWith(".test.mjs")).sort();
const missing = onDisk.filter((f) => !SUITES.includes(f));
if (missing.length) {
  console.error(`Not in run-all.mjs SUITES (so never run): ${missing.join(", ")}`);
  process.exit(1);
}

const wanted = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const selected = wanted.length ? SUITES.filter((s) => wanted.some((w) => s === w || s === `${w}.test.mjs`)) : SUITES;
if (wanted.length && selected.length !== wanted.length) {
  console.error(`Unknown suite name in: ${wanted.join(", ")}. Known: ${SUITES.map((s) => s.replace(".test.mjs", "")).join(", ")}`);
  process.exit(1);
}

if (!fs.existsSync(path.join(REPO, "dist", "index.html"))) {
  console.error("dist/ is missing — run `npm run build` first (the runtime smoke test serves it).");
  process.exit(1);
}

const COVERAGE = path.join(REPO, "coverage", "worker");
// One run per folder: taken before anything is deleted (coverage/run-lock.mjs).
try { acquireRunLock(path.join(REPO, "coverage", "worker.lock")); }
catch (e) { console.error(e.message); process.exit(1); }
fs.rmSync(COVERAGE, { recursive: true, force: true });
fs.mkdirSync(COVERAGE, { recursive: true });
const recorder = pathToFileURL(path.join(HERE, "coverage", "route-recorder.mjs")).href;

let failed = 0;
for (const suite of selected) {
  console.log(`\n━━━ ${suite} ━━━`);
  const r = spawnSync(process.execPath, ["--import", recorder, path.join(HERE, suite), REPO], {
    cwd: REPO,
    stdio: "inherit",
    env: {
      ...process.env,
      WRANGLER_SEND_METRICS: "false",
      COSMEO_ROUTE_COVERAGE_DIR: path.join(COVERAGE, "routes"),
      NODE_V8_COVERAGE: path.join(COVERAGE, "v8"),
    },
  });
  if (r.status !== 0) failed++;
}
console.log(`\n${selected.length - failed} of ${selected.length} suites passed.`);

let gate = 0;
if (selected.length === SUITES.length) {
  const r = spawnSync(process.execPath, [path.join(HERE, "coverage", "report.mjs"), COVERAGE, "--check"], { cwd: REPO, stdio: "inherit" });
  gate = r.status;
} else {
  console.log("Only some suites ran: coverage gate skipped (it needs the full run).");
}
// The raw V8 files are large (they include wrangler itself); the summary stays.
fs.rmSync(path.join(COVERAGE, "v8"), { recursive: true, force: true });
process.exit(failed || gate ? 1 : 0);
