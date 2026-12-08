// Dependency security gate (CI and `npm run audit`).
//
// Runs `npm audit --omit=dev --json` (the packages that ship to the live
// site; this asks the npm registry, like `npm install` does) and fails when a
// HIGH or CRITICAL advisory is not accepted in docs/security/audit-allowlist.json.
// An accepted advisory needs a reason and an expiry date; after that date it
// fails again, so an accepted risk can't be forgotten. Allowlist entries that
// no longer match anything also fail (remove them).
// Development-only tools (wrangler, vite, eslint, …) are reported, not gated:
// they never run on the live site. Their list is printed for the reviewer.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const audit = (args) => {
  const r = spawnSync(npm, ["audit", "--json", ...args], { cwd: REPO, encoding: "utf8", shell: process.platform === "win32" });
  try { return JSON.parse(r.stdout); } catch { console.error("npm audit gave no JSON (offline?):\n" + (r.stderr || r.stdout).slice(0, 800)); process.exit(2); }
};
const advisories = (report) => {
  const out = [];
  for (const [pkg, v] of Object.entries(report.vulnerabilities || {})) {
    for (const via of v.via) if (typeof via === "object") out.push({ pkg, severity: via.severity, id: (via.url || "").split("/").pop(), title: via.title });
  }
  return out;
};

const allowlist = JSON.parse(fs.readFileSync(path.join(REPO, "docs/security/audit-allowlist.json"), "utf8")).accepted;
const today = new Date().toISOString().slice(0, 10);
const prod = advisories(audit(["--omit=dev"]));
const all = advisories(audit([]));

const problems = [];
const gated = prod.filter((a) => a.severity === "high" || a.severity === "critical");
for (const a of gated) {
  const ok = allowlist.find((x) => x.advisory === a.id && x.package === a.pkg);
  if (!ok) problems.push(`${a.severity.toUpperCase()} ${a.pkg} ${a.id}: ${a.title} (not accepted)`);
  else if (!ok.reason || ok.reason.length < 20) problems.push(`${a.pkg} ${a.id}: the allowlist entry needs a real reason`);
  else if (!(ok.expires >= today)) problems.push(`${a.pkg} ${a.id}: accepted until ${ok.expires}, which has passed. Fix it or decide again.`);
  else console.log(`accepted until ${ok.expires}: ${a.severity} ${a.pkg} ${a.id} (${a.title})`);
}
for (const x of allowlist) {
  if (!gated.some((a) => a.id === x.advisory && a.pkg === x.package)) problems.push(`allowlist entry ${x.package} ${x.advisory} no longer matches an advisory: remove it`);
}

const devOnly = all.filter((a) => !prod.some((p) => p.id === a.id && p.pkg === a.pkg));
console.log(`\nProduction dependencies: ${prod.length} advisories (${gated.length} high/critical).`);
console.log(`Development-only tools: ${devOnly.length} advisories (reported, not gated):`);
for (const a of devOnly) console.log(`  ${a.severity.padEnd(8)} ${a.pkg.padEnd(24)} ${a.id} ${a.title}`);

if (problems.length) {
  console.log(`\nDEPENDENCY GATE FAILED (${problems.length}):`);
  for (const p of problems) console.log("  - " + p);
  process.exit(1);
}
console.log("\nDependency gate passed.");
