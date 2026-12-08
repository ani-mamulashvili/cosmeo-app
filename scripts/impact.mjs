// Change-impact report (CLAUDE.md §3, §6): what a change can affect, and
// what to run and look at before calling it done.
//
//   npm run impact                 changes in the working tree (staged, unstaged, new files)
//   npm run impact -- main         everything that differs from main (a branch / PR)
//   npm run impact -- src/x.jsx    specific files
//
// Uses scripts/impact-map.mjs. It lists the minimum; `npm run verify` before
// a commit still runs everything.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { matchRules } from "./impact-map.mjs";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const git = (...a) => execFileSync("git", a, { cwd: REPO, encoding: "utf8" }).split("\n").filter(Boolean);
const args = process.argv.slice(2);

let files;
if (args.length && args.every((a) => fs.existsSync(path.join(REPO, a)))) files = args;
else if (args.length === 1) files = git("diff", "--name-only", `${args[0]}...HEAD`).concat(git("diff", "--name-only", "HEAD"), git("ls-files", "--others", "--exclude-standard"));
else files = git("diff", "--name-only", "HEAD").concat(git("ls-files", "--others", "--exclude-standard"));
files = [...new Set(files.map((f) => f.replace(/\\/g, "/")))].sort();

if (!files.length) { console.log("No changed files."); process.exit(0); }

const areas = new Map(), worker = new Set(), e2e = new Set(), checks = new Set(), unmapped = [];
for (const f of files) {
  const rules = matchRules(f);
  if (!rules.length) { unmapped.push(f); continue; }
  for (const r of rules) {
    if (!areas.has(r.area)) areas.set(r.area, []);
    areas.get(r.area).push(f);
    r.worker.forEach((w) => worker.add(w));
    r.e2e.forEach((e) => e2e.add(e));
    r.check.forEach((c) => checks.add(c));
  }
}

console.log(`${files.length} changed file(s).\n\nAffected areas:`);
for (const [area, fs_] of areas) console.log(`  • ${area}\n      ${fs_.join("\n      ")}`);
if (unmapped.length) console.log(`\nNo impact rule (add one to scripts/impact-map.mjs, or check by hand):\n  ${unmapped.join("\n  ")}`);
console.log("\nFocused tests to run first:");
if (worker.size) console.log(`  node tests/worker/run-all.mjs ${[...worker].join(" ")}`);
if (e2e.size) console.log(`  npx playwright test ${[...e2e].map((e) => `${e}.spec`).join(" ")}`);
if (!worker.size && !e2e.size) console.log("  (none specific)");
console.log("\nLook at by hand:");
for (const c of checks) console.log(`  - ${c}`);
console.log("\nThen the full gate before committing:  npm run verify");
