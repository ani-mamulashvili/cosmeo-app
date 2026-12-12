// Protection inventory: reads a copy of the repository (a folder) and lists
// every safeguard it contains, as comparable facts. Used by check.mjs to
// compare the current tree with a trusted reference (a pushed commit).
//
// Nothing here is hand-maintained: the facts are extracted from the files
// that implement the safeguards, so deleting or loosening one changes them.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";

// Resolved from the repository being checked (process.cwd()), so a copy of
// this file run from a temporary folder (the trusted reference) still works.
const require = createRequire(path.join(process.cwd(), "package.json"));
const ACCESS_ORDER = { PUBLIC: 0, SESSION: 1, FULL: 2, ADMIN: 3 };
const sha = (s) => crypto.createHash("sha256").update(s.replace(/\r\n/g, "\n")).digest("hex").slice(0, 16);

// Remove comments so commented-out tests and assertions don't count.
export function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
}
// Normalise a test title: template parts (${…}) become *, spaces collapsed.
const norm = (s) => s.replace(/\$\{[^}]*\}/g, "*").replace(/\s+/g, " ").trim();

export function testNames(src) {
  const out = [];
  for (const m of stripComments(src).matchAll(/\btest(?:\.describe)?\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*?)\1/g)) out.push(norm(m[2]));
  return out;
}
// Assertions per test: the text from one test( to the next belongs to the
// first; text before the first test is "(setup)". Removing an assertion from
// one test can't be hidden by adding one to another.
export function perTest(src, counter) {
  const code = stripComments(src);
  const starts = [...code.matchAll(/\btest(?:\.describe)?\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*?)\1/g)];
  const out = {};
  const add = (name, text) => { out[name] = (out[name] || 0) + counter(text); };
  add("(setup)", code.slice(0, starts[0]?.index ?? code.length));
  starts.forEach((m, i) => add(norm(m[2]), code.slice(m.index, starts[i + 1]?.index ?? code.length)));
  return out;
}
export const countAsserts = (src) => (stripComments(src).match(/\bassert(?:\.\w+)?\s*\(/g) || []).length;
export const countExpects = (src) => (stripComments(src).match(/\bexpect(?:\.soft|\.poll)?\s*\(/g) || []).length;
export const countSkips = (src) => (stripComments(src).match(/\b(?:test|describe)(?:\.describe)?\.(?:skip|fixme|only)\s*\(/g) || []).length;

// Symbolic links are refused, never followed. The trusted pull-request check
// (.github/workflows/trusted-checks.yml) reads an UNTRUSTED tree: a link there
// could point at files outside it (e.g. a git config holding a token) and
// get their lines printed. Any path that resolves somewhere else than where
// it is in the tree stops the check, without reading or printing the target.
export class LinkRefused extends Error {}
const SKIP_DIRS = ["node_modules", ".git", "dist", "coverage", ".wrangler", "test-results", "playwright-report", ".auth"];
export function readSource(dir) {
  const rootReal = fs.realpathSync(dir);
  const same = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
  const guard = (p) => {
    const full = path.join(dir, p);
    let real;
    try { real = fs.realpathSync(full); } catch { return false; } // missing
    if (!same(real, path.join(rootReal, p))) throw new LinkRefused(`symbolic link (or junction) in the checked tree: ${p}: refused, not followed`);
    return true;
  };
  // Line endings normalised to LF: the patterns below expect "\n", and a
  // Windows checkout (core.autocrlf) has CRLF. Without this the impact-map
  // rules were not read at all on CRLF files, so weakening one went unreported
  // (tests/worker/protection.test.mjs P6).
  const read = (p) => (guard(p) ? fs.readFileSync(path.join(dir, p), "utf8").replace(/\r\n/g, "\n") : null);
  const list = (sub) => { try { if (!guard(sub)) return []; return fs.readdirSync(path.join(dir, sub)).sort(); } catch (e) { if (e instanceof LinkRefused) throw e; return []; } };
  const walk = (sub, out = []) => {
    for (const e of list(sub)) {
      const p = `${sub}/${e}`;
      let st; try { st = fs.lstatSync(path.join(dir, p)); } catch { continue; }
      if (SKIP_DIRS.includes(e)) continue;
      if (st.isSymbolicLink()) throw new LinkRefused(`symbolic link (or junction) in the checked tree: ${p}: refused, not followed`);
      if (st.isDirectory()) walk(p, out);
      else out.push(p);
    }
    return out;
  };
  return { read, list, walk };
}

// The facts. Each value is either a number, a string, or a set (array) whose
// members can be compared.
export function inventory(dir) {
  const { read, list, walk } = readSource(dir);
  const inv = {};
  const fact = (key, value) => { inv[key] = value; };

  // ── Worker suites and their tests ──
  const runAll = read("tests/worker/run-all.mjs") || "";
  const suites = [...(runAll.match(/const SUITES = \[([\s\S]*?)\]/)?.[1] || "").matchAll(/"([\w.-]+\.test\.mjs)"/g)].map((m) => m[1]);
  fact("worker.suites", suites);
  fact("worker.unregistered-check", /Not in run-all\.mjs SUITES/.test(runAll) ? "on" : "off");
  fact("worker.coverage-gate-call", /report\.mjs"\), COVERAGE, "--check"/.test(runAll) ? "on" : "off");
  for (const f of list("tests/worker").filter((f) => f.endsWith(".test.mjs"))) {
    const src = read(`tests/worker/${f}`);
    fact(`worker.tests:${f}`, testNames(src));
    for (const [t, n] of Object.entries(perTest(src, countAsserts))) fact(`worker.asserts:${f}::${t}`, n);
  }

  // Pinned tests: every existing test body (and each file's setup part) in
  // the Worker suites and the browser specs. Counting assertions can't see a
  // loosened one (assert.equal → assert.ok, an expected 400 changed to 200,
  // a helper's condition relaxed), so the lines themselves are kept:
  // a change that only ADDS lines is free; removing or editing an existing
  // line needs a recorded reason. New tests are always free.
  const pin = (prefix, f, src) => {
    const code = stripComments(src);
    const lines = (s) => s.split("\n").map((l) => l.trim()).filter(Boolean);
    const starts = [...code.matchAll(/\btest(?:\.describe)?\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*?)\1/g)];
    fact(`pinned:${prefix}${f}::(setup)`, lines(code.slice(0, starts[0]?.index ?? code.length)));
    starts.forEach((m, i) => fact(`pinned:${prefix}${f}::${norm(m[2])}`, lines(code.slice(m.index, starts[i + 1]?.index ?? code.length))));
  };
  for (const f of list("tests/worker").filter((f) => f.endsWith(".test.mjs"))) pin("", f, read(`tests/worker/${f}`));
  for (const f of list("tests/e2e").filter((f) => f.endsWith(".spec.mjs"))) pin("e2e/", f, read(`tests/e2e/${f}`));

  // ── Browser specs ──
  for (const f of list("tests/e2e").filter((f) => f.endsWith(".spec.mjs"))) {
    const src = read(`tests/e2e/${f}`);
    fact(`e2e.tests:${f}`, testNames(src));
    for (const [t, n] of Object.entries(perTest(src, countExpects))) fact(`e2e.expects:${f}::${t}`, n);
    fact(`e2e.skips:${f}`, countSkips(src));
    fact(`e2e.allowed-console-errors:${f}`, (stripComments(src).match(/allowConsoleErrors\s*\(/g) || []).length);
  }
  const helpers = read("tests/e2e/helpers.mjs") || "";
  fact("e2e.console-error-trap", /page\.on\("pageerror"/.test(helpers) && /no unexpected errors in the browser console/.test(helpers) ? "on" : "off");
  const pw = read("playwright.config.js") || "";
  fact("e2e.retries", Number(pw.match(/retries:\s*(\d+)/)?.[1] ?? 99));
  fact("e2e.forbidOnly", /forbidOnly:\s*inCI/.test(pw) ? "on" : "off");
  fact("e2e.projects", [...pw.matchAll(/name:\s*"(\w+)"/g)].map((m) => m[1]));

  // ── Coverage gate ──
  const thr = JSON.parse(read("tests/worker/coverage/thresholds.json") || "{}");
  fact("coverage.minLinePct", Number(thr.minLinePct ?? 0));
  if (thr.frontendMinLinePct !== undefined) fact("coverage.frontendMinLinePct", Number(thr.frontendMinLinePct));
  // Frontend scope: dropping a measured module, or excusing another src/lib
  // file from measurement, lowers what the frontend number covers.
  const fscope = read("tests/worker/coverage/frontend-scope.json");
  if (fscope) {
    const s = JSON.parse(fscope);
    fact("coverage.frontend-measured", s.measured);
    fact("coverage.frontend-not-measured", Object.keys(s.notMeasured));
  }
  // API response contract (Phase 2): read as TEXT, never imported (this
  // checker must not run code from the change it judges). Removing a
  // contracted route or a field declaration, or loosening a type (e.g.
  // "number" → "number|null"), is weaker; so is excusing another read.
  const contract = read("tests/worker/api-contract.mjs");
  if (contract) {
    const code = stripComments(contract);
    fact("contract.routes", [...code.matchAll(/route:\s*"((?:GET|POST|PUT|PATCH|DELETE) [^"]+)"/g)].map((m) => m[1]));
    fact("contract.fields", [...code.matchAll(/\b([a-z_]+):\s*"((?:number|string|boolean|array|object|null)(?:\|(?:number|string|boolean|array|object|null))*)"/g)].map((m) => `${m[1]}:${m[2]}`));
    const nc = code.match(/NOT_CONTRACTED\s*=\s*\{([\s\S]*?)\};/);
    fact("contract.not-contracted", nc ? [...nc[1].matchAll(/"((?:GET|POST|PUT|PATCH|DELETE) [^"]+)":/g)].map((m) => m[1]) : []);
  }
  const exc = JSON.parse(read("tests/worker/coverage/exceptions.json") || '{"endpoints":[]}');
  fact("coverage.exceptions", exc.endpoints.map((e) => e.endpoint));

  // ── Authorization expectations ──
  const authz = stripComments(read("tests/worker/authz.test.mjs") || "");
  for (const m of authz.matchAll(/"((?:GET|POST|PUT|PATCH|DELETE) [^"]+)":\s*(PUBLIC|SESSION|FULL|ADMIN)\b/g)) fact(`authz.access:${m[1]}`, m[2]);
  fact("authz.admin-prefix-rule", /startsWith\("\/api\/admin\/"\)\s*\?\s*ADMIN/.test(authz) ? "on" : "off");
  fact("authz.unknown-endpoint-check", /add these to ACCESS/.test(authz) ? "on" : "off");

  // ── Regression checklist (fixed-bug rows and their guards) ──
  const checklist = (read("docs/REGRESSION_CHECKLIST.md") || "").split(/^## Known open issues/m)[0];
  for (const row of checklist.split("\n").filter((l) => /^\|/.test(l) && !/^\|\s*-/.test(l) && !/^\|\s*(#|Round)\s*\|/.test(l))) {
    const cells = row.split("|").map((c) => c.trim());
    const guards = [...(cells[cells.length - 2] || "").matchAll(/`([^`]+)`([^`(]*)/g)].map((m) => `${m[1]}${[...m[2].matchAll(/\b[A-Z]{1,2}\d+[a-z]?\b/g)].map((x) => " " + x[0]).join("")}`);
    fact(`registry.row:${cells[1]}`, guards);
  }

  // ── Migration lock ──
  // Only when the lock exists: a tree without it has no such safeguard (so
  // introducing it is new, not "added reviewed files"); deleting it later
  // removes these facts, which is reported.
  const lockSrc = read("tests/worker/fixtures/migrations.lock.json");
  if (lockSrc) {
    const lock = JSON.parse(lockSrc);
    for (const [f, h] of Object.entries(lock.files)) fact(`migrations.lock:${f}`, h);
    fact("migrations.reviewedDataChanges", lock.reviewedDataChanges || []);
  }
  fact("migrations.files", list("migrations").filter((f) => f.endsWith(".sql")));

  // ── Change-impact map: what each rule makes you run ──
  const map = read("scripts/impact-map.mjs") || "";
  for (const m of map.matchAll(/\{\s*area:\s*"([^"]+)"[\s\S]*?paths:\s*\[([^\]]*)\]([\s\S]*?)\},\n/g)) {
    const paths = [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    fact(`impact.paths:${m[1]}`, paths);
    const w = m[3].match(/worker:\s*(ALL_WORKER|\[[^\]]*\])/)?.[1] || "[]";
    const e = m[3].match(/e2e:\s*(ALL_E2E|\[[^\]]*\])/)?.[1] || "[]";
    fact(`impact.worker:${m[1]}`, w === "ALL_WORKER" ? ["*all*"] : [...w.matchAll(/"([^"]+)"/g)].map((x) => x[1]));
    fact(`impact.e2e:${m[1]}`, e === "ALL_E2E" ? ["*all*"] : [...e.matchAll(/"([^"]+)"/g)].map((x) => x[1]));
  }

  // ── CI workflows ──
  // Every step is fingerprinted as a whole (script, inputs such as
  // fetch-depth or persist-credentials, environment, condition), so changing
  // HOW a gate runs (e.g. which commit the protection step compares with)
  // needs a recorded reason, not only removing a command. Job-level settings
  // (needs, if, continue-on-error) are fingerprinted too.
  const stepFacts = (file, wf) => {
    for (const [id, j] of Object.entries(wf.jobs || {})) {
      const { steps, ...jobSettings } = j;
      fact(`ci.job:${file}/${id}`, sha(JSON.stringify(jobSettings)));
      (steps || []).forEach((s, i) => fact(`ci.step:${file}/${id}/${s.name || s.uses || `#${i + 1}`}`, sha(JSON.stringify(s))));
    }
  };
  const yml = read(".github/workflows/ci.yml");
  if (yml) {
    let wf;
    try { wf = require("js-yaml").load(yml); } catch (e) { throw new Error("cannot parse .github/workflows/ci.yml: " + e.message); }
    const on = wf.on ?? wf.true; // YAML 1.1 reads a bare `on:` key as true
    fact("ci.triggers", Object.keys(on || {}));
    fact("ci.jobs", Object.keys(wf.jobs || {}));
    const result = Object.entries(wf.jobs || {}).find(([, j]) => j.name === "CI result");
    fact("ci.result.needs", result ? [].concat(result[1].needs || []) : []);
    fact("ci.result.script", result ? sha(JSON.stringify(result[1].steps || [])) : "none");
    fact("ci.result.always", result && /always\(\)/.test(String(result[1].if)) ? "on" : "off");
    // Commands that run on EVERY push and pull request: in a job without an
    // `if:` and a step without an `if:` (or only always()). Removing one, or
    // putting a condition on it, takes it out of this set: a weakening.
    // Scheduled-only extras (with a condition) are simply not in the set.
    const cmds = [];
    let contErr = 0;
    for (const [id, j] of Object.entries(wf.jobs || {})) {
      if (j["continue-on-error"]) contErr++;
      const jobAlways = !j.if || /^\s*always\(\)\s*$/.test(String(j.if));
      for (const s of j.steps || []) {
        if (s["continue-on-error"]) contErr++;
        const stepAlways = !s.if || /^\s*always\(\)\s*$/.test(String(s.if));
        if (s.run && jobAlways && stepAlways) for (const line of String(s.run).split("\n").map((l) => l.trim()).filter((l) => /^(npm|npx|node) /.test(l))) cmds.push(`${id}: ${line}`);
      }
    }
    fact("ci.commands", cmds);
    fact("ci.continue-on-error", contErr);
    stepFacts("ci.yml", wf);
  }

  // The trusted pull-request checker (Phase 6.2: workflow_run from the default
  // branch, running the base branch's checker; it was protection.yml on
  // pull_request_target before GitHub blocked that event in public repositories).
  const trustedFile = read(".github/workflows/trusted-checks.yml") !== null ? "trusted-checks.yml" : "protection.yml";
  const trusted = read(`.github/workflows/${trustedFile}`) || "";
  const trustedOn = trustedFile === "trusted-checks.yml"
    ? /workflow_run:/.test(trusted) && /check\.mjs --base-dir \. --current-dir \.\.\/pr/.test(trusted) && /base_sha/.test(trusted) && /trusted-checks\.mjs lint/.test(trusted)
    : /pull_request_target:/.test(trusted) && /check\.mjs --base-dir \. --current-dir \.\.\/pr/.test(trusted) && /base\.sha/.test(trusted);
  fact("ci.trusted-checker", trustedOn ? "on" : "off");
  if (trusted) {
    try { stepFacts(trustedFile, require("js-yaml").load(trusted)); } catch (e) { throw new Error(`cannot parse .github/workflows/${trustedFile}: ` + e.message); }
  }

  // ── The local gate (npm run verify) and the npm scripts it relies on ──
  const verify = read("scripts/verify.mjs") || "";
  fact("verify.steps", [...verify.matchAll(/\[npm, "run", "([\w:-]+)"/g)].map((m) => m[1]));
  const pkg = JSON.parse(read("package.json") || "{}");
  for (const s of ["lint", "build", "test:worker", "test:e2e", "verify", "audit", "test:migrations", "secrets", "impact"]) {
    if (pkg.scripts?.[s]) fact(`npm.script:${s}`, pkg.scripts[s]);
  }

  // ── Dependency gate ──
  const allow = JSON.parse(read("docs/security/audit-allowlist.json") || '{"accepted":[]}');
  for (const a of allow.accepted) fact(`audit.accepted:${a.package} ${a.advisory}`, a.expires);

  // ── Lint escapes ──
  // Real ESLint directives only: a comment line that starts with the
  // disable directive, or a trailing disable-line comment. Only in the files
  // ESLint checks (its own `ignores` list is honoured).
  const lintIgnores = [...((read("eslint.config.js") || "").match(/ignores:\s*\[([^\]]*)\]/)?.[1] || "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  let disables = 0;
  for (const top of ["src", "worker", "shared", "scripts", "tests"]) {
    for (const f of walk(top)) {
      if (!/\.(m?js|jsx)$/.test(f) || lintIgnores.some((p) => f.startsWith(p))) continue;
      disables += ((read(f) || "").match(/^\s*(?:\/\/|\/\*)\s*eslint-disable|\/\/\s*eslint-disable-line/gm) || []).length;
    }
  }
  fact("lint.eslint-disable-comments", disables);

  // ── Code of the gates themselves (any change needs a recorded reason) ──
  const tooling = {
    "tests/worker/run-all.mjs": (s) => s.replace(/const SUITES = \[[\s\S]*?\]/, ""),
    "tests/worker/coverage/report.mjs": null,
    "tests/worker/coverage/route-recorder.mjs": null,
    "tests/worker/coverage/run-lock.mjs": null,
    // The contract's CHECKING code (contractProblems, frontendReads,
    // bareRoute). Its declarations are tracked field by field above, so they
    // are cut off here: adding a field is not a tooling change, but weakening
    // the code that enforces them is (protection.test.mjs P12). If the marker
    // is ever renamed, the whole file is hashed (stricter, never looser).
    "tests/worker/api-contract.mjs": (s) => { const i = s.indexOf("export function contractProblems"); return i < 0 ? s : s.slice(i); },
    "tests/worker/regression-registry.test.mjs": null,
    "tests/e2e/helpers.mjs": null,
    "scripts/audit-check.mjs": null,
    "scripts/verify.mjs": null,
    "scripts/secret-scan.mjs": null,
    "eslint.config.js": null,
    "tests/protection/inventory.mjs": null,
    "tests/protection/check.mjs": null,
    "tests/faults/fault-check.mjs": null,
    "tests/faults/copy-git.mjs": null,
    // Change control (Phase 6): the seal verifier and the owner's trust root.
    "scripts/seal.mjs": null,
    "scripts/trusted-checks.mjs": null,
    "trust/allowed_signers.json": null,
  };
  for (const [f, cut] of Object.entries(tooling)) {
    const src = read(f);
    if (src !== null) fact(`tooling:${f}`, sha(cut ? cut(src) : src));
  }

  // ── Fault-injection list (P1.2): removing a fault lowers what is re-proven ──
  const faults = read("tests/faults/faults.mjs");
  if (faults) fact("faults.ids", [...faults.matchAll(/\bid:\s*"([\w-]+)"/g)].map((m) => m[1]));
  // Faults allowed not to be caught (knownEscape) or not run on some
  // platforms (onlyOn): adding one lowers what is re-proven, so it is a
  // weakening that needs a recorded reason (found on PR #5, 12 Dec 2026).
  if (faults) fact("faults.exceptions", faultExceptions(faults));

  // ── Secret-scan allowlist ──
  const sec = read("tests/protection/secret-allowlist.json");
  if (sec) fact("secrets.allowlist", JSON.parse(sec).allowed.map((a) => `${a.file} ${a.sha256 || a.why}`));

  // ── Protection change log (append-only) ──
  const log = JSON.parse(read("tests/protection/changes.json") || '{"entries":[]}');
  fact("protection.log", log.entries.map((e) => JSON.stringify(e)));

  return inv;
}

// A line added to an existing test that could keep its checks from running.
export const RISKY_ADDED_LINE = new RegExp([
  String.raw`^[\s})]*(?:if|else|return|try|catch|finally|throw|while|for|do|switch|case|default|break|continue)\b`,
  String.raw`\bprocess\.exit\b`,
  String.raw`=>\s*\{?\s*$`, // a function wrapper, with a block or an expression body on the next line
  String.raw`\bfunction\b[^(]*\([^)]*\)\s*\{?\s*$`,
  String.raw`(?:&&|\|\||\?\?|\?)\s*$`, // the next line (an assertion) becomes a short-circuited operand
  String.raw`\\\s*$`, // string continuation: the next line becomes text
  String.raw`^[^\x60]*\x60(?:[^\x60]*\x60[^\x60]*\x60)*[^\x60]*$`, // an odd number of backticks: opens a template string
  String.raw`^(?:const|let|var|function|class)\s+(?:assert|expect|test)\b`,
  String.raw`^(?:assert|expect|test)\s*=`,
  String.raw`^import\b.*\b(?:assert|expect|test)\b.*from\s+["'](?!node:assert\/strict["']|@playwright\/test["']|\.\/helpers\.mjs["'])`,
].join("|"));

// Every exception marked on a fault in tests/faults/faults.mjs, as
// "<id> knownEscape" or "<id> onlyOn <platform>". A fault starts at
// `{ id: "…"` and runs to the next one; a marker that isn't a plain string
// (e.g. a variable) is still recorded, as "?".
export function faultExceptions(text) {
  const starts = [...text.matchAll(/\{\s*id:\s*"([\w-]+)"/g)];
  const out = [];
  starts.forEach((m, i) => {
    const body = text.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : text.length);
    for (const e of body.matchAll(/\b(knownEscape|onlyOn)\s*:\s*(?:"([^"]*)")?/g)) {
      out.push(e[1] === "onlyOn" ? `${m[1]} onlyOn ${e[2] ?? "?"}` : `${m[1]} knownEscape`);
    }
  });
  return out;
}

// What counts as weaker, per fact. Returns a list of { key, what } for every
// weakening from `base` to `cur`, and { key, what } for strengthenings.
export function compare(base, cur) {
  const weaker = [], stronger = [];
  const W = (key, what) => weaker.push({ key: `${key} :: ${what}`, what });
  const S = (key, what) => stronger.push(`${key} :: ${what}`);
  const setDiff = (a = [], b = []) => {
    const count = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
    const ca = count(a), cb = count(b);
    return { removed: [...ca].filter(([x, n]) => (cb.get(x) || 0) < n).map(([x]) => x), added: [...cb].filter(([x, n]) => (ca.get(x) || 0) < n).map(([x]) => x) };
  };
  // Line counts of a whole pinned file (all its segments), cached per tree.
  const cache = new Map();
  const fileLines = (inv, file) => {
    const id = `${inv === base ? "b" : "c"}:${file}`;
    if (!cache.has(id)) {
      const m = new Map();
      for (const [k, v] of Object.entries(inv)) if (k.startsWith(`pinned:${file}::`)) for (const l of v) m.set(l, (m.get(l) || 0) + 1);
      cache.set(id, m);
    }
    return cache.get(id);
  };
  const keys = new Set([...Object.keys(base), ...Object.keys(cur)]);
  for (const key of [...keys].sort()) {
    const b = base[key], c = cur[key];
    const kind = key.split(":")[0];
    // A newly accepted vulnerability is a weakening, not an addition.
    if (b === undefined && kind === "audit.accepted") { W(key, "new accepted risk"); continue; }
    if (b === undefined) { S(key, "new"); continue; }

    // Increase = weaker
    if (["e2e.skips", "e2e.allowed-console-errors", "lint.eslint-disable-comments", "ci.continue-on-error", "e2e.retries"].includes(kind)) {
      if ((c ?? 0) > b) W(key, `went up from ${b} to ${c ?? 0}`); else if ((c ?? 0) < b) S(key, `went down to ${c}`);
      continue;
    }
    // Sets where an addition is weaker
    if (["coverage.exceptions", "coverage.frontend-not-measured", "contract.not-contracted", "migrations.reviewedDataChanges", "secrets.allowlist", "faults.exceptions"].includes(kind)) {
      const { added, removed } = setDiff(b, c || []);
      for (const x of added) W(key, `added "${x}"`);
      for (const x of removed) S(key, `removed "${x}"`);
      continue;
    }
    // Append-only log
    if (kind === "protection.log") {
      const { removed } = setDiff(b, c || []);
      for (const x of removed) W(key, `entry removed or edited: ${x.slice(0, 100)}`);
      continue;
    }
    if (kind === "audit.accepted") {
      if (c === undefined) S(key, "accepted risk removed");
      else if (c > b) W(key, `acceptance extended from ${b} to ${c}`);
      continue;
    }
    if (c === undefined) { W(key, "removed"); continue; }
    if (kind === "pinned") {
      const { added } = setDiff(b, c);
      // A line that left this test but is still in the same file as often as
      // before only MOVED (e.g. a file's closing lines pass to a test added
      // after the last one): not a removal.
      const file = key.slice("pinned:".length, key.indexOf("::"));
      const removed = setDiff(b, c).removed.filter((l) => (fileLines(cur, file).get(l) || 0) < (fileLines(base, file).get(l) || 0));
      if (removed.length) weaker.push({ key: `${key} :: lines removed or edited`, what: "lines removed or edited", detail: removed.slice(0, 6).map((l) => `- ${l.slice(0, 140)}`).concat(added.slice(0, 6).map((l) => `+ ${l.slice(0, 140)}`)) });
      // Adding lines is free only when they can't stop existing checks from
      // running: `if (false)`, an early `return`, a `try { … } catch {}`, a
      // function wrapper that is never called, or redefining assert/expect/
      // test would all disable assertions without removing a line.
      // An EDITED line (e.g. a test's title line, or an existing for-loop
      // header) appears as removed + added; it is already reported, with both
      // versions, under "lines removed or edited". Only risky lines that
      // replace nothing of the same kind count here.
      const lead = (l) => (l.match(/^[\s})]*([A-Za-z_$][\w$.]*)/) || [])[1] || l.slice(0, 8);
      const pool = removed.map(lead);
      const risky = added.filter((l) => {
        if (!RISKY_ADDED_LINE.test(l)) return false;
        const i = pool.indexOf(lead(l));
        if (i >= 0) { pool.splice(i, 1); return false; }
        return true;
      });
      if (risky.length) weaker.push({ key: `${key} :: control flow added`, what: "control flow added", detail: risky.slice(0, 6).map((l) => `+ ${l.slice(0, 140)}`) });
      if (!removed.length && !risky.length && added.length) S(key, `${added.length} line(s) added`);
      continue;
    }
    if (kind === "authz.access") {
      if (ACCESS_ORDER[c] < ACCESS_ORDER[b]) W(key, `access relaxed from ${b} to ${c}`); else if (c !== b) S(key, `${b} → ${c}`);
      continue;
    }
    if (typeof b === "number") { if (c < b) W(key, `lowered from ${b} to ${c}`); else if (c > b) S(key, `raised to ${c}`); continue; }
    if (Array.isArray(b)) {
      const { added, removed } = setDiff(b, c);
      for (const x of removed) W(key, `removed "${x}"`);
      for (const x of added) S(key, `added "${x}"`);
      continue;
    }
    // The one npm-script change known to be stricter: lint warnings fail.
    if (kind === "npm.script" && c === `${b} --max-warnings 0`) { S(key, "lint warnings now fail"); continue; }
    if (b !== c) {
      if (kind === "tooling" || kind === "pinned" || kind === "ci.result.script" || kind === "ci.step" || kind === "ci.job") W(key, "changed");
      else if (b === "on" && c === "off") W(key, "switched off");
      else if (b === "off" && c === "on") S(key, "switched on");
      else W(key, `changed (${String(b).slice(0, 60)} → ${String(c).slice(0, 60)})`);
    }
  }
  return { weaker, stronger };
}
