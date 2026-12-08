// The quality gate: everything that must pass before a change counts as
// verified (CLAUDE.md §5 and §11, docs/ENGINEERING.md). LOCAL ONLY.
//
//   npm run verify            lint → build → Worker tests (+ migration safety,
//                             regression registry, coverage gate) → browser tests
//   npm run verify -- --quick lint → build → Worker tests (no browser tests)
//
// Stops at the first failing step and says which one. Prints a summary with
// the time each step took. CI (.github/workflows/ci.yml) runs the same steps.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const quick = process.argv.includes("--quick");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

const steps = [
  ["Lint", [npm, "run", "lint"]],
  ["Build", [npm, "run", "build"]],
  ["Worker tests + migration safety + coverage gate", [npm, "run", "test:worker"]],
  ...(quick ? [] : [["Browser tests (Playwright)", [npm, "run", "test:e2e"]]]),
];

const done = [];
for (const [name, [cmd, ...args]] of steps) {
  console.log(`\n▶ ${name}`);
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { cwd: REPO, stdio: "inherit", shell: process.platform === "win32" });
  const secs = ((Date.now() - t0) / 1000).toFixed(0);
  done.push([name, r.status === 0, secs]);
  if (r.status !== 0) break;
}

console.log("\n── verify summary ──");
for (const [name, ok, secs] of done) console.log(`  ${ok ? "PASS" : "FAIL"}  ${name} (${secs} s)`);
const skipped = steps.slice(done.length).map(([n]) => n);
if (skipped.length) console.log(`  not run: ${skipped.join(", ")}`);
if (quick) console.log("  (--quick: browser tests not run; the change is NOT fully verified)");
const failed = done.some(([, ok]) => !ok);
console.log(failed ? "\nNOT VERIFIED." : quick ? "\nQuick checks passed." : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
