// The enforcement audit (scripts/enforcement-audit.mjs, Phase 6.3) against a
// FAKE GitHub API: no network. It must never call a setting "enforced" that
// isn't, and must never be able to change anything.
//   A1      a fully enforced repository (classic protection): ENFORCED
//   A2      the same through rulesets (no bypass actors): ENFORCED
//   A3–A44  one weakness each → that exact check FAILs; ENFORCED is never printed
//   U1–U7   missing evidence → UNVERIFIED (no token; API errors), never PASS
//   G1–G4   read-only by construction; no secret in the output; git blob ids
//   Y1–Y3   the YAML readers (events, uses, pinning rules)
// A15–A33 include the independent Phase 6.3 review's findings: ruleset bypass
// actors, pull-request bypass allowances, YAML forms of "on" and "uses",
// docker tags, local actions, the trusted job's tools, a shadowing
// environment variable, the app key as a plain secret, GitHub Actions' own
// app id.
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(HERE, "..", "..");
const A = await import(pathToFileURL(path.join(REPO, "scripts", "enforcement-audit.mjs")).href);
const yaml = (await import(pathToFileURL(path.join(REPO, "node_modules", "js-yaml", "dist", "js-yaml.mjs")).href)).default;

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}\n     ${(e && e.message) || e}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

const R = "owner/cosmeo-app";
const APP = 4242;
const PIN = "SHA256:" + "A".repeat(43);
const TRUSTED_TEXT = "name: Trusted checks\non:\n  workflow_run:\n    workflows: [\"CI\"]\njobs:\n  t:\n    steps:\n      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0\n";
const CI_TEXT = "name: CI\non:\n  push:\n  pull_request:\njobs:\n  c:\n    steps:\n      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0\n      - uses: ./.github/actions/local\n";
const LOCAL_ACTION = "name: local\nruns:\n  using: composite\n  steps:\n    - uses: actions/cache@0057852bfaa89a56745cba8c7296529d2fc39830\n";
const TOOLS = { "scripts/trusted-checks.mjs": "export const tools = 1;\n", "package.json": "{\"name\":\"cosmeo\"}\n", "package-lock.json": "{\"lockfileVersion\":3}\n" };
const b64 = (t) => Buffer.from(t, "utf8").toString("base64");
const reviewed = () => ({ [A.TRUSTED_WORKFLOW]: A.blobSha(TRUSTED_TEXT), ...Object.fromEntries(Object.entries(TOOLS).map(([k, v]) => [k, A.blobSha(v)])) });

/** A complete, correctly enforced repository (classic protection). Tests break one thing at a time. */
function world() {
  const classic = (branch) => ({
    branch: { name: branch, protected: true, protection: { enabled: true, required_status_checks: { enforcement_level: "everyone", contexts: ["CI result", "cosmeo/trusted-checks"], checks: [{ context: "CI result", app_id: 15368 }, { context: "cosmeo/trusted-checks", app_id: APP }] } } },
    protection: { required_status_checks: { strict: true, contexts: ["CI result", "cosmeo/trusted-checks"], checks: [{ context: "CI result", app_id: 15368 }, { context: "cosmeo/trusted-checks", app_id: APP }] }, enforce_admins: { enabled: true }, required_pull_request_reviews: { required_approving_review_count: 0 }, allow_force_pushes: { enabled: false }, allow_deletions: { enabled: false } },
    rules: [],
  });
  return {
    repo: { default_branch: "main" },
    files: { [A.TRUSTED_WORKFLOW]: TRUSTED_TEXT, ".github/workflows/ci.yml": CI_TEXT, ".github/actions/local/action.yml": LOCAL_ACTION, ...TOOLS },
    branches: { main: classic("main"), "integration/combine": classic("integration/combine") },
    rulesets: {}, // id → { bypass_actors }
    variables: { SEAL_OWNER_KEY: PIN },
    envVariables: {},
    secrets: {}, orgSecrets: [], otherEnvs: {}, // otherEnvs: name → { secrets: [names] }
    environment: { deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } },
    envPolicies: [{ name: "main", type: "branch" }],
    fail: {}, // path regex → status, to simulate API errors
  };
}
function fakeApi(w, calls = []) {
  return async (p, method = "GET") => {
    calls.push(`${method} ${p}`);
    if (method !== "GET") throw new Error("non-GET");
    for (const [re, status] of Object.entries(w.fail)) if (new RegExp(re).test(p)) return { status, json: null };
    const ok = (json) => ({ status: 200, json });
    const none = { status: 404, json: { message: "Not Found" } };
    let m;
    if (p === `/repos/${R}`) return ok(w.repo);
    if ((m = p.match(/^\/repos\/[^/]+\/[^/]+\/contents\/(.+)\?ref=/))) {
      const rel = m[1].split("/").map(decodeURIComponent).join("/");
      if (w.files[rel] != null) return ok({ type: "file", path: rel, content: b64(w.files[rel]), sha: A.blobSha(w.files[rel]) });
      const prefix = rel + "/";
      const kids = new Map();
      for (const f of Object.keys(w.files)) if (f.startsWith(prefix)) { const rest = f.slice(prefix.length); const name = rest.split("/")[0]; kids.set(name, rest.includes("/") ? { type: "dir", name, path: prefix + name } : { type: "file", name, path: f, sha: A.blobSha(w.files[f]) }); }
      return kids.size ? ok([...kids.values()]) : none;
    }
    if ((m = p.match(/^\/repos\/[^/]+\/[^/]+\/rules\/branches\/([^/]+)$/))) { const b = w.branches[decodeURIComponent(m[1])]; return ok(b?.rules || []); }
    if ((m = p.match(/^\/repos\/[^/]+\/[^/]+\/branches\/([^/]+)\/protection$/))) { const b = w.branches[decodeURIComponent(m[1])]; return b?.protection ? ok(b.protection) : none; }
    if ((m = p.match(/^\/repos\/[^/]+\/[^/]+\/branches\/([^/]+)$/))) { const b = w.branches[decodeURIComponent(m[1])]; return b ? ok(b.branch) : none; }
    if ((m = p.match(/\/rulesets\/([^/]+)$/))) { const rs = w.rulesets[decodeURIComponent(m[1])]; return rs ? ok(rs) : none; }
    if ((m = p.match(/\/environments\/trusted-checks\/variables\/([^/]+)$/))) return w.envVariables[m[1]] == null ? none : ok({ name: m[1], value: w.envVariables[m[1]] });
    if ((m = p.match(/\/actions\/variables\/([^/]+)$/))) return w.variables[m[1]] == null ? none : ok({ name: m[1], value: w.variables[m[1]] });
    if (/\/actions\/organization-secrets/.test(p)) { const page = Number((p.match(/[?&]page=(\d+)/) || [])[1] || 1); const all = w.orgSecrets.map((name) => ({ name })); return ok({ total_count: all.length, secrets: all.slice((page - 1) * 100, page * 100) }); }
    if (/\/environments\?/.test(p)) return ok({ total_count: 1 + Object.keys(w.otherEnvs).length, environments: [{ name: "trusted-checks" }, ...Object.keys(w.otherEnvs).map((name) => ({ name }))] });
    if ((m = p.match(/\/environments\/([^/]+)\/secrets\/([^/]+)$/))) { const e = w.otherEnvs[decodeURIComponent(m[1])]; return e?.secrets?.includes(m[2]) ? ok({ name: m[2] }) : none; }
    if ((m = p.match(/\/actions\/secrets\/([^/]+)$/))) return w.secrets[m[1]] ? ok({ name: m[1] }) : none;
    if (p.endsWith("/environments/trusted-checks")) return w.environment ? ok(w.environment) : none;
    if (p.endsWith("/environments/trusted-checks/deployment-branch-policies")) return ok({ branch_policies: w.envPolicies });
    return none;
  };
}
const run = (w, opts = {}) => A.audit({ get: fakeApi(w, opts.calls), yaml, repo: R, hasToken: opts.hasToken ?? true, appId: opts.appId === undefined ? String(APP) : opts.appId, expectedBlobs: opts.blobs === undefined ? reviewed() : opts.blobs, pin: opts.pin === undefined ? PIN : opts.pin });
const find = (res, re) => res.checks.filter((c) => re.test(c.id));
function expectFail(res, re, detailRe) {
  const hit = find(res, re).filter((c) => c.result === "FAIL");
  assert(hit.length, `expected a FAIL for ${re}; got: ${find(res, re).map((c) => `${c.result} ${c.id}: ${c.detail}`).join("; ") || "no such check"}`);
  if (detailRe) assert(hit.some((c) => detailRe.test(c.detail)), `FAIL detail didn't match ${detailRe}: ${hit.map((c) => c.detail).join(" | ")}`);
  assert(!res.enforced && A.exitCode(res) === 1, "reported as enforced (or wrong exit code) despite a FAIL");
  assert(!/^ENFORCED/m.test(A.formatReport(R, res)), "the report says ENFORCED");
}
const allPass = (res) => { const bad = res.checks.filter((c) => c.result !== "PASS"); assert(!bad.length, `not all PASS: ${bad.map((c) => `${c.result} ${c.id}: ${c.detail}`).join(" | ")}`); assert(res.enforced && A.exitCode(res) === 0 && /^ENFORCED/m.test(A.formatReport(R, res)), "not reported as enforced"); };
const rulesetWorld = (bypass = []) => {
  const w = world();
  for (const b of Object.values(w.branches)) {
    b.branch = { name: b.branch.name, protected: true };
    b.protection = null;
    b.rules = [
      { type: "required_status_checks", ruleset_id: 7, parameters: { strict_required_status_checks_policy: true, required_status_checks: [{ context: "CI result", integration_id: 15368 }, { context: "cosmeo/trusted-checks", integration_id: APP }] } },
      { type: "pull_request", ruleset_id: 7, parameters: {} }, { type: "non_fast_forward", ruleset_id: 7 }, { type: "deletion", ruleset_id: 7 },
    ];
  }
  w.rulesets["7"] = { id: 7, bypass_actors: bypass };
  return w;
};
const unbind = (w) => { for (const p of Object.values(w.branches)) for (const x of [p.branch.protection.required_status_checks, p.protection.required_status_checks]) x.checks = x.checks.map((c) => c.context === "cosmeo/trusted-checks" ? { ...c, app_id: null } : c); };

await test("A1 a fully enforced repository (classic branch protection): every check PASS, ENFORCED, exit 0", async () => allPass(await run(world())));
await test("A2 the same through rulesets with an EMPTY bypass list (no classic protection): ENFORCED", async () => allPass(await run(rulesetWorld([]))));
const one = async (name, mutate, re, detailRe, opts) => test(name, async () => { const w = world(); mutate(w); expectFail(await run(w, opts), re, detailRe); });
await one("A3 the default branch isn't main", (w) => { w.repo.default_branch = "integration/combine"; }, /^R1 /);
await one("A4 the trusted workflow isn't on the default branch", (w) => { delete w.files[A.TRUSTED_WORKFLOW]; }, /^W1 /, /not on main/);
await one("A5 the default branch carries a DIFFERENT trusted workflow than the reviewed one", (w) => { w.files[A.TRUSTED_WORKFLOW] = TRUSTED_TEXT + "# weakened\n"; }, /^W1 /, /trusted-checks\.yml/);
await one("A6 a pull_request_target workflow on the default branch (blocked in public repos; privileged)", (w) => { w.files[".github/workflows/protection.yml"] = "name: Protection\non:\n  pull_request_target:\n"; }, /^W2 /, /protection\.yml/);
await one("A7 the same, written inline (on: [pull_request, pull_request_target])", (w) => { w.files[".github/workflows/p2.yml"] = "name: P\non: [pull_request, pull_request_target]\n"; }, /^W2 /, /p2\.yml/);
await one("A8 main doesn't require cosmeo/trusted-checks", (w) => { const p = w.branches.main; for (const x of [p.branch.protection.required_status_checks, p.protection.required_status_checks]) { x.contexts = ["CI result"]; x.checks = x.checks.filter((c) => c.context === "CI result"); } }, /^B1 \[main\] requires "cosmeo\/trusted-checks"/);
await one("A9 integration/combine isn't protected at all", (w) => { w.branches["integration/combine"].branch = { name: "integration/combine", protected: false }; w.branches["integration/combine"].protection = null; }, /^B1 \[integration\/combine\]/);
await one("A10 cosmeo/trusted-checks accepted from ANY source (spoofable) while the app is expected", unbind, /^B2 /, /any/);
await one("A11 cosmeo/trusted-checks bound to a DIFFERENT app", (w) => { for (const p of Object.values(w.branches)) for (const x of [p.branch.protection.required_status_checks, p.protection.required_status_checks]) x.checks = x.checks.map((c) => c.context === "cosmeo/trusted-checks" ? { ...c, app_id: 9999 } : c); }, /^B2 /, /9999/);
await one("A12 administrators may bypass (classic)", (w) => { w.branches.main.branch.protection.required_status_checks.enforcement_level = "non_admins"; w.branches.main.protection.enforce_admins.enabled = false; }, /^B3 \[main\]/);
await one("A13 force pushes allowed on main", (w) => { w.branches.main.protection.allow_force_pushes.enabled = true; }, /^B6 \[main\]/);
await one("A14 main can be deleted", (w) => { w.branches.main.protection.allow_deletions.enabled = true; }, /^B7 \[main\]/);
await one("A15 SEAL_OWNER_KEY not set", (w) => { delete w.variables.SEAL_OWNER_KEY; }, /^V1 /, /not set/);
await one("A16 SEAL_OWNER_KEY holds a different key than the owner's", (w) => { w.variables.SEAL_OWNER_KEY = "SHA256:" + "B".repeat(43); }, /^V1 /, /expected/);
await one("A17 the app-key environment is open to every branch (a PR workflow could use the key)", (w) => { w.environment = { deployment_branch_policy: null }; }, /^E1 /, /any branch/);
await one("A18 the app-key environment allows another branch too", (w) => { w.envPolicies = [{ name: "main", type: "branch" }, { name: "*", type: "branch" }]; }, /^E1 /);
await one("A19 pull requests not required on integration/combine", (w) => { delete w.branches["integration/combine"].protection.required_pull_request_reviews; }, /^B5 \[integration\/combine\]/);
await test("A20 a branch with no protection and no ruleset: every branch rule FAILs, even without a token", async () => {
  const w = world();
  w.branches.main.branch = { name: "main", protected: false }; w.branches.main.protection = null; w.branches.main.rules = [];
  const res = await run(w, { hasToken: false });
  for (const re of [/^B3 \[main\]/, /^B4 \[main\]/, /^B5 \[main\]/, /^B6 \[main\]/, /^B7 \[main\]/]) expectFail(res, re);
});
await one("A21 a workflow on the default branch uses an action by a movable tag", (w) => { w.files[".github/workflows/ci.yml"] = CI_TEXT.replace("actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020", "actions/setup-node@v4"); }, /^W3 /, /setup-node@v4/);
await one("A22 the same with a quoted, branch-pinned action", (w) => { w.files[".github/workflows/extra.yml"] = "name: X\non: push\njobs:\n  x:\n    steps:\n      - name: y\n        \"uses\": \"someone/action@main\"\n"; }, /^W3 /, /someone\/action@main/);
// The independent review's findings:
await test("A23 a ruleset whose bypass list is NOT empty (e.g. the Write role): B3 FAILs even though everything else passes", async () => {
  expectFail(await run(rulesetWorld([{ actor_type: "RepositoryRole", actor_id: 4, bypass_mode: "always" }])), /^B3 /, /ruleset 7 \(RepositoryRole:4\)/);
});
await test("A24 classic protection plus a bypassable ruleset requiring the trusted check: FAIL (the classic part is clean)", async () => {
  const w = world();
  for (const p of Object.values(w.branches)) {
    for (const x of [p.branch.protection.required_status_checks, p.protection.required_status_checks]) { x.contexts = ["CI result"]; x.checks = x.checks.filter((c) => c.context === "CI result"); }
    p.rules = [{ type: "required_status_checks", ruleset_id: 9, parameters: { required_status_checks: [{ context: "cosmeo/trusted-checks", integration_id: APP }] } }];
  }
  w.rulesets["9"] = { id: 9, bypass_actors: [{ actor_type: "Integration", actor_id: 777, bypass_mode: "always" }] };
  expectFail(await run(w), /^B3 \[main\]/, /Integration:777/);
});
await one("A25 classic protection lets named people push without a pull request (bypass allowances)", (w) => { w.branches.main.protection.required_pull_request_reviews.bypass_pull_request_allowances = { users: [{ login: "someone" }], teams: [], apps: [] }; }, /^B5 \[main\]/, /user:someone/);
await one("A26 pull_request_target as the SECOND item of a block list", (w) => { w.files[".github/workflows/b.yml"] = "name: B\non:\n  - push\n  - pull_request_target\n"; }, /^W2 /, /b\.yml/);
await one("A27 pull_request_target with a quoted key and a quoted \"on\"", (w) => { w.files[".github/workflows/q.yml"] = "name: Q\n\"on\":\n  \"pull_request_target\":\n    types: [opened]\n"; }, /^W2 /, /q\.yml/);
await one("A28 an unpinned action in a flow mapping ({ uses: … })", (w) => { w.files[".github/workflows/f.yml"] = "name: F\non: push\njobs:\n  x:\n    steps:\n      - { uses: actions/checkout@v4 }\n"; }, /^W3 /, /actions\/checkout@v4/);
await one("A29 a docker image by tag", (w) => { w.files[".github/workflows/d.yml"] = "name: D\non: push\njobs:\n  x:\n    steps:\n      - uses: docker://alpine:latest\n"; }, /^W3 /, /docker:\/\/alpine:latest/);
await one("A30 an unpinned action inside a local composite action", (w) => { w.files[".github/actions/local/action.yml"] = LOCAL_ACTION.replace(/@[0-9a-f]{40}/, "@v4"); }, /^W3 /, /action\.yml: actions\/cache@v4/);
await one("A31 a reusable workflow called by tag (jobs.x.uses)", (w) => { w.files[".github/workflows/r.yml"] = "name: R\non: push\njobs:\n  x:\n    uses: org/repo/.github/workflows/y.yml@main\n"; }, /^W3 /, /y\.yml@main/);
await one("A32 the trusted job's TOOLS on the default branch differ from the reviewed commit (workflow unchanged)", (w) => { w.files["scripts/trusted-checks.mjs"] = "export const tools = 2; // weakened decide()\n"; }, /^W1 /, /scripts\/trusted-checks\.mjs/);
await one("A33 the environment has its own SEAL_OWNER_KEY (overrides the repository's in the trusted job)", (w) => { w.envVariables.SEAL_OWNER_KEY = "SHA256:" + "C".repeat(43); }, /^V2 /, /instead of the repository's/);
await one("A34 the app key is ALSO a repository secret (any branch's workflow could mint the app token)", (w) => { w.secrets.TRUSTED_STATUS_APP_KEY = true; }, /^E2 /, /repository secret/);
await one("A35 the app key is an organization secret available to the repository", (w) => { w.orgSecrets = ["TRUSTED_STATUS_APP_KEY"]; }, /^E2 /, /organization secret/);
await one("A36 the trusted status bound to GitHub Actions' own app (15368), not a status app", (w) => { for (const p of Object.values(w.branches)) for (const x of [p.branch.protection.required_status_checks, p.protection.required_status_checks]) x.checks = x.checks.map((c) => c.context === "cosmeo/trusted-checks" ? { ...c, app_id: 15368 } : c); }, /^B2 /, /15368/, { appId: null });
await one("A37 --app-id 15368 given as \"the status app\"", () => {}, /^B2 /, /GitHub Actions itself/, { appId: "15368" });

await one("A38 an unpinned action inside a local action OUTSIDE .github/actions (./tools/act)", (w) => { w.files[".github/workflows/ci.yml"] = CI_TEXT + "      - uses: ./tools/act\n"; w.files["tools/act/action.yml"] = "name: act\nruns:\n  using: composite\n  steps:\n    - uses: evil/act@main\n"; }, /^W3 /, /tools\/act\/action\.yml: evil\/act@main/);
await one("A39 the same two local actions deep (a local action using another local action, action.yaml spelling)", (w) => { w.files[".github/workflows/ci.yml"] = CI_TEXT + "      - uses: ./.github/actions/g\n"; w.files[".github/actions/g/action.yml"] = "name: g\nruns:\n  using: composite\n  steps:\n    - uses: ./.github/actions/g/a\n"; w.files[".github/actions/g/a/action.yaml"] = "name: a\nruns:\n  using: composite\n  steps:\n    - uses: evil/act@main\n"; }, /^W3 /, /g\/a\/action\.yaml: evil\/act@main/);
await one("A40 a job container image by tag", (w) => { w.files[".github/workflows/c.yml"] = "name: C\non: push\njobs:\n  x:\n    container: node:latest\n    steps:\n      - run: echo\n"; }, /^W3 /, /image node:latest/);
await one("A41 a service container image by tag", (w) => { w.files[".github/workflows/s.yml"] = "name: S\non: push\njobs:\n  x:\n    services:\n      db:\n        image: postgres:16\n    steps:\n      - run: echo\n"; }, /^W3 /, /image postgres:16/);
await one("A42 the app key is also a secret of ANOTHER environment (one without the default-branch rule)", (w) => { w.otherEnvs.preview = { secrets: ["TRUSTED_STATUS_APP_KEY"] }; }, /^E2 /, /environment preview/);
await one("A43 the app key is an organization secret on the SECOND page of the list", (w) => { w.orgSecrets = [...Array.from({ length: 100 }, (_, i) => `OTHER_${i}`), "TRUSTED_STATUS_APP_KEY"]; }, /^E2 /, /organization secret/);
await test("A44 a pinned container image (@sha256 digest) and a pinned local action pass W3", async () => {
  const w = world();
  w.files[".github/workflows/c.yml"] = "name: C\non: push\njobs:\n  x:\n    container:\n      image: node@sha256:" + "a".repeat(64) + "\n    steps:\n      - uses: ./tools/ok\n";
  w.files["tools/ok/action.yml"] = "name: ok\nruns:\n  using: composite\n  steps:\n    - uses: actions/cache@0057852bfaa89a56745cba8c7296529d2fc39830\n";
  allPass(await run(w));
});
await test("U6 a ruleset with an EMPTY bypass list read WITHOUT a token: B3 UNVERIFIED (GitHub may show [] for a list it hides)", async () => {
  const cs = find(await run(rulesetWorld([]), { hasToken: false }), /^B3 /);
  assert(cs.length === 2 && cs.every((c) => c.result === "UNVERIFIED"), cs.map((c) => `${c.result} ${c.detail}`).join(" | "));
});
await test("U7 a local action the audit can't read: W3 UNVERIFIED, never PASS", async () => {
  const w = world(); w.files[".github/workflows/ci.yml"] = CI_TEXT + "      - uses: ./missing/act\n";
  const res = await run(w);
  assert(find(res, /^W3 missing\/act\/action\.yml readable/).some((c) => c.result === "UNVERIFIED") && !res.enforced, res.checks.filter((c) => /^W3/.test(c.id)).map((c) => `${c.result} ${c.id}`).join("; "));
});
await test("U1 without a token: admin-only settings are UNVERIFIED, never PASS; NOT PROVEN; exit 3", async () => {
  const res = await run(world(), { hasToken: false });
  for (const re of [/^V1 /, /^B4 /, /^B5 /, /^B6 /, /^B7 /, /^E2 /]) {
    const cs = find(res, re);
    assert(cs.length && cs.every((c) => c.result === "UNVERIFIED"), `${re}: ${cs.map((c) => c.result).join(",") || "missing"}`);
  }
  assert(!res.enforced && A.exitCode(res) === 3 && /NOT PROVEN/.test(A.formatReport(R, res)), "claimed enforced without the evidence");
});
await test("U2 the repository can't be read: FAIL, nothing else claimed", async () => {
  const w = world(); w.fail[`^/repos/${R.replace("/", "\\/")}$`] = 503;
  const res = await run(w);
  assert(res.checks.length === 1 && res.checks[0].result === "FAIL" && !res.enforced, JSON.stringify(res.checks));
});
await test("U3 classic protection details unreadable (HTTP 403): the affected checks are UNVERIFIED, not PASS", async () => {
  const w = world(); w.fail["/branches/main/protection$"] = 403;
  const res = await run(w);
  for (const re of [/^B5 \[main\]/, /^B6 \[main\]/, /^B7 \[main\]/]) { const cs = find(res, re); assert(cs.length && cs.every((c) => c.result === "UNVERIFIED"), `${re}: ${cs.map((c) => c.result)}`); }
  assert(!res.enforced, "enforced despite unreadable protection");
});
await test("U4 no app id given: an unbound trusted status is a WARN (spoofable), never PASS", async () => {
  const w = world(); unbind(w);
  const b2 = find(await run(w, { appId: null }), /^B2 /);
  assert(b2.length === 2 && b2.every((c) => c.result === "WARN" && /spoof-proof/.test(c.detail)), b2.map((c) => `${c.result} ${c.detail}`).join(" | "));
});
await test("U5 a ruleset whose bypass list isn't visible (no access): B3 UNVERIFIED, never PASS", async () => {
  const w = rulesetWorld([]); w.rulesets["7"] = { id: 7 }; // bypass_actors omitted, as GitHub does without access
  const cs = find(await run(w), /^B3 /);
  assert(cs.length === 2 && cs.every((c) => c.result === "UNVERIFIED"), cs.map((c) => `${c.result} ${c.detail}`).join(" | "));
});
await test("G1 read-only by construction: the audit issues only GET requests", async () => {
  const calls = []; await run(world(), { calls });
  assert(calls.length > 15 && calls.every((c) => c.startsWith("GET ")), calls.filter((c) => !c.startsWith("GET ")).join(", "));
});
await test("G2 the real API client refuses any method other than GET (before any network call)", async () => {
  let fetched = false;
  const get = A.githubApi({ token: "x", fetchImpl: async () => { fetched = true; return { status: 200, json: async () => ({}) }; } });
  let refused = false;
  try { await get("/repos/a/b", "PATCH"); } catch (e) { refused = /read-only/.test(e.message); }
  assert(refused && !fetched, `refused=${refused} fetched=${fetched}`);
});
await test("G3 a FULL audit through the real client: the token goes only into the Authorization header and never into the report; a non-fingerprint variable value is never printed", async () => {
  const token = "ghp_" + "s".repeat(36);
  const secretish = "not-a-fingerprint-" + "x".repeat(20);
  const w = world(); w.variables.SEAL_OWNER_KEY = secretish; w.envVariables.SEAL_OWNER_KEY = secretish;
  const fake = fakeApi(w);
  const auth = new Set();
  const get = A.githubApi({ token, base: "", fetchImpl: async (url, init) => { auth.add(init.headers.Authorization); const r = await fake(url); return { status: r.status, json: async () => r.json }; } });
  const res = await A.audit({ get, yaml, repo: R, hasToken: true, appId: String(APP), expectedBlobs: reviewed(), pin: PIN });
  const text = A.formatReport(R, res);
  assert(res.checks.length > 20, `the audit stopped early (${res.checks.length} checks)`);
  assert(auth.size === 1 && auth.has(`Bearer ${token}`), "Authorization header");
  assert(!text.includes(token) && !text.includes(secretish), "a secret value appears in the report");
});
await test("G4 blobSha matches git's blob id (CRLF normalized like git stores it)", async () => {
  assert(A.blobSha("hello\n") === "ce013625030ba8dba906f756967f9e9ca394464a", A.blobSha("hello\n"));
  assert(A.blobSha("hello\r\n") === A.blobSha("hello\n"), "CRLF not normalized");
});
await test("Y1 workflowEvents reads every form of \"on\" (string, list, mapping, YAML 1.1 true key)", async () => {
  const ev = (t) => A.workflowEvents(yaml.load(t));
  assert(ev("on: push\n").join() === "push" && ev("on: [a, b]\n").join() === "a,b" && ev("on:\n  x:\n  y:\n").join() === "x,y" && ev("\"on\": [z]\n").join() === "z", "forms");
  assert(A.workflowEvents({ true: { pull_request_target: null } }).join() === "pull_request_target", "YAML 1.1 key");
});
await test("Y2 usesRefs finds uses: in steps, flow mappings, reusable-workflow jobs and composite actions", async () => {
  const u = A.usesRefs(yaml.load("jobs:\n  a:\n    uses: o/r/.github/workflows/w.yml@v1\n  b:\n    steps:\n      - { uses: x/y@v2 }\n      - uses: ./local\nruns:\n  steps:\n    - uses: c/d@v3\n"));
  assert(u.join() === "o/r/.github/workflows/w.yml@v1,x/y@v2,./local,c/d@v3", u.join());
});
await test("Y3 unpinnedReason: full SHA and ./local are fine; tags, branches, short SHAs and docker tags are not; docker by digest is", async () => {
  assert(A.unpinnedReason("a/b@" + "f".repeat(40)) === null && A.unpinnedReason("./x") === null && A.unpinnedReason("docker://alpine@sha256:" + "0".repeat(64)) === null, "fine ones");
  for (const r of ["a/b@v4", "a/b@main", "a/b@abc1234", "docker://alpine:3", "a/b"]) assert(A.unpinnedReason(r), r);
});

console.log(`\nenforcement-audit: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
