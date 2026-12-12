# Change control: owner-signed seals (Phase 6, hardened in 6.1 and 6.2)

A **seal** is the owner's OpenSSH signature over a six-line **statement**:

```
cosmeo-seal-v3
commit: <the commit the owner reviewed>
manifest-sha256: <SHA-256 of trust/manifest.json, the SHA-256 of every tracked file>
trust-root-sha256: <SHA-256 of trust/allowed_signers.json>
trust-root-change: none | bootstrap | rotation from <old> | recovery from <old>
workflows: unchanged | changed <SHA-256 of the .github/ files>
```

**On the way into `integration/combine` or `main`, the trusted workflow checks
that:**

- the files match the manifest;
- the statement describes exactly these files, this trust root and these
  workflows;
- the statement is signed by a key the **trusted reference** allows;
- the change is the reviewed commit, plus only the statement and its
  signature;
- the reviewed commit **contains** the trusted reference, so an older sealed
  state can't be promoted again.

The trusted reference is the pull request's base, a commit that is already
on GitHub.

SHA-256 detects changes; it does not stop edits. The boundary is:

- **who may sign**: the reference's trust root, and, for bootstrap and
  recovery only, the owner's **pin**, the repository variable
  `SEAL_OWNER_KEY`, which only an admin can set;
- **which code judges**: the default branch's trusted workflow and tools,
  plus the base's checker and verifier;
- **where the owner signs**: on a device the agent can't reach (see
  "Signing").

## Who can do what

| | Agent | Owner | GitHub |
|---|---|---|---|
| Edit, test, commit locally; build the manifest; print the statement | yes | yes | |
| Sign a statement | **no**: has no key or passphrase; the repository's tool has no signing code | yes, on a separate device | |
| Push, merge, set variables, environments and branch protection | **no** | yes | enforces |
| Choose the trusted keys, the trusted workflow, the checker | **no** | through sealed, reviewed pull requests | runs the default branch's trusted workflow |

## Files

| File | What it is |
|---|---|
| `scripts/seal.mjs` | Builds manifests, prints statements and verifies seals. It verifies SSH signatures itself and has no key or passphrase code. |
| `scripts/trusted-checks.mjs` | The trusted workflow's tools, run from the default branch. They identify the pull request, lint its workflow changes and post the status. |
| `.github/workflows/trusted-checks.yml` | **The trusted check** (below). |
| `.github/workflows/ci.yml`, step "Seal" | The same seal check using the reference's verifier. A pull request can edit this file, so it is **not** trusted. It also checks pushes. |
| `trust/allowed_signers.json` | The trust root: `{ format: "cosmeo-seal-signers-v2", signers: [{ name, fingerprint, publicKey: "ssh-ed25519 …" }] }`, in canonical form. |
| `trust/manifest.json`, `trust/seal-statement.txt`, `trust/seal-statement.txt.sig` | The manifest, the statement and its signature. The sealing commit adds only the last two. |
| `tests/worker/seal.test.mjs` | The adversarial tests, listed in its header. |

## The trusted check (`trusted-checks.yml`)

**Why `workflow_run`.** Since 2 December 2026 GitHub blocks
`pull_request_target` by default in public repositories (changelog
2026-12-02). Blocked runs "won't execute", so the old `protection.yml` would
never have checked anything.

`workflow_run` runs **after** CI completes, **from the default branch**, so a
pull request can't change it. The pull request's files are only read, as git
objects or text, and nothing from it is installed or run.

**The steps:**

1. Check out the default branch's tools (this workflow's own commit) and
   install their dependencies with `--ignore-scripts`.
2. Identify the pull request: exactly one open pull request of **this**
   repository whose head is exactly the commit CI checked. Anything else
   fails closed.
3. Check out the pull request's **base** (the trusted checker and verifier),
   and the pull request (read only, full history, no credentials).
4. **Lint the workflow changes** (below).
5. Run the base's protection checker, then, for `integration/combine` and
   `main`, the base's seal verifier with the pin.
6. Always post one commit status on the pull request's head: context
   **`cosmeo/trusted-checks`**, `success` only if every check passed.

### Spoofing: why a pull request can't fake that status

- **The lint.** Every workflow the pull request **changes or adds** is
  refused if it:
  - grants any `write` permission;
  - declares no top-level permissions;
  - reads `secrets`;
  - mentions the reserved name `cosmeo/trusted-checks`;
  - is triggered by `pull_request_target` or `workflow_run`;
  - uses an action that isn't pinned to a full commit SHA.

  Each of these is a way to post a status; without them, a workflow can't
  post one. Unchanged workflows are already trusted.
- **Timing.** The trusted status is posted after CI completes, as the last
  word on that commit.
- **Remaining gap (until you set up the status app).** A *separate* workflow
  run that started on its own could in principle post later. With
  `GITHUB_TOKEN`, GitHub attributes every status to "GitHub Actions", so the
  source can't tell them apart.

**Spoof-proof mode (recommended before activation):**

1. Create your own GitHub App with "Commit statuses: write" only, and install
   it on this repository.
2. Create the environment **`trusted-checks`** with deployment branches
   limited to the **default branch**.
3. In that environment, add the secret `TRUSTED_STATUS_APP_KEY` (the app's
   private key). As a repository variable, set `TRUSTED_STATUS_APP_ID`.
4. Require the status `cosmeo/trusted-checks` **from that app**.

The workflow then posts with the app's token. Pull-request workflows can't
reach an environment that is limited to the default branch, so they can't
post as that app.

### Changing the workflows

- A seal statement declares `workflows: changed <sha>` for any change under
  `.github/`, so you sign workflow changes explicitly.
- Changing `trusted-checks.yml` itself, or adding privileges to any workflow,
  is refused by the lint. That's deliberate: the trusted check can't approve
  its own weakening.
- To change it anyway:
  1. Review the change.
  2. Merge it with an administrator override of the required status.
  3. Record why in the pull request.

## What makes a seal fail (it fails closed, exit 1)

**Files and manifest:**

- a file is changed, missing or extra;
- the manifest isn't canonical, isn't JSON, has an unknown format, a bad
  hash or an unsafe path;
- a symbolic link or submodule is present.

**Statement and signature:**

- the statement is missing, describes other files, another trust root,
  another kind of trust-root change, or undeclared (or invented) workflow
  changes;
- the signature is missing, isn't an SSH signature, is for another
  namespace, doesn't verify, or is by a key that isn't allowed;
- the statement names a commit that isn't in the history, isn't an ancestor
  of the judged commit, or differs from it in more than the two seal files;
- **the sealed commit doesn't contain the trusted reference** (rollback, or a
  pull request that isn't up to date).

**Trust root and pin:**

- a trust root is malformed (not JSON, not canonical, no keys, a fingerprint
  that isn't the key's, a duplicate key, a key that isn't Ed25519);
- the trust root is removed;
- a trust-root change isn't declared, or isn't signed by the right key (a
  current key for rotation, the pinned key for bootstrap and recovery);
- the pin is malformed;
- once a pin is set: the branch has no trust root, or the base has no
  verifier.

**Reference:**

- the reference isn't on a remote branch.

## Signing (owner only)

### What protects what (honest)

The Windows preflight below proves only one thing: the program you run is
the Microsoft-signed `ssh-keygen` at its fixed System32 path, not a copy
found through `PATH` and not a modified file. It does **not** protect a
signing session in a Windows account where an agent runs.

**A process running as you can:**

- record keystrokes, including your passphrase, with a keyboard hook, or by
  attaching to or injecting into your PowerShell process;
- load a planted PowerShell module from `Documents\WindowsPowerShell\Modules`
  (first in `PSModulePath`, even with `-NoProfile`);
- set `SSH_ASKPASS` / `SSH_ASKPASS_REQUIRE` so that `ssh-keygen` asks a
  program of its choosing for your passphrase;
- swap the statement file or the clipboard just before you sign. You would
  sign the agent's commit, and it could reuse your signature;
- change what a web page shows in a browser it controls (for example the
  agent's browser pane);
- copy the encrypted key file while its drive is mounted;
- use an `ssh-agent` that holds your key.

So: **don't sign in a Windows account where the agent runs.**

### Recommended: sign on a separate device

Use a separate device: another computer, a clean live USB system, or a
device the agent never runs on. Its browser and terminal must be your own.
No repository code is needed.

1. In **that device's browser**, open the pull request on GitHub.
   1. Review it and note its head commit.
   2. Open the "Trusted checks" run.
   3. Copy the statement it prints after "the owner signs exactly this
      statement".
   4. Check that its `commit:` line is the head you reviewed, and that its
      `workflows:` line matches what you expect.
2. Save it as `statement.txt` with LF line endings, then sign:
   `ssh-keygen -Y sign -f <your key> -n cosmeo-seal statement.txt`.
   - Never load the key into `ssh-agent`.
   - Make sure `SSH_ASKPASS` is not set.
3. On GitHub, in that browser, add the two files to the pull request's
   branch as `trust/seal-statement.txt` and `trust/seal-statement.txt.sig`
   ("Add file → Upload files"). Commit only those two.
4. Wait for "Trusted checks" to report `cosmeo/trusted-checks: success`.

A **separate Windows account** on this computer, without admin rights and
where the agent never runs, is a weaker alternative. It blocks the
same-account routes above, but not anything running with administrator
rights or anything that can reach that account's files.

### If you must use this computer (less safe)

Do this in a new `powershell -NoProfile` window, after closing the agent.
Paste the commands from the trusted branch as rendered on GitHub, in your
own browser.

Run the preflight first:

<!-- owner-preflight:start -->
```powershell
function Test-SealSigner {
  param(
    [string]$Path = (Join-Path ([Environment]::SystemDirectory) 'OpenSSH\ssh-keygen.exe'),
    [string]$ExpectedPath = (Join-Path ([Environment]::SystemDirectory) 'OpenSSH\ssh-keygen.exe')
  )
  $full = [IO.Path]::GetFullPath($Path)
  if ($full -ne [IO.Path]::GetFullPath($ExpectedPath)) { throw "REFUSED: $full is not the Windows ssh-keygen ($ExpectedPath)" }
  if (-not (Test-Path -LiteralPath $full -PathType Leaf)) { throw "REFUSED: $full does not exist" }
  $sig = Get-AuthenticodeSignature -LiteralPath $full
  if ($sig.Status -ne 'Valid') { throw "REFUSED: $full signature status is $($sig.Status)" }
  if ($sig.SignerCertificate.Subject -notmatch '(^|, )O=Microsoft Corporation(,|$)') { throw "REFUSED: $full is not signed by Microsoft ($($sig.SignerCertificate.Subject))" }
  "OK: $full, signed by $($sig.SignerCertificate.Subject)"
}
```
<!-- owner-preflight:end -->

```powershell
Test-SealSigner
$SealSigner = Join-Path ([Environment]::SystemDirectory) 'OpenSSH\ssh-keygen.exe'
Remove-Item Env:SSH_ASKPASS, Env:SSH_ASKPASS_REQUIRE -ErrorAction SilentlyContinue
& $SealSigner -Y sign -f E:\cosmeo-seal-key -n cosmeo-seal statement.txt
```

These steps reduce some risks. They don't make this session safe from a
malicious process running as you.

### Your key (once, on the signing device)

`ssh-keygen -t ed25519 -a 100 -C "cosmeo-seal owner" -f <key>`, then
`ssh-keygen -lf <key>.pub`, which prints your **pin** (`SHA256:…`).

Use a long passphrase. Keep the key on the signing device or offline media.

## Activation (owner only, in this order)

1. **Merge Phase 6, 6.1 and 6.2 into `integration/combine`** through a pull
   request. Nothing is enforced yet.
2. **Bring `.github/` to `main`** (the default branch) through a pull request,
   so GitHub runs `trusted-checks.yml`. No `pull_request_target` event
   policy is needed.
3. **Set up spoof-proof mode** (the status app and the `trusted-checks`
   environment, above).
4. **Protect `integration/combine` and `main`:**
   - require a pull request;
   - require **`CI result`** and **`cosmeo/trusted-checks`** (from your app);
   - require branches to be up to date;
   - block force pushes and deletions;
   - don't allow bypassing.
5. **Make your key** on the signing device and **set `SEAL_OWNER_KEY`** to
   its fingerprint.
6. **Bootstrap each branch:** a pull request adding
   `trust/allowed_signers.json` with your entry, sealed as
   `trust-root-change: bootstrap` and signed with the pinned key.

## Rotation and recovery

- **Rotation:**
  1. Change `trust/allowed_signers.json` in a sealed pull request. The
     statement says `rotation from <old trust-root sha>`, and is signed by a
     **current** key.
  2. Add the new key first; remove the old one in a later pull request.
  3. Update `SEAL_OWNER_KEY` to the key you'd use for recovery.
- **Lost key:**
  1. Make a new key and set `SEAL_OWNER_KEY` to it (admin only).
  2. Replace the trust root in a pull request sealed as
     `recovery from <old sha>` and signed by the **new pinned** key.
- **Compromised key:**
  1. Rotate it out immediately.
  2. Repoint `SEAL_OWNER_KEY`.
  3. Review recent merges.
- **The trust root can't be deleted.**

## Updating pinned actions

Every `uses:` is pinned to a full commit SHA with a `# vX.Y.Z` comment.
Test T8 checks this. To update one:

1. Read the action's release notes and diff on GitHub.
2. Resolve the release tag to its commit with
   `git ls-remote https://github.com/<owner>/<action> refs/tags/vX.Y.Z`.
   - If the tag is annotated, use the `^{}` line.
   - Confirm the commit appears in the action's own repository and release.
3. Replace both the SHA and the comment.
4. Changing the trusted workflow's pins counts as changing that workflow
   ("Changing the workflows" above).

Never pin to a fork, or to a SHA you haven't matched to a release.

## Recovery from a failed seal

- **A legitimate change after signing:** rebuild, review and re-sign. A pull
  request that isn't up to date with its base must be updated and re-sealed
  (the rollback rule).
- **An unexpected failure:** treat it as tampering.
  1. The failure names the files, lines or keys involved.
  2. Compare with `git diff <reference> <commit>`.
  3. Restore from the reference on a new branch.

## Threat model and remaining limitations

**What it protects against (each case is tested, see the test file's
header):**

- tampered files, manifests, statements or signatures;
- someone else's key;
- an agent bootstrapping, replacing, removing or "recovering" the trust root;
- rollback to an older sealed state;
- undeclared workflow changes;
- a pull request that weakens the verifier or neuters its own workflows;
- a pull request that adds a workflow able to forge the trusted status (the
  lint);
- substituted signing programs (the preflight);
- unpinned actions.

**What it does not protect against, or what isn't verified yet:**

1. **GitHub behaviour is simulated, not observed.** The tests run the real
   step scripts against a fake GitHub API. Not yet seen on GitHub:
   - that `workflow_run` runs from the default branch for this repository;
   - that `vars` and environment secrets reach it;
   - that statuses posted by your app can be required by source;
   - that an environment limited to the default branch denies pull-request
     workflows.
2. **Without spoof-proof mode**, a separately started workflow run could in
   principle post a status after the trusted one.
3. **Signing on a computer where the agent runs is not safe.** See "What
   protects what". Use a separate device.
4. **The owner signs what they review.** Signing without reviewing defeats
   the seal.
5. **Some files are outside the seal.** Untracked and ignored files aren't
   sealed. Dependencies are pinned by the sealed `package-lock.json`.
