// Enforcement audit (Phase 6.3, docs/CHANGE_CONTROL.md "Verifying enforcement").
//
// Change control only protects anything once GitHub ENFORCES it. This script
// asks GitHub what it actually enforces, read-only, and compares that with
// what docs/CHANGE_CONTROL.md requires. It never changes anything: every
// request is a GET (the client refuses any other method), and it prints no
// token or variable value beyond the owner's key fingerprint, which is public
// by design.
//
//   node scripts/enforcement-audit.mjs --repo <owner>/<name>
//        [--app-id <id>]          the status app the trusted check must come from
//        [--reference <rev>]      a local commit the OWNER REVIEWED (and sealed):
//                                 the default branch must carry its trusted
//                                 workflow and the tools that workflow runs
//        [--pin SHA256:…]         the owner key fingerprint SEAL_OWNER_KEY must hold
//        [--branches a,b]         default: main,integration/combine
//
// A token (GITHUB_TOKEN or GH_TOKEN in the environment; read-only, including
// Administration: read) lets it see settings GitHub only shows to admins.
// Without one, those checks are UNVERIFIED, never PASS.
//
// Results: PASS, FAIL, WARN (works, but weaker than recommended) and
// UNVERIFIED. Exit codes: 1 = something FAILed (NOT ENFORCED), 3 = nothing
// failed but something is unverified (NOT PROVEN), 0 = ENFORCED.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const TRUSTED_CONTEXT = "cosmeo/trusted-checks";
export const CI_CONTEXT = "CI result";
export const TRUSTED_WORKFLOW = ".github/workflows/trusted-checks.yml";
// What the trusted job runs from the default branch (its "tools" checkout):
// a change to any of these changes the judge.
export const TRUSTED_FILES = [TRUSTED_WORKFLOW, "scripts/trusted-checks.mjs", "package.json", "package-lock.json"];
// GitHub Actions' own app: statuses from ANY workflow carry it, so binding the
// trusted status to it is not spoof-proof.
export const GITHUB_ACTIONS_APP_ID = "15368";
const PIN_RE = /^SHA256:[A-Za-z0-9+/]{43}$/;
const SHA_PIN = /@[0-9a-f]{40}$/;

/** A read-only GitHub API: GET only, by construction. */
export function githubApi({ token, fetchImpl = globalThis.fetch, base = "https://api.github.com" } = {}) {
  return async function get(p, method = "GET") {
    if (method !== "GET") throw new Error(`enforcement-audit is read-only: refused ${method} ${p}`);
    const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "cosmeo-enforcement-audit" };
    if (token) headers.Authorization = `Bearer ${token}`;
    let res;
    try { res = await fetchImpl(`${base}${p}`, { method: "GET", headers }); }
    catch (e) { return { status: 0, json: null, error: e?.message || String(e) }; }
    let json = null;
    try { json = await res.json(); } catch { /* empty body */ }
    return { status: res.status, json };
  };
}

/** git's blob id of a text (as git stores it: LF line endings). */
export function blobSha(text) {
  const body = Buffer.from(String(text).replace(/\r\n/g, "\n"), "utf8");
  return crypto.createHash("sha1").update(`blob ${body.length}\0`).update(body).digest("hex");
}

// ── workflow files, read as YAML (not with line regexes) ──
/** The events a workflow is triggered by ("on" may be a string, list or mapping; YAML 1.1 may read the key as true). */
export function workflowEvents(doc) {
  if (!doc || typeof doc !== "object") return [];
  const on = Object.prototype.hasOwnProperty.call(doc, "on") ? doc.on : doc[true];
  if (typeof on === "string") return [on];
  if (Array.isArray(on)) return on.map(String);
  if (on && typeof on === "object") return Object.keys(on);
  return [];
}
/** Every `uses:` value anywhere in a workflow or action (steps, reusable-workflow jobs, composite actions). */
export function usesRefs(node, out = []) {
  if (Array.isArray(node)) for (const x of node) usesRefs(x, out);
  else if (node && typeof node === "object") for (const [k, v] of Object.entries(node)) { if (k === "uses" && typeof v === "string") out.push(v.trim()); else usesRefs(v, out); }
  return out;
}
/** Container images a workflow or action runs (jobs.*.container, jobs.*.services.*, docker actions' runs.image). */
export function imageRefs(doc) {
  const out = [];
  for (const job of Object.values(doc?.jobs || {})) {
    if (!job || typeof job !== "object") continue;
    const c = job.container;
    if (typeof c === "string") out.push(c); else if (c?.image) out.push(String(c.image));
    for (const svc of Object.values(job.services || {})) if (svc?.image) out.push(String(svc.image));
  }
  const ri = doc?.runs?.image;
  if (typeof ri === "string" && ri.startsWith("docker://")) out.push(ri.slice("docker://".length));
  return out.filter((x) => x && !x.includes("${{"));
}
/** Why a `uses:` reference can change without the repository changing, or null if it can't. */
export function unpinnedReason(ref) {
  if (ref.startsWith("./")) return null; // a file in this repository: the audit reads it too (localTarget)
  if (ref.startsWith("docker://")) return /@sha256:[0-9a-f]{64}$/.test(ref) ? null : "a docker image by tag, not by @sha256 digest";
  return SHA_PIN.test(ref) ? null : "not pinned to a full commit SHA";
}
/** The repository files a local `uses: ./…` points at: a reusable workflow file, or an action folder's action.yml / action.yaml. */
export function localTargets(ref) {
  const p = ref.replace(/^\.\//, "").replace(/\/+$/, "");
  return /\.ya?ml$/.test(p) ? [p] : [`${p}/action.yml`, `${p}/action.yaml`];
}

/** What GitHub enforces for `branch`, from classic protection and rulesets (either may satisfy a requirement). */
async function branchFacts(get, repo, branch, hasToken) {
  const enc = encodeURIComponent(branch);
  const facts = { branch, reachable: false, contexts: new Map(), strict: null, prRequired: null, forcePushBlocked: null, deletionBlocked: null, bypass: [], errors: [] };
  const addCtx = (ctx, src) => { const s = facts.contexts.get(ctx) || new Set(); s.add(src); facts.contexts.set(ctx, s); };
  const b = await get(`/repos/${repo}/branches/${enc}`);
  if (b.status !== 200) { facts.errors.push(`branch ${branch}: HTTP ${b.status}`); return facts; }
  facts.reachable = true;
  const prot = b.json?.protection;
  let classic = false;
  if (b.json?.protected && prot?.enabled && prot.required_status_checks) {
    const rsc = prot.required_status_checks;
    const bound = new Map((rsc.checks || []).map((c) => [c.context, c.app_id == null || c.app_id === -1 ? "any" : String(c.app_id)]));
    for (const ctx of rsc.contexts || []) addCtx(ctx, bound.get(ctx) || "any");
    for (const [ctx, src] of bound) if (!(rsc.contexts || []).includes(ctx)) addCtx(ctx, src);
    if (rsc.enforcement_level) facts.bypass.push({ source: "classic protection", bypass: rsc.enforcement_level === "everyone" ? false : true });
    classic = true;
  }
  // Rulesets that apply to this branch (public for public repositories; evaluate-mode rulesets aren't listed).
  const r = await get(`/repos/${repo}/rules/branches/${enc}`);
  const rules = r.status === 200 && Array.isArray(r.json) ? r.json : null;
  if (!rules && r.status !== 404) facts.errors.push(`rules for ${branch}: HTTP ${r.status}`);
  const rulesetIds = new Set();
  for (const rule of rules || []) {
    if (rule.ruleset_id != null) rulesetIds.add(rule.ruleset_id);
    if (rule.type === "required_status_checks") {
      for (const c of rule.parameters?.required_status_checks || []) addCtx(c.context, c.integration_id == null ? "any" : String(c.integration_id));
      if (rule.parameters?.strict_required_status_checks_policy === true) facts.strict = true;
    }
    if (rule.type === "pull_request") facts.prRequired = true;
    if (rule.type === "non_fast_forward") facts.forcePushBlocked = true;
    if (rule.type === "deletion") facts.deletionBlocked = true;
  }
  // Who may bypass each ruleset (bypass_actors is only shown with enough access).
  for (const id of rulesetIds) {
    const rs = await get(`/repos/${repo}/rulesets/${encodeURIComponent(id)}`);
    if (rs.status === 200 && Array.isArray(rs.json?.bypass_actors) && rs.json.bypass_actors.length > 0) facts.bypass.push({ source: `ruleset ${id}`, bypass: rs.json.bypass_actors.length > 0, who: rs.json.bypass_actors.map((a) => `${a.actor_type}${a.actor_id != null ? `:${a.actor_id}` : ""}`) });
    // An EMPTY list is only proof when read with access: without it GitHub may show [] for a list it hides.
    else if (rs.status === 200 && Array.isArray(rs.json?.bypass_actors) && hasToken) facts.bypass.push({ source: `ruleset ${id}`, bypass: false });
    else facts.bypass.push({ source: `ruleset ${id}`, bypass: null, why: rs.status === 200 ? "an empty or hidden bypass list only counts when read with a token that has access to the ruleset" : `HTTP ${rs.status}` });
  }
  // No classic protection and no ruleset at all: nothing restricts the branch (a fact, not unverified).
  if (!b.json?.protected && rules && rules.length === 0) {
    facts.unprotected = true;
    facts.strict = false; facts.prRequired = false; facts.forcePushBlocked = false; facts.deletionBlocked = false;
    facts.bypass = [{ source: "no rules", bypass: true }];
  }
  // Classic-protection settings GitHub only shows to admins.
  if (classic && hasToken) {
    const p = await get(`/repos/${repo}/branches/${enc}/protection`);
    if (p.status === 200 && p.json) {
      const j = p.json;
      if (j.required_status_checks) facts.strict = facts.strict || j.required_status_checks.strict === true;
      if (j.enforce_admins) facts.bypass = facts.bypass.filter((x) => x.source !== "classic protection").concat({ source: "classic protection", bypass: j.enforce_admins.enabled !== true });
      const prr = j.required_pull_request_reviews;
      if (prr) {
        const a = prr.bypass_pull_request_allowances || {};
        const allowed = [...(a.users || []).map((u) => `user:${u.login}`), ...(a.teams || []).map((t) => `team:${t.slug}`), ...(a.apps || []).map((x) => `app:${x.slug}`)];
        facts.prRequired = allowed.length ? false : (facts.prRequired ?? true);
        if (allowed.length) facts.prBypass = allowed;
      } else if (facts.prRequired == null) facts.prRequired = false;
      if (j.allow_force_pushes) facts.forcePushBlocked = facts.forcePushBlocked || j.allow_force_pushes.enabled === false;
      if (j.allow_deletions) facts.deletionBlocked = facts.deletionBlocked || j.allow_deletions.enabled === false;
    } else if (p.status === 404 && rules?.length) { /* protected through rulesets only */ }
    else facts.errors.push(`protection details for ${branch}: HTTP ${p.status}`);
  }
  return facts;
}

/**
 * The audit. `get(path)` → { status, json }; `yaml` is js-yaml. Returns
 * { checks: [{ id, result, detail }], enforced }. Pure apart from `get`.
 */
export async function audit({ get, yaml, repo, hasToken = false, appId = null, expectedBlobs = null, pin = null, branches = ["main", "integration/combine"] }) {
  const checks = [];
  const add = (id, result, detail) => checks.push({ id, result, detail });
  const unverified = (id, why) => add(id, "UNVERIFIED", why);
  const contents = (p, ref) => get(`/repos/${repo}/contents/${p.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`);
  const parse = (text, where) => { try { return yaml.load(text); } catch (e) { throw new Error(`${where}: not valid YAML (${e.message.split("\n")[0]})`); } };

  const repoInfo = await get(`/repos/${repo}`);
  if (repoInfo.status !== 200) {
    add("R0 repository readable", "FAIL", `HTTP ${repoInfo.status}${repoInfo.error ? ` (${repoInfo.error})` : ""}`);
    return { checks, enforced: false };
  }
  const def = repoInfo.json?.default_branch;
  add("R1 default branch is main", def === "main" ? "PASS" : "FAIL", `default branch: ${def}`);
  const ref = def || "main";

  // ── W: the default branch's workflows (GitHub runs workflow_run from here) ──
  const wfList = await get(`/repos/${repo}/contents/.github/workflows?ref=${encodeURIComponent(ref)}`);
  const files = wfList.status === 200 && Array.isArray(wfList.json) ? wfList.json.filter((f) => f.type === "file" && /\.ya?ml$/.test(f.name)) : null;
  if (!files) add("W1 trusted workflow and its tools on the default branch", "FAIL", `no .github/workflows on ${ref} (HTTP ${wfList.status})`);
  else {
    if (!files.some((f) => f.path === TRUSTED_WORKFLOW)) add("W1 trusted workflow and its tools on the default branch", "FAIL", `${TRUSTED_WORKFLOW} is not on ${ref}: nothing runs the trusted check`);
    else if (!expectedBlobs) add("W1 trusted workflow and its tools on the default branch", "WARN", `present; pass --reference <the commit you reviewed> to compare ${TRUSTED_FILES.length} files with it`);
    else {
      const diffs = [];
      for (const f of TRUSTED_FILES) {
        const c = await contents(f, ref);
        const got = c.status === 200 ? c.json?.sha : null;
        if (got !== expectedBlobs[f]) diffs.push(`${f}: ${got ? got.slice(0, 12) : `HTTP ${c.status}`} vs reviewed ${String(expectedBlobs[f]).slice(0, 12)}`);
      }
      add("W1 trusted workflow and its tools on the default branch", diffs.length ? "FAIL" : "PASS", diffs.length ? `differs from the reviewed commit: ${diffs.join("; ")}` : `${TRUSTED_FILES.length} files match the reviewed commit`);
    }
    // Every workflow, and every local action or reusable workflow they use
    // (followed wherever it lives, recursively), read as YAML.
    const queue = files.map((f) => ({ paths: [f.path], from: null }));
    const seen = new Set();
    const prt = [], unpinned = [];
    let read = 0;
    while (queue.length) {
      const { paths, from } = queue.shift();
      if (paths.some((p) => seen.has(p))) continue;
      paths.forEach((p) => seen.add(p));
      let p = null, text = null, lastStatus = 0;
      for (const cand of paths) {
        const c = await contents(cand, ref);
        lastStatus = c.status;
        if (c.status === 200 && c.json?.content) { p = cand; text = Buffer.from(c.json.content, "base64").toString("utf8"); break; }
      }
      if (text == null) { unverified(`W3 ${paths[0]} readable`, `${from ? `used by ${from}; ` : ""}could not read it (HTTP ${lastStatus})`); continue; }
      let doc;
      try { doc = parse(text, p); } catch (e) { add(`W2 ${p} readable`, "FAIL", e.message); continue; }
      read++;
      if (p.startsWith(".github/workflows/") && workflowEvents(doc).includes("pull_request_target")) prt.push(p);
      for (const u of usesRefs(doc)) { const why = unpinnedReason(u); if (why) unpinned.push(`${p}: ${u} (${why})`); if (u.startsWith("./")) queue.push({ paths: localTargets(u), from: p }); }
      for (const img of imageRefs(doc)) if (!/@sha256:[0-9a-f]{64}$/.test(img)) unpinned.push(`${p}: image ${img} (a container image by tag, not by @sha256 digest)`);
    }
    add("W2 no pull_request_target workflow on the default branch", prt.length ? "FAIL" : "PASS", prt.length ? `found: ${prt.join(", ")}` : `${read} file(s) checked`);
    add("W3 every action on the default branch pinned immutably", unpinned.length ? "FAIL" : "PASS", unpinned.length ? unpinned.join("; ") : `${read} file(s) checked`);
  }

  // ── B: branch rules ──
  for (const branch of branches) {
    const f = await branchFacts(get, repo, branch, hasToken);
    const tag = `[${branch}]`;
    if (!f.reachable) { add(`B0 ${tag} branch exists`, "FAIL", f.errors.join("; ")); continue; }
    for (const ctx of [CI_CONTEXT, TRUSTED_CONTEXT]) {
      add(`B1 ${tag} requires "${ctx}"`, f.contexts.has(ctx) ? "PASS" : "FAIL", f.contexts.has(ctx) ? `required (from: ${[...f.contexts.get(ctx)].join(", ")})` : `not a required status check (required: ${[...f.contexts.keys()].join(", ") || "none"})`);
    }
    const src = f.contexts.get(TRUSTED_CONTEXT);
    if (src) {
      const id = `B2 ${tag} "${TRUSTED_CONTEXT}" only from the status app`;
      if (src.has(GITHUB_ACTIONS_APP_ID)) add(id, "FAIL", "bound to GitHub Actions (app 15368): any workflow's status carries that app, so this is not spoof-proof");
      else if (appId === GITHUB_ACTIONS_APP_ID) add(id, "FAIL", "--app-id 15368 is GitHub Actions itself, not a status app of your own");
      else if (appId) add(id, src.size === 1 && src.has(String(appId)) ? "PASS" : "FAIL", `accepted from: ${[...src].join(", ")}; expected only app ${appId}`);
      else add(id, src.has("any") ? "WARN" : "UNVERIFIED", src.has("any") ? "accepted from any source: spoof-proof mode is not set up (docs/CHANGE_CONTROL.md)" : `bound to ${[...src].join(", ")}; pass --app-id to check it is your app`);
    }
    // Bypass: every rule source must allow no bypass.
    const b3 = `B3 ${tag} nobody can bypass the rules`;
    if (!f.bypass.length) unverified(b3, "no rule source reported who may bypass");
    else if (f.bypass.some((x) => x.bypass === true)) add(b3, "FAIL", f.bypass.filter((x) => x.bypass === true).map((x) => `${x.source}${x.who ? ` (${x.who.join(", ")})` : " allows bypass"}`).join("; "));
    else if (f.bypass.some((x) => x.bypass == null)) unverified(b3, f.bypass.filter((x) => x.bypass == null).map((x) => `${x.source}: ${x.why}`).join("; "));
    else add(b3, "PASS", `no bypass in: ${f.bypass.map((x) => x.source).join(", ")}`);
    const tri = (label, v, okText, badText, needsAdmin) => {
      const id = label.replace(/^(\S+) /, `$1 ${tag} `);
      if (v === true) add(id, "PASS", okText);
      else if (v === false) add(id, "FAIL", badText);
      else unverified(id, needsAdmin && !hasToken ? "GitHub shows this to admins only: rerun with a token" : "not reported by GitHub");
    };
    tri("B4 branch must be up to date", f.strict, "required checks are strict", "not required to be up to date with the base (stale seals are still refused by the rollback rule, but stale merges aren't blocked)", true);
    tri("B5 pull request required", f.prRequired, "changes need a pull request", f.prBypass ? `these may push without a pull request: ${f.prBypass.join(", ")}` : "direct pushes are allowed", true);
    tri("B6 force pushes blocked", f.forcePushBlocked, "force pushes are blocked", "force pushes are allowed", true);
    tri("B7 deletion blocked", f.deletionBlocked, "the branch can't be deleted", "the branch can be deleted", true);
    for (const e of f.errors) unverified(`B9 ${tag} API`, e);
  }

  // ── V: the owner's pin (the trusted job runs in environment trusted-checks,
  //        whose own variable of the same name would override the repository's) ──
  if (!hasToken) unverified("V1 SEAL_OWNER_KEY set", "repository variables are visible to admins only: rerun with a token");
  else {
    const v = await get(`/repos/${repo}/actions/variables/SEAL_OWNER_KEY`);
    const ev = await get(`/repos/${repo}/environments/trusted-checks/variables/SEAL_OWNER_KEY`);
    if (ev.status === 200) {
      const evVal = String(ev.json?.value || "").trim();
      add("V2 no environment-level SEAL_OWNER_KEY overriding the repository's", pin && evVal === pin ? "WARN" : "FAIL", `environment trusted-checks has its own SEAL_OWNER_KEY${pin && evVal === pin ? " (same as the expected pin; keep only one)" : ", which the trusted job uses instead of the repository's"}`);
    } else if (ev.status !== 404) unverified("V2 no environment-level SEAL_OWNER_KEY overriding the repository's", `HTTP ${ev.status}`);
    if (v.status === 404) add("V1 SEAL_OWNER_KEY set", "FAIL", "not set: bootstrap is impossible and seals are NOT ENFORCED");
    else if (v.status !== 200) unverified("V1 SEAL_OWNER_KEY set", `HTTP ${v.status}`);
    else {
      const val = String(v.json?.value || "").trim();
      if (!PIN_RE.test(val)) add("V1 SEAL_OWNER_KEY set", "FAIL", "set, but not an OpenSSH SHA256 fingerprint");
      else if (pin && val !== pin) add("V1 SEAL_OWNER_KEY set", "FAIL", `holds ${val}, expected ${pin}`);
      else add("V1 SEAL_OWNER_KEY set", pin ? "PASS" : "WARN", pin ? `holds the expected fingerprint ${val}` : `holds ${val}; pass --pin to compare it with your key`);
    }
  }

  // ── E: spoof-proof mode: the app key lives only in an environment limited to the default branch ──
  const env = await get(`/repos/${repo}/environments/trusted-checks`);
  const e1 = "E1 environment trusted-checks limited to the default branch";
  if (env.status === 404) add(e1, appId ? "FAIL" : "WARN", "no trusted-checks environment (spoof-proof mode not set up)");
  else if (env.status !== 200) unverified(e1, `HTTP ${env.status}`);
  else {
    const pol = env.json?.deployment_branch_policy;
    if (!pol) add(e1, "FAIL", "any branch can deploy to it: a pull-request workflow could use the app key");
    else if (pol.custom_branch_policies) {
      const bp = await get(`/repos/${repo}/environments/trusted-checks/deployment-branch-policies`);
      const names = bp.status === 200 ? (bp.json?.branch_policies || []).map((p) => `${p.type || "branch"}:${p.name}`) : null;
      if (!names) unverified(e1, `branch policies: HTTP ${bp.status}`);
      else add(e1, names.length === 1 && names[0] === `branch:${def}` ? "PASS" : "FAIL", `allowed: ${names.join(", ") || "none"}`);
    } else add(e1, "FAIL", "limited to all protected branches, not only the default branch");
  }
  const e2 = "E2 the app key is nowhere but the trusted-checks environment";
  if (!hasToken) unverified(e2, "secret names are visible to admins only: rerun with a token");
  else {
    const where = [], problems = [];
    const rsec = await get(`/repos/${repo}/actions/secrets/TRUSTED_STATUS_APP_KEY`);
    if (rsec.status === 200) where.push("a repository secret"); else if (rsec.status !== 404) problems.push(`repository secret: HTTP ${rsec.status}`);
    for (let page = 1; page <= 50; page++) {
      const osec = await get(`/repos/${repo}/actions/organization-secrets?per_page=100&page=${page}`);
      if (osec.status === 404) break;
      if (osec.status !== 200) { problems.push(`organization secrets: HTTP ${osec.status}`); break; }
      const list = osec.json?.secrets || [];
      if (list.some((x) => x.name === "TRUSTED_STATUS_APP_KEY")) { where.push("an organization secret"); break; }
      if (list.length < 100) break;
    }
    const envs = await get(`/repos/${repo}/environments?per_page=100`);
    if (envs.status === 200) {
      for (const e of envs.json?.environments || []) {
        if (e.name === "trusted-checks") continue;
        const es = await get(`/repos/${repo}/environments/${encodeURIComponent(e.name)}/secrets/TRUSTED_STATUS_APP_KEY`);
        if (es.status === 200) where.push(`a secret of environment ${e.name}`); else if (es.status !== 404) problems.push(`environment ${e.name}: HTTP ${es.status}`);
      }
    } else if (envs.status !== 404) problems.push(`environments: HTTP ${envs.status}`);
    if (where.length) add(e2, "FAIL", `TRUSTED_STATUS_APP_KEY is also ${where.join(" and ")}: a workflow outside the default-branch-only environment could mint the app's token`);
    else if (problems.length) unverified(e2, problems.join("; "));
    else add(e2, "PASS", "only in the trusted-checks environment");
  }

  const failed = checks.some((c) => c.result === "FAIL");
  const open = checks.some((c) => c.result === "UNVERIFIED");
  return { checks, enforced: !failed && !open };
}

export function formatReport(repo, { checks, enforced }) {
  const lines = checks.map((c) => `${c.result.padEnd(10)} ${c.id}: ${c.detail}`);
  const n = (r) => checks.filter((c) => c.result === r).length;
  lines.push("", `Enforcement audit of ${repo}: ${n("PASS")} pass, ${n("FAIL")} fail, ${n("WARN")} warn, ${n("UNVERIFIED")} unverified.`);
  lines.push(enforced ? "ENFORCED: every requirement GitHub reports is in place (warnings above are weaker-than-recommended settings)."
    : n("FAIL") ? "NOT ENFORCED: see the FAIL lines." : "NOT PROVEN: nothing failed, but some requirements could not be verified.");
  return lines.join("\n");
}
export const exitCode = ({ checks, enforced }) => checks.some((c) => c.result === "FAIL") ? 1 : enforced ? 0 : 3;

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
async function main() {
  const repo = arg("--repo");
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) { console.error("usage: node scripts/enforcement-audit.mjs --repo <owner>/<name> [--app-id N] [--reference <rev>] [--pin SHA256:…] [--branches a,b]"); process.exit(2); }
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
  let expectedBlobs = null;
  if (arg("--reference")) {
    expectedBlobs = {};
    for (const f of TRUSTED_FILES) expectedBlobs[f] = execFileSync("git", ["rev-parse", `${arg("--reference")}:${f}`], { encoding: "utf8" }).trim();
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const yaml = (await import(pathToFileURL(path.join(here, "..", "node_modules", "js-yaml", "dist", "js-yaml.mjs")).href)).default;
  const result = await audit({
    get: githubApi({ token }), yaml, repo, hasToken: Boolean(token), appId: arg("--app-id") || null, expectedBlobs,
    pin: arg("--pin") || null, branches: arg("--branches") ? arg("--branches").split(",") : undefined,
  });
  console.log(formatReport(repo, result));
  process.exit(exitCode(result));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
