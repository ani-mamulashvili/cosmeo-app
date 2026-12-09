// Change-impact report (CLAUDE.md §3, §6): what a change can affect, and
// what to run and look at before calling it done.
//
//   npm run impact                 changes in the working tree (staged, unstaged, new files)
//   npm run impact -- main         everything that differs from main (a branch / PR)
//   npm run impact -- src/x.jsx    specific files
//
// Two sources, combined:
//   1. scripts/impact-map.mjs: the feature area each file belongs to, and that
//      area's tests and manual checks;
//   2. scripts/import-graph.mjs: the real imports. A changed file also affects
//      every file that imports it, directly or through others (e.g.
//      ListingCard → the catalog, home, member, wishlist AND event pages), so
//      those files' areas and tests are added too.
// It lists the minimum; `npm run verify` before a commit still runs everything.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { matchRules } from "./impact-map.mjs";
import { buildGraph, dependents } from "./import-graph.mjs";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export function computeImpact(files, graph = buildGraph(REPO)) {
  const areas = new Map(), worker = new Set(), e2e = new Set(), checks = new Set(), unmapped = [], reached = new Map();
  const addRules = (f, via) => {
    const rules = matchRules(f);
    if (!rules.length) { if (!via) unmapped.push(f); return; }
    for (const r of rules) {
      if (!areas.has(r.area)) areas.set(r.area, new Set());
      areas.get(r.area).add(via ? `${f} (imports ${via})` : f);
      r.worker.forEach((w) => worker.add(w));
      r.e2e.forEach((e) => e2e.add(e));
      r.check.forEach((c) => checks.add(c));
    }
  };
  for (const f of files) addRules(f);
  for (const f of files) {
    for (const d of dependents(graph, f)) {
      if (files.includes(d) || reached.has(d)) continue;
      reached.set(d, f);
      addRules(d, f);
    }
  }
  return { areas, worker, e2e, checks, unmapped, reached };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const git = (...a) => execFileSync("git", a, { cwd: REPO, encoding: "utf8" }).split("\n").filter(Boolean);
  const args = process.argv.slice(2);
  let files;
  if (args.length && args.every((a) => fs.existsSync(path.join(REPO, a)))) files = args;
  else if (args.length === 1) files = git("diff", "--name-only", `${args[0]}...HEAD`).concat(git("diff", "--name-only", "HEAD"), git("ls-files", "--others", "--exclude-standard"));
  else files = git("diff", "--name-only", "HEAD").concat(git("ls-files", "--others", "--exclude-standard"));
  files = [...new Set(files.map((f) => f.replace(/\\/g, "/")))].sort();
  if (!files.length) { console.log("No changed files."); process.exit(0); }

  const { areas, worker, e2e, checks, unmapped, reached } = computeImpact(files);
  console.log(`${files.length} changed file(s); ${reached.size} more file(s) reached through imports.\n\nAffected areas:`);
  for (const [area, fs_] of areas) console.log(`  • ${area}\n      ${[...fs_].join("\n      ")}`);
  if (unmapped.length) console.log(`\nNo impact rule (add one to scripts/impact-map.mjs, or check by hand):\n  ${unmapped.join("\n  ")}`);
  console.log("\nFocused tests to run first:");
  if (worker.size) console.log(`  node tests/worker/run-all.mjs ${[...worker].join(" ")}`);
  if (e2e.size) console.log(`  npx playwright test ${[...e2e].map((e) => `${e}.spec`).join(" ")}`);
  if (!worker.size && !e2e.size) console.log("  (none specific)");
  console.log("\nLook at by hand:");
  for (const c of checks) console.log(`  - ${c}`);
  console.log("\nThen the full gate before committing:  npm run verify");
}
