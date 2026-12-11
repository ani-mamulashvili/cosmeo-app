// The quality gate: everything that must pass before a change counts as
// verified (CLAUDE.md §5 and §11, docs/ENGINEERING.md). LOCAL ONLY.
//
//   npm run verify            protection check → secret scan → lint → build →
//                             Worker tests (+ migration safety, authorization,
//                             regression registry, coverage gate) → browser tests
//   npm run verify -- --quick the same without the browser tests
//
// Stops at the first failing step and says which one. Prints a summary with
// the time each step took. CI (.github/workflows/ci.yml) runs the same steps.
// A full pass records which exact files were checked (.verify-stamp.json,
// scripts/verified-tree.mjs) — but only if nothing changed while it ran.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fingerprint } from "./verified-tree.mjs";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const quick = process.argv.includes("--quick");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const before = fingerprint().fingerprint;

const steps = [
  ["Protection check (no safeguard weakened vs the pushed reference)", [npm, "run", "protection"]],
  ["Secret scan", [npm, "run", "secrets"]],
  ["Lint", [npm, "run", "lint"]],
  ["Build", [npm, "run", "build"]],
  ["Worker tests + migration safety + coverage gate", [npm, "run", "test:worker"]],
  // Informational: unsealed work is normal; the seal is enforced in CI on the
  // way into integration/combine and main (docs/CHANGE_CONTROL.md).
  ["Seal status (enforced in CI on promotion branches)", [npm, "run", "seal", "--", "status"]],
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
if (!failed) {
  if (fingerprint().fingerprint !== before) {
    console.log("\nFiles changed while verify was running: no stamp written. Run it again.");
  } else {
    spawnSync(process.execPath, [path.join(REPO, "scripts/verified-tree.mjs"), "--write", ...(quick ? ["--quick"] : [])], { cwd: REPO, stdio: "inherit" });
  }
}
console.log(failed ? "\nNOT VERIFIED." : quick ? "\nQuick checks passed." : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
