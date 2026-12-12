// Trusted checks for pull requests (Phase 6.2, docs/CHANGE_CONTROL.md).
//
// Run by .github/workflows/trusted-checks.yml on the workflow_run event:
// GitHub runs that workflow from the DEFAULT branch after "CI" completes, so
// neither the workflow nor this file comes from the pull request. This file
// never runs anything from the pull request; it reads it as data.
//
//   node scripts/trusted-checks.mjs identify --repo <owner/name> --head <sha>
//       the open pull request whose head is exactly <sha> → its number, base sha, base branch
//   node scripts/trusted-checks.mjs lint --base <dir> --pr <dir>
//       refuses changed or added workflows that could forge the trusted status
//   node scripts/trusted-checks.mjs post --repo <owner/name> --sha <sha> --base-ref <branch> --outcomes "<pr> <lint> <protection> <seal>" [--target-url <url>]
//       posts the reserved commit status cosmeo/trusted-checks: success only if every check passed
//
// Fails closed: anything unexpected is a failure (exit 1); usage errors exit 2.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

export const CONTEXT = "cosmeo/trusted-checks";
const PROMOTION = new Set(["integration/combine", "main"]);
const PRIVILEGED_EVENTS = new Set(["pull_request_target", "workflow_run"]);

export class TrustedError extends Error {}

// ── lint: a workflow change must not be able to grant itself trust ──────────

const norm = (s) => s.replace(/\r\n/g, "\n");
function workflowFiles(dir) {
  const d = path.join(dir, ".github/workflows");
  if (!fs.existsSync(d)) return new Map();
  const out = new Map();
  for (const name of fs.readdirSync(d)) {
    const p = path.join(d, name);
    const st = fs.lstatSync(p);
    if (st.isSymbolicLink()) throw new TrustedError(`.github/workflows/${name} is a symbolic link`);
    if (st.isFile() && /\.ya?ml$/i.test(name)) out.set(`.github/workflows/${name}`, norm(fs.readFileSync(p, "utf8")));
  }
  return out;
}
const PINNED = /^[\w.-]+\/[\w.-]+(\/[\w./-]+)?@[0-9a-f]{40}$/;

/** The problems of one workflow file's text (empty = acceptable). */
export function workflowProblems(file, text, yaml) {
  const problems = [];
  if (text.toLowerCase().includes(CONTEXT)) problems.push(`${file}: uses the reserved status name ${CONTEXT}`);
  let doc;
  try { doc = yaml.load(text); } catch (e) { return [...problems, `${file}: is not valid YAML (${String(e.message).split("\n")[0]})`]; }
  if (!doc || typeof doc !== "object") return [...problems, `${file}: is not a workflow`];
  const on = doc.on ?? doc[true]; // YAML 1.1 reads a bare "on" key as true
  const events = typeof on === "string" ? [on] : Array.isArray(on) ? on : on && typeof on === "object" ? Object.keys(on) : [];
  for (const ev of events) if (PRIVILEGED_EVENTS.has(ev)) problems.push(`${file}: is triggered by ${ev}, which runs with the base repository's privileges`);
  const perms = (p, where) => {
    if (p === undefined) return;
    if (typeof p === "string") { if (p !== "read-all" && p !== "{}") problems.push(`${file}: ${where} permissions: ${p}`); return; }
    if (p && typeof p === "object") for (const [scope, level] of Object.entries(p)) if (String(level) === "write") problems.push(`${file}: ${where} grants ${scope}: write`);
  };
  if (doc.permissions === undefined) problems.push(`${file}: declares no top-level permissions (the token's default might allow writing statuses)`);
  perms(doc.permissions, "the workflow");
  for (const [id, job] of Object.entries(doc.jobs || {})) {
    if (!job || typeof job !== "object") continue;
    perms(job.permissions, `job ${id}`);
    if (typeof job.uses === "string" && !job.uses.startsWith("./") && !PINNED.test(job.uses)) problems.push(`${file}: job ${id} calls ${job.uses}, not pinned to a full commit SHA`);
    for (const step of job.steps || []) {
      if (step && typeof step.uses === "string" && !step.uses.startsWith("./") && !step.uses.startsWith("docker://") && !PINNED.test(step.uses)) problems.push(`${file}: job ${id} uses ${step.uses}, not pinned to a full commit SHA`);
    }
  }
  if (/\$\{\{\s*secrets\./.test(text)) problems.push(`${file}: reads repository secrets (a token in a secret could forge the trusted status)`);
  return problems;
}

/** Every changed or added workflow of the pull request must be acceptable; unchanged ones were already trusted. */
export function lintWorkflows(baseDir, prDir, yaml) {
  const base = workflowFiles(baseDir), pr = workflowFiles(prDir);
  const problems = [];
  for (const [file, text] of pr) {
    if (base.get(file) === text) continue;
    problems.push(...workflowProblems(file, text, yaml).map((p) => `${base.has(file) ? "changed" : "added"} ${p}`));
  }
  return problems;
}

// ── identify the pull request; post the status ───────────────────────────────

async function api(method, url, token, body) {
  const res = await fetch(url, { method, headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "cosmeo-trusted-checks", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { status: res.status, json };
}
const apiBase = () => (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, "");

export async function identify({ repo, head, token }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || "") || !/^[0-9a-f]{40}$/.test(head || "")) throw new TrustedError("identify needs --repo owner/name and a 40-character --head");
  const r = await api("GET", `${apiBase()}/repos/${repo}/commits/${head}/pulls?per_page=100`, token);
  if (r.status !== 200 || !Array.isArray(r.json)) throw new TrustedError(`could not list the pull requests of ${head.slice(0, 12)} (HTTP ${r.status})`);
  const open = r.json.filter((p) => p && p.state === "open" && p.head && p.head.sha === head && p.base && p.base.repo && p.base.repo.full_name === repo);
  if (open.length !== 1) throw new TrustedError(`expected exactly one open pull request whose head is ${head.slice(0, 12)}, found ${open.length}`);
  const p = open[0];
  if (!/^[0-9a-f]{40}$/.test(p.base.sha) || typeof p.base.ref !== "string" || !Number.isInteger(p.number)) throw new TrustedError("the pull request's base is malformed");
  return { number: p.number, base_sha: p.base.sha, base_ref: p.base.ref, head_ref: `refs/pull/${p.number}/head` };
}

/** success only if every required check passed; anything else (failed, cancelled, skipped where it must run, missing) is failure. */
export function decide({ baseRef, outcomes }) {
  const [pr, lint, protection, seal] = String(outcomes || "").trim().split(/\s+/);
  const bad = [];
  if (pr !== "success") bad.push(`identify: ${pr || "missing"}`);
  if (lint !== "success") bad.push(`workflow lint: ${lint || "missing"}`);
  if (protection !== "success") bad.push(`protection check: ${protection || "missing"}`);
  const sealRequired = PROMOTION.has(baseRef || "");
  if (sealRequired ? seal !== "success" : !(seal === "success" || seal === "skipped")) bad.push(`seal: ${seal || "missing"}${sealRequired ? " (required on promotion branches)" : ""}`);
  return bad.length ? { state: "failure", description: `Failed: ${bad.join("; ")}`.slice(0, 140) } : { state: "success", description: `Passed: protection${sealRequired ? ", seal" : ""}, workflow lint (base: ${baseRef})`.slice(0, 140) };
}

export async function post({ repo, sha, token, baseRef, outcomes, targetUrl }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || "") || !/^[0-9a-f]{40}$/.test(sha || "")) throw new TrustedError("post needs --repo owner/name and a 40-character --sha");
  const d = decide({ baseRef, outcomes });
  const body = { state: d.state, context: CONTEXT, description: d.description, ...(targetUrl ? { target_url: targetUrl } : {}) };
  const r = await api("POST", `${apiBase()}/repos/${repo}/statuses/${sha}`, token, body);
  if (r.status !== 201) throw new TrustedError(`could not post the ${CONTEXT} status (HTTP ${r.status})`);
  return d;
}

// ── command line ─────────────────────────────────────────────────────────────

const HERE = fileURLToPath(import.meta.url);
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
function setOutputs(obj) {
  const lines = Object.entries(obj).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, lines);
}
async function main() {
  const cmd = process.argv[2];
  const token = process.env.GH_TOKEN || "";
  if (cmd === "identify") {
    const r = await identify({ repo: arg("--repo"), head: arg("--head"), token });
    setOutputs(r);
    console.log(`Pull request #${r.number}: base ${r.base_ref} at ${r.base_sha.slice(0, 12)}, head ${arg("--head").slice(0, 12)}.`);
    return;
  }
  if (cmd === "lint") {
    const require = createRequire(path.join(path.dirname(HERE), "..", "package.json"));
    const yaml = require("js-yaml");
    const problems = lintWorkflows(path.resolve(arg("--base") || "."), path.resolve(arg("--pr") || "."), yaml);
    if (problems.length) throw new TrustedError(`${problems.length} workflow change(s) could grant themselves trust:\n  - ${problems.join("\n  - ")}\nChanging the trusted workflow, or adding privileges, needs the owner (docs/CHANGE_CONTROL.md, "Changing the workflows").`);
    console.log("Workflow lint: no changed or added workflow can forge the trusted status.");
    return;
  }
  if (cmd === "post") {
    const d = await post({ repo: arg("--repo"), sha: arg("--sha"), token, baseRef: arg("--base-ref"), outcomes: arg("--outcomes"), targetUrl: arg("--target-url") });
    console.log(`Posted ${CONTEXT}: ${d.state} (${d.description}).`);
    if (d.state !== "success") process.exit(1);
    return;
  }
  console.error("usage: node scripts/trusted-checks.mjs identify|lint|post … (docs/CHANGE_CONTROL.md)");
  process.exit(2);
}
if (process.argv[1] && path.resolve(process.argv[1]) === HERE) {
  main().catch((e) => { console.error(`${e instanceof TrustedError ? "TRUSTED CHECKS FAILED" : "TRUSTED CHECKS ERROR"}: ${e.message}`); process.exit(e instanceof TrustedError ? 1 : 2); });
}

