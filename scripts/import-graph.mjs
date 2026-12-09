// Import graph of the app code (P1.4): which file imports which, in src/,
// worker/ and shared/. Used by scripts/impact.mjs (a change reaches every file
// that imports it, directly or through others) and checked by
// tests/worker/regression-registry.test.mjs (every local import resolves).
//
// Static imports, re-exports and dynamic import("…") with a literal path are
// read. Package imports (react, hono, …) are not part of the graph.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOTS = ["src/", "worker/", "shared/"];
const EXT = ["", ".js", ".jsx", ".mjs", "/index.js", "/index.jsx", "/index.mjs"];
const IMPORT_RE = /(?:^|[;\s])(?:import|export)\s[^'"`;]*?from\s*["']([^"']+)["']|(?:^|[;\s])import\s*["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/g;

export function buildGraph(repo = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")) {
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: repo, encoding: "utf8" })
    .split("\n").filter((f) => ROOTS.some((r) => f.startsWith(r)) && /\.(m?js|jsx)$/.test(f) && fs.existsSync(path.join(repo, f)));
  const set = new Set(files);
  const imports = new Map(), importers = new Map(), unresolved = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(repo, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const out = new Set();
    for (const m of src.matchAll(IMPORT_RE)) {
      const spec = m[1] || m[2] || m[3];
      let base;
      if (spec.startsWith("@/")) base = "src/" + spec.slice(2);
      else if (spec.startsWith(".")) base = path.posix.normalize(path.posix.join(path.posix.dirname(f), spec));
      else continue; // a package
      const hit = EXT.map((e) => base + e).find((p) => set.has(p));
      if (hit) out.add(hit);
      else if (!EXT.some((e) => fs.existsSync(path.join(repo, base + e)) && fs.statSync(path.join(repo, base + e)).isFile())) unresolved.push(`${f} → ${spec}`);
    }
    imports.set(f, out);
    for (const t of out) { if (!importers.has(t)) importers.set(t, new Set()); importers.get(t).add(f); }
  }
  return { files, imports, importers, unresolved };
}

// Entry and router files import (almost) everything; a change to one page
// doesn't change how the router treats the others, so the search stops there.
// Changes to these files themselves are covered by their own impact rules.
export const AGGREGATORS = new Set(["src/main.jsx", "src/App.jsx", "worker/index.js", "worker/app.js"]);

// Every file that depends on `file`, directly or through other files.
export function dependents(graph, file) {
  const seen = new Set(), todo = [file];
  while (todo.length) {
    for (const p of graph.importers.get(todo.pop()) || []) {
      if (seen.has(p) || AGGREGATORS.has(p)) continue;
      seen.add(p); todo.push(p);
    }
  }
  return [...seen].sort();
}
