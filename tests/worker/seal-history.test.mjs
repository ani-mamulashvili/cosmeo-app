// Change control on the REAL project history (Phase 6.3, docs/CHANGE_CONTROL.md).
//
// seal.test.mjs proves the seal rules on small throw-away repositories. This
// suite proves them on a disposable clone of THIS repository's own history,
// with the workflows' real step scripts and signatures made by the real
// OpenSSH ssh-keygen (throw-away test keys, never the owner's key):
//   R1–R4   the real pre-Phase-6 base 766b70a (no verifier, no trust root):
//           honest "not enforced" without a pin, fail closed with one
//   B1–B4   bootstrap: only the owner's pinned key, through both workflows
//   X1–X7   attacks on an established trust root: removal, replacement, an
//           undeclared change, a pull request neutering its own workflows and
//           verifier, a file changed after sealing, a replayed signature
//   L1–L5   legitimate paths: a sealed change, rotation, the new key, recovery
//   RB1–RB3 no rollback: an older sealed state, the older bootstrap state, a
//           pull request sealed against an older base
//   WF1–WF2 workflow changes must be declared in the signed statement
//   L6–L8   the trusted workflow's lint on real workflow files
//
// The commit under test is the CURRENT working tree (committed into the clone
// on top of HEAD), so a change to the verifier, the workflows or the lint is
// judged here before it is ever committed.
//
// Needs the full history (it contains 766b70a): CI's "check" job uses
// fetch-depth: 0. A shallow clone fails this suite with a clear message
// instead of skipping it. SEAL_HISTORY_REPO=<checkout> takes the history from
// another checkout of this project (the fault runner's copy has none); the
// files under test still come from this one.
//
// History: these 26 scenarios first ran as an uncommitted script during the
// Phase 6.2 review (26/26, 12 Dec 2026). A safeguard that lives only in a
// scratch folder protects nothing, so Phase 6.3 made it this suite and added X7 and RB3.
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
// The last integration commit before change control existed (PR #3's merge).
const REAL_BASE = "766b70a15ffdcc6ec0146ce3dd1be6b65fbf54e9";
const HISTORY = process.env.SEAL_HISTORY_REPO ? path.resolve(process.env.SEAL_HISTORY_REPO) : REPO;

// Never let an inherited GIT_DIR / GIT_INDEX_FILE / GIT_WORK_TREE (e.g. when run
// from a git hook) point this suite's git commands at the real repository.
for (const k of Object.keys(process.env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|COMMON_DIR|NAMESPACE|CEILING_DIRECTORIES|PREFIX)$/.test(k)) delete process.env[k];

let pass = 0, fail = 0;
function record(label, ok, detail) {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? "\n     " + detail : ""}`);
}
function expect(label, r, code, re) {
  const out = ((r.stdout || "") + (r.stderr || "")).trim();
  const ok = r.status === code && (!re || re.test(out));
  record(label, ok, `exit ${r.status} (expected ${code}); ${out.split("\n").filter(Boolean).slice(-2).join(" | ").slice(0, 300)}`);
}
class SetupError extends Error {}
let inScenarios = false;
function fatal(msg) {
  if (inScenarios) throw new SetupError(msg);
  console.log(`FAIL setup: ${msg}`); console.log(`\nseal-history: 0 passed, 1 failed`); process.exit(1);
}

const gitRaw = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "core.autocrlf=false", "-c", "core.safecrlf=false", ...a], { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
const git = (cwd, ...a) => gitRaw(cwd, ...a).trim();

// ── prerequisites: full history, the real ssh-keygen, a bash, js-yaml ──
try { git(HISTORY, "cat-file", "-e", `${REAL_BASE}^{commit}`); }
catch { fatal(`this checkout lacks commit ${REAL_BASE.slice(0, 7)} (a shallow clone?). Fetch the full history (CI: fetch-depth: 0).`); }

function findSshKeygen() {
  const win = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "OpenSSH", "ssh-keygen.exe");
  if (process.platform === "win32" && fs.existsSync(win)) return win;
  const r = spawnSync("ssh-keygen", ["-?"], { encoding: "utf8" });
  return r.error ? null : "ssh-keygen";
}
function findBash() {
  if (process.platform !== "win32") return "bash";
  const exec = path.resolve(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim());
  return ["../../../bin/bash.exe", "../../../usr/bin/bash.exe"].map((r) => path.resolve(exec, r)).find((p) => fs.existsSync(p)) || null;
}
const SSH = findSshKeygen() || fatal("OpenSSH ssh-keygen not found");
const BASH = findBash() || fatal("bash not found (Git for Windows provides one)");
const yaml = (await import(pathToFileURL(path.join(REPO, "node_modules", "js-yaml", "dist", "js-yaml.mjs")).href)).default;

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "seal-history-"));
const write = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const ENV = (extra) => ({ ...process.env, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`, ...extra });

inScenarios = true;
try {
  // ── a disposable clone of the real history, plus the working tree under test ──
  const C = path.join(TMP, "clone");
  // Every clone pins core.autocrlf=false in its OWN config, so git processes
  // started by the step scripts (which don't use this file's -c options) never
  // rewrite files with CRLF from a global Windows setting.
  // 1. A staging clone whose index receives THIS checkout's working tree
  //    (tracked and new, not ignored), staged by git with the checkout's own
  //    line-ending rule (core.autocrlf), so a Windows working tree (CRLF on
  //    disk, LF in git) yields the blobs a real commit would. Nothing is
  //    written to this checkout: the index and objects are the clone's.
  const STAGE = path.join(TMP, "stage");
  execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", "--no-local", "--no-checkout", HISTORY, STAGE], { stdio: "ignore" });
  // The parent: this checkout's HEAD if the history has it, else the history's own HEAD.
  let headSha = git(REPO, "rev-parse", "HEAD");
  try { git(STAGE, "cat-file", "-e", `${headSha}^{commit}`); } catch { headSha = git(STAGE, "rev-parse", "HEAD"); }
  const common = path.resolve(REPO, git(REPO, "rev-parse", "--git-common-dir"));
  const exclude = path.join(common, "info", "exclude");
  // The checkout's own excludes, plus .claude/ (agent settings, never project files; the fault runner skips it too).
  write(path.join(STAGE, ".git", "info", "exclude"), `${fs.existsSync(exclude) ? fs.readFileSync(exclude, "utf8") : ""}\n/.claude/\n`);
  // Read without this file's -c overrides (they would report "false").
  let autocrlf = "false";
  try { autocrlf = execFileSync("git", ["config", "--get", "core.autocrlf"], { cwd: REPO, encoding: "utf8" }).trim() || "false"; } catch { /* unset */ }
  execFileSync("git", ["-c", `core.autocrlf=${autocrlf}`, "-c", "core.safecrlf=false", "--git-dir", path.join(STAGE, ".git"), "--work-tree", REPO, "add", "-A"], { stdio: "ignore" });
  const tree = git(STAGE, "write-tree");
  const P0 = tree === git(STAGE, "rev-parse", `${headSha}^{tree}`) ? headSha
    : git(STAGE, "commit-tree", tree, "-p", headSha, "-m", "the working tree under test");
  git(STAGE, "update-ref", "refs/heads/under-test", P0);
  // 2. The scenario clone: a fresh clone of the staging clone, checked out at
  //    that commit (every file written by git from its blob).
  execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", "--no-local", "--no-checkout", STAGE, C], { stdio: "ignore" });
  git(C, "checkout", "-q", "-B", "work", P0);
  if (git(C, "status", "--porcelain")) fatal("the scenario clone differs from the commit under test");
  const P = git(C, "rev-parse", "HEAD");
  try { git(C, "merge-base", "--is-ancestor", REAL_BASE, P); } catch { fatal(`the commit under test does not contain ${REAL_BASE.slice(0, 7)}`); }

  const S = await import(pathToFileURL(path.join(C, "scripts", "seal.mjs")).href);
  const TC = await import(pathToFileURL(path.join(C, "scripts", "trusted-checks.mjs")).href);

  // Throw-away keys from the real ssh-keygen (no passphrase: test keys only).
  function sshKey(name) {
    const f = path.join(TMP, `key-${name}`);
    execFileSync(SSH, ["-q", "-t", "ed25519", "-N", "", "-C", `${name}@test`, "-f", f]);
    const line = fs.readFileSync(f + ".pub", "utf8").trim();
    return { name, file: f, line, fp: S.signerEntry(line, name).fingerprint };
  }
  const owner = sshKey("owner"), owner2 = sshKey("owner2"), agent = sshKey("agent");
  const rootOf = (...ks) => S.canonicalSigners(ks.map((k) => S.signerEntry(k.line, k.name)));

  const pushed = (ref, sha) => git(C, "update-ref", `refs/remotes/origin/${ref}`, sha);
  const head = () => git(C, "rev-parse", "HEAD");
  const stepOf = (sha, file, job, match) => {
    const doc = yaml.load(git(C, "show", `${sha}:.github/workflows/${file}`));
    const step = doc?.jobs?.[job]?.steps?.find((s) => match.test(s.name || ""));
    if (!step?.run) throw new Error(`no step ${match} in ${file} job ${job} at ${sha.slice(0, 7)}`);
    return step;
  };
  // The step's own env: mapping, with GitHub's ${{ … }} expressions filled in
  // from `ctx`. An expression the scenario doesn't provide fails the run
  // (never silently empty), so editing the env: mapping is tested too, not
  // only the run: text.
  const renderEnv = (step, ctx) => Object.fromEntries(Object.entries(step.env || {}).map(([k, v]) => [k, String(v).replace(/\$\{\{\s*([^}]+?)\s*\}\}/g, (_, expr) => {
    if (!Object.prototype.hasOwnProperty.call(ctx, expr)) throw new Error(`step env ${k} uses \${{ ${expr} }}, which this suite doesn't model`);
    return ctx[expr];
  })]));
  // The trusted workflow runs from the DEFAULT branch (here: the commit under
  // test, standing in for main after activation) with the PR's BASE checked
  // out as the trusted checker.
  function trusted(baseSha, prSha, pin) {
    const job = fs.mkdtempSync(path.join(TMP, "job-"));
    const t = path.join(job, "trusted"), p = path.join(job, "pr");
    for (const [d, sha] of [[t, baseSha], [p, prSha]]) { execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", "--shared", "--no-checkout", C, d], { stdio: "ignore" }); git(d, "checkout", "-q", sha); }
    const step = stepOf(P, "trusted-checks.yml", "trusted", /seal verifier/);
    const script = path.join(job, "step.sh");
    fs.writeFileSync(script, step.run);
    // As on GitHub: the checkouts sit side by side (path: trusted, path: pr) and the step runs in its working-directory.
    const cwd = path.resolve(job, step["working-directory"] || ".");
    if (!fs.existsSync(cwd)) throw new Error(`the seal step's working-directory ${step["working-directory"]} doesn't exist in the job`);
    return spawnSync(BASH, [script], { cwd, encoding: "utf8", env: ENV(renderEnv(step, { "vars.SEAL_OWNER_KEY": pin || "" })) });
  }
  // ci.yml's own Seal step, taken from the PR (a PR can edit it: not trusted).
  function ciPR(baseSha, prSha, pin) {
    const step = stepOf(prSha, "ci.yml", "check", /^Seal/);
    const script = path.join(TMP, "ci-seal.sh");
    fs.writeFileSync(script, step.run);
    git(C, "checkout", "-q", "--detach", prSha);
    const env = renderEnv(step, {
      "github.event_name": "pull_request", "github.base_ref": "integration/combine",
      "github.event.pull_request.base.sha": baseSha, "github.event.pull_request.head.sha": prSha,
      "github.ref": "refs/pull/1/merge", "github.event.before": "", "vars.SEAL_OWNER_KEY": pin || "",
    });
    return spawnSync(BASH, [script], { cwd: C, encoding: "utf8", env: ENV({ RUNNER_TEMP: TMP, ...env }) });
  }
  /** The agent's part (change + manifest), then the owner's: the helper's statement, signed by the real ssh-keygen. */
  function change(branch, from, edit, signer, statementEdit = (s) => s, extra = []) {
    git(C, "checkout", "-q", "-B", branch, from);
    edit();
    execFileSync(process.execPath, [path.join(C, "scripts", "seal.mjs"), "manifest"], { cwd: C, stdio: "ignore" });
    git(C, "add", "-A"); git(C, "commit", "-q", "--allow-empty", "-m", `${branch}: change`);
    const c = head();
    pushed("integration/combine", from);
    const h = spawnSync(process.execPath, [path.join(C, "scripts", "seal.mjs"), "statement", "--reference", from, "--commit", c, ...extra], { cwd: C, encoding: "utf8" });
    // The helper refuses a commit without a trust root; an attacker signs a hand-made statement instead.
    let st = h.status === 0 ? h.stdout : S.buildStatement({ commit: c, digest: "0".repeat(64), rootSha: "0".repeat(64), change: "none", workflows: "unchanged" });
    st = statementEdit(st);
    write(path.join(C, S.STATEMENT_PATH), st);
    fs.rmSync(path.join(C, S.SIG_PATH), { force: true });
    execFileSync(SSH, ["-Y", "sign", "-f", signer.file, "-n", "cosmeo-seal", path.join(C, S.STATEMENT_PATH)], { stdio: "ignore" });
    git(C, "add", "-A"); git(C, "commit", "-q", "-m", `${branch}: seal`);
    return head();
  }

  // ── S0: the trusted seal step's wiring (what the scenarios below can't see) ──
  {
    const st = stepOf(P, "trusted-checks.yml", "trusted", /seal verifier/);
    const doc = yaml.load(git(C, "show", `${P}:.github/workflows/trusted-checks.yml`));
    const later = JSON.stringify(doc.jobs.trusted.steps.slice(doc.jobs.trusted.steps.indexOf(st) + 1));
    const cond = String(st.if || "");
    const problems = [
      st.id !== "seal" && `id is ${st.id}`,
      !(/integration\/combine/.test(cond) && /'main'/.test(cond)) && `if: doesn't cover both promotion branches (${cond || "no condition"})`,
      st["working-directory"] !== "trusted" && `working-directory is ${st["working-directory"]}, not the base checkout`,
      String(st.env?.PIN || "").replace(/\s/g, "") !== "${{vars.SEAL_OWNER_KEY}}" && `env PIN is ${JSON.stringify(st.env?.PIN)}`,
      !/steps\.seal\./.test(later) && "no later step reads the seal step's outcome",
    ].filter(Boolean);
    record("S0 the trusted seal step is wired: id seal, both promotion branches, the base checkout, PIN from SEAL_OWNER_KEY, its outcome reported", !problems.length, problems.join("; "));
  }

  // ── R: the real base 766b70a (no verifier, no trust root) ──
  pushed("integration/combine", REAL_BASE);
  expect("R1 the change-control PR against the real base 766b70a, no pin: NOT ENFORCED (honest pre-activation state)", ciPR(REAL_BASE, P, ""), 0, /NOT ENFORCED/);
  expect("R2 same, with the owner's key pinned: refused (no unsealed promotion once pinned)", ciPR(REAL_BASE, P, owner.fp), 1, /must carry the trust root/);
  expect("R3 the trusted workflow's seal step on the real base 766b70a, no pin: nothing to check yet", trusted(REAL_BASE, P, ""), 0, /no seal verifier yet/);
  expect("R4 the trusted workflow's seal step on the real base 766b70a, pin set: fails closed (base has no verifier)", trusted(REAL_BASE, P, owner.fp), 1, /pinned, but the base branch has no seal verifier/);

  // From here the commit under test stands for the merged base (verifier, no trust root yet).
  pushed("integration/combine", P);
  // ── B: bootstrap ──
  const agentBoot = change("agent-boot", P, () => write(path.join(C, S.SIGNERS_PATH), rootOf(agent)), agent);
  expect("B1 the agent bootstraps its own key, no pin: refused by the base's trusted verifier", trusted(P, agentBoot, ""), 1, /needs the owner's pinned key/);
  expect("B2 the agent bootstraps its own key, owner pinned: refused", trusted(P, agentBoot, owner.fp), 1, /only the owner's pinned key .* may bootstrap/);
  const T = change("owner-boot", P, () => write(path.join(C, S.SIGNERS_PATH), rootOf(owner)), owner);
  expect("B3 the owner's bootstrap, signed with the real ssh-keygen by the pinned key: BOOTSTRAP", trusted(P, T, owner.fp), 0, /Seal BOOTSTRAP .*signed by owner/);
  expect("B4 the same bootstrap through ci.yml (the reference's own verifier): BOOTSTRAP", ciPR(P, T, owner.fp), 0, /Verifier: the reference's own copy[\s\S]*Seal BOOTSTRAP/);
  pushed("integration/combine", T);

  // ── X: attacks on the established trust root ──
  const removal = change("remove-root", T, () => git(C, "rm", "-q", S.SIGNERS_PATH), owner);
  expect("X1 a PR removing the trust root (even owner-signed): refused", trusted(T, removal, owner.fp), 1, /removes the trust root/);
  const swap = change("swap-root", T, () => write(path.join(C, S.SIGNERS_PATH), rootOf(agent)), agent);
  expect("X2 a PR replacing the trust root with the agent's key, agent-signed: refused", trusted(T, swap, owner.fp), 1, /not in the trusted reference's trust root/);
  const silent = change("silent-swap", T, () => write(path.join(C, S.SIGNERS_PATH), rootOf(owner, agent)), owner, (s) => s.replace(/trust-root-change: .*/, "trust-root-change: none"));
  expect("X3 an undeclared trust-root change signed by the owner (statement says none): refused", trusted(T, silent, owner.fp), 1, /needs "trust-root-change: rotation/);
  const GUT = "export function verifySeal({ files, refRoot, refWorkflows, pin, bootstrapOk = false, bindCommit, head }) {";
  const neutered = change("neuter", T, () => {
    for (const f of ["trusted-checks.yml", "ci.yml"]) { const p = path.join(C, ".github", "workflows", f); write(p, fs.readFileSync(p, "utf8").replace(/node (scripts\/seal\.mjs|"\$VERIFIER") verify[^\n]*/g, "echo skipped")); }
    const v = path.join(C, "scripts", "seal.mjs");
    const src = fs.readFileSync(v, "utf8");
    // Checked: if the verifier's signature line moves, this attack must not silently become a no-op.
    if (!src.includes(GUT)) throw new Error("X4 setup: the verifySeal anchor is gone; update GUT to the new signature");
    write(v, src.replace(GUT, "export function verifySeal() { return { status: \"verified\", change: \"none\", workflows: \"unchanged\", commit: \"0\".repeat(40), signer: \"x\", fingerprint: \"x\", digest: \"0\".repeat(12), files: 0 };\n}\nexport function unused({ files, refRoot, refWorkflows, pin, bootstrapOk = false, bindCommit, head }) {"));
    write(path.join(C, "worker", "backdoor.js"), "export const x = 1;\n");
  }, agent);
  expect("X4 a PR that neuters its own workflows and verifier, agent-signed: the base's trusted workflow refuses", trusted(T, neutered, owner.fp), 1, /not in the trusted reference's trust root/);
  expect("X5 the same PR through its OWN (neutered) ci.yml step: passes, which is why only the trusted workflow counts", ciPR(T, neutered, owner.fp), 0, /skipped/);
  const legit = change("legit", T, () => write(path.join(C, "docs", "scenario.md"), "a legitimate change\n"), owner);
  git(C, "checkout", "-q", "-B", "tampered", legit);
  write(path.join(C, "src", "main.jsx"), fs.readFileSync(path.join(C, "src", "main.jsx"), "utf8") + "\n// after sealing\n");
  git(C, "commit", "-qam", "after sealing");
  expect("X6 a commit changing a file after the owner sealed: refused", trusted(T, head(), owner.fp), 1, /changed \(1\): src\/main\.jsx|differs from the sealed commit/);
  // X7: a valid owner signature replayed onto a different change.
  git(C, "checkout", "-q", "-B", "replay", T);
  write(path.join(C, "worker", "replayed.js"), "export const y = 2;\n");
  execFileSync(process.execPath, [path.join(C, "scripts", "seal.mjs"), "manifest"], { cwd: C, stdio: "ignore" });
  for (const f of [S.STATEMENT_PATH, S.SIG_PATH]) write(path.join(C, f), git(C, "show", `${legit}:${f}`) + "\n");
  git(C, "add", "-A"); git(C, "commit", "-q", "-m", "reuse the owner's signature from another change");
  expect("X7 the owner's valid signature from another sealed change, replayed onto a new change: refused", trusted(T, head(), owner.fp), 1, /SEAL FAILED: trust\/seal-statement\.txt doesn't describe these files/);

  // ── L: legitimate owner paths ──
  expect("L1 an owner-sealed change (real ssh-keygen): verified by the trusted workflow", trusted(T, legit, owner.fp), 0, /Seal verified \(trust-root-change: none; workflows: unchanged\).*signed by owner/);
  const rot = change("rotate", T, () => write(path.join(C, S.SIGNERS_PATH), rootOf(owner, owner2)), owner);
  expect("L2 rotation (add owner2), declared, signed by the current owner key: verified", trusted(T, rot, owner.fp), 0, /verified \(trust-root-change: rotation from/);
  pushed("integration/combine", rot);
  const by2 = change("by-owner2", rot, () => write(path.join(C, "docs", "by2.md"), "x\n"), owner2);
  expect("L3 after rotation, the new key alone seals a change: verified", trusted(rot, by2, owner2.fp), 0, /signed by owner2/);
  const rec = change("recover", T, () => write(path.join(C, S.SIGNERS_PATH), rootOf(owner2)), owner2, (s) => s, ["--recovery"]);
  expect("L4 recovery after a lost key: the owner pins owner2, which replaces the root and signs: verified", trusted(T, rec, owner2.fp), 0, /verified \(trust-root-change: recovery from/);
  expect("L5 the same recovery without the pin set to owner2: refused", trusted(T, rec, owner.fp), 1, /only the owner's pinned key .* may recover/);

  // ── RB: no rollback ──
  const newer = change("newer", legit, () => write(path.join(C, "docs", "newer.md"), "a later app change\n"), owner);
  pushed("integration/combine", newer);
  const restore = (name, from, oldSha) => { git(C, "checkout", "-q", "-B", name, from); git(C, "read-tree", "-u", "--reset", oldSha); git(C, "commit", "-qm", `restore the older sealed state ${oldSha.slice(0, 7)}`); return head(); };
  const rb1 = restore("rollback-1", newer, legit);
  expect("RB1 a PR restoring the exact older sealed state (same root, same workflows) on top of a newer base: refused by the rollback rule", trusted(newer, rb1, owner.fp), 1, /does not contain the trusted reference .*rollback refused/);
  const rb2 = restore("rollback-2", newer, T);
  expect("RB2 a PR restoring the older bootstrap state: refused (its statement declares a trust-root change the base doesn't allow)", trusted(newer, rb2, owner.fp), 1, /says "trust-root-change: bootstrap"/);
  expect("RB3 a PR sealed against an older base (not up to date with the newer base): refused until updated and re-sealed", trusted(newer, legit, owner.fp), 1, /does not contain the trusted reference/);

  // ── WF: workflow changes are declared ──
  pushed("integration/combine", legit);
  const wfc = change("ci-edit", legit, () => { const p = path.join(C, ".github", "workflows", "ci.yml"); write(p, fs.readFileSync(p, "utf8").replace("name: CI\n", "name: CI\n# reviewed CI tweak\n")); }, owner);
  expect("WF1 a sealed CI change, declared \"workflows: changed\" by the helper: verified", trusted(legit, wfc, owner.fp), 0, /workflows: changed/);
  const wfHidden = change("ci-hidden", legit, () => { const p = path.join(C, ".github", "workflows", "ci.yml"); write(p, fs.readFileSync(p, "utf8").replace("name: CI\n", "name: CI\n# hidden tweak\n")); }, owner, (st) => st.replace(/workflows: changed [0-9a-f]{64}/, "workflows: unchanged"));
  expect("WF2 the same CI change signed as \"workflows: unchanged\": refused", trusted(legit, wfHidden, owner.fp), 1, /line 6 is "workflows: unchanged"/);

  // ── L6–L8: the trusted workflow's lint on real workflow files ──
  const lintAt = (baseSha, prSha) => {
    const j = fs.mkdtempSync(path.join(TMP, "lint-"));
    for (const [d, sha] of [["b", baseSha], ["p", prSha]]) { execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", "--shared", "--no-checkout", C, path.join(j, d)], { stdio: "ignore" }); git(path.join(j, d), "checkout", "-q", sha); }
    return TC.lintWorkflows(path.join(j, "b"), path.join(j, "p"), yaml);
  };
  const asResult = (problems) => ({ status: problems.length ? 1 : 0, stdout: problems.join("\n") || "no problems", stderr: "" });
  expect("L6 the workflow lint on the real CI change: nothing to refuse", asResult(lintAt(legit, wfc)), 0, /no problems/);
  const spoofSha = change("spoof", legit, () => write(path.join(C, ".github", "workflows", "spoof.yml"), "name: Spoof\non: [pull_request]\npermissions:\n  statuses: write\njobs:\n  x:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo cosmeo/trusted-checks\n"), agent);
  const l7 = lintAt(legit, spoofSha);
  record("L7 the workflow lint on a real PR adding a status-forging workflow: refused for BOTH the write permission and the reserved name",
    l7.some((p) => /spoof\.yml.*statuses: write/.test(p)) && l7.some((p) => /spoof\.yml.*reserved status name/.test(p)), l7.join(" | ").slice(0, 300));
  git(C, "checkout", "-q", "-B", "edit-trusted", legit);
  const tp = path.join(C, ".github", "workflows", "trusted-checks.yml");
  write(tp, fs.readFileSync(tp, "utf8") + "\n# weaken me\n");
  git(C, "commit", "-qam", "edit trusted");
  const l8 = lintAt(legit, head());
  record("L8 the workflow lint on a real PR editing the trusted workflow itself: refused (it needs the owner's override)",
    l8.some((p) => /trusted-checks\.yml/.test(p)), l8.join(" | ").slice(0, 300));
} catch (e) {
  record(e instanceof SetupError ? `setup: ${e.message}` : "setup or scenario crashed", false, (e && e.stack || String(e)).split("\n").slice(0, 4).join(" | "));
} finally {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* best effort */ }
}

console.log(`\nseal-history: ${pass} passed, ${fail} failed`);
// 29 checks (S0 + 28 scenarios): a run that silently does fewer is a failure too.
process.exit(fail || pass < 29 ? 1 : 0);
