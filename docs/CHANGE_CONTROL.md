# Change control: owner-signed seals (Phase 6, hardened in 6.1)

A **seal** is the owner's OpenSSH signature over a five-line **statement**:

```
cosmeo-seal-v2
commit: <the commit the owner reviewed>
manifest-sha256: <SHA-256 of trust/manifest.json, the SHA-256 of every tracked file>
trust-root-sha256: <SHA-256 of trust/allowed_signers.json>
trust-root-change: none | bootstrap | rotation from <old> | recovery from <old>
```

**On the way into `integration/combine` or `main`, a verifier checks that:**

- the files match the manifest;
- the statement describes exactly these files and this trust root;
- the statement is signed by a key that the **trusted reference** allows;
- the change is the reviewed commit, plus only the statement and its
  signature.

The trusted reference is the pull request's base, a commit that is already
on GitHub.

**What "trusted" means here:**

- **Who may sign** is decided by the reference's trust root, and, for
  bootstrap and recovery only, by the owner's **pin**. The pin is the
  fingerprint of the owner's key, stored in the GitHub repository variable
  `SEAL_OWNER_KEY`. Only a repository admin can set it, and no change can
  touch it.
- **Which verifier judges a change** is the base's own copy, run by the
  trusted workflow from the default branch. The change's own copy and its
  own workflows don't decide anything.
- **What gets signed** is decided by the owner. The owner signs with the
  operating system's `ssh-keygen`, checked by the preflight below. This
  repository's code never touches the private key or the passphrase.

SHA-256 detects changes; it does not stop edits. The boundary is that the
agent doing the work has no key, no passphrase, no GitHub admin rights and
no way to push. It also can't change the trust root, the pin or the trusted
workflow without the owner.

## Who can do what

| | Agent | Owner | GitHub |
|---|---|---|---|
| Edit, test, commit locally; build the manifest; print the statement | yes | yes | |
| Sign a statement | **no**: has no key or passphrase; the repository's tool has no signing code | yes, with the Microsoft-signed `ssh-keygen` | |
| Push, merge, set repository variables, branch protection | **no** | yes | enforces |
| Choose the trusted keys | **no**: the reference's trust root and the owner's pin decide | bootstrap, rotation and recovery, each signed and declared | runs the base's verifier |

## Files

| File | What it is |
|---|---|
| `scripts/seal.mjs` | Builds manifests, prints statements and verifies seals. It verifies SSH signatures itself, using no extra packages, and has **no** key or passphrase code. |
| `trust/allowed_signers.json` | The trust root: `{ "format": "cosmeo-seal-signers-v2", "signers": [{ "name", "fingerprint", "publicKey": "ssh-ed25519 …" }] }`, in canonical form. |
| `trust/manifest.json` | The SHA-256 of every tracked file except the three seal files. |
| `trust/seal-statement.txt`, `trust/seal-statement.txt.sig` | The statement and its signature (`ssh-keygen -Y sign -n cosmeo-seal`). The sealing commit adds only these two files on top of the reviewed commit. |
| `.github/workflows/protection.yml` | **The trusted check.** For pull requests, GitHub runs it from the default branch. The base's verifier, with the base's trust root and the pin, reads the pull request's commit (it never runs it). |
| `.github/workflows/ci.yml`, step "Seal" | The same check, using the reference's copy of the verifier. A pull request can edit this file, so it is **not** the trusted check; it also checks pushes. |
| `tests/worker/seal.test.mjs` | Adversarial tests S1–S14, B1–B7, R1–R8, K1–K6 and E1–E11. |

## What makes a seal fail (it fails closed, exit 1)

**Files and manifest:**

- a file is changed, missing or extra;
- the manifest is not canonical or has an unsafe path;
- a symbolic link or submodule is present.

**Statement and signature:**

- the statement is missing, or describes other files, another trust root or
  another kind of change;
- the signature is missing, isn't an SSH signature, is for another
  namespace, doesn't verify, or is by a key that isn't allowed;
- the statement names a commit that isn't in the history, isn't an ancestor
  of the judged commit, or differs from it in more than the two seal files.

**Trust root and pin:**

- the reference's trust root, or the change's, is malformed (not canonical,
  no keys, a fingerprint that isn't the key's, a duplicate key, a key that
  isn't Ed25519);
- the trust root is removed;
- a changed trust root isn't declared as `rotation from <old>` or
  `recovery from <old>`;
- a bootstrap or recovery isn't signed by the pinned key;
- the pin is malformed;
- the pin is set while the branch still has no trust root;
- the pin is set while the base has no verifier (the trusted workflow).

**Reference:**

- the reference isn't on a remote branch.

## Signing (owner only, on your own machine)

Do this in a new, clean PowerShell window: run `powershell -NoProfile`.
Paste the commands from **GitHub's rendered copy of this file on the trusted
branch**, not from a local file, because the agent can change local files.

**1. Preflight.** This proves the signer is the Microsoft-signed Windows
`ssh-keygen` at its fixed location, *before* you type a passphrase. It never
looks `ssh-keygen` up through `PATH`.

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
```

**2. Your key**, made once. Keep it off this computer if you can, for
example on a USB stick or in a password manager:

```powershell
& $SealSigner -t ed25519 -a 100 -C "cosmeo-seal owner" -f E:\cosmeo-seal-key
& $SealSigner -lf E:\cosmeo-seal-key.pub
```

- `-a 100` makes guessing the passphrase slow.
- The second command prints your fingerprint (`SHA256:…`). It is your
  **pin**.

**3. Sign a change:**

1. On GitHub, review the pull request and copy its **head commit**.
2. Get the statement from the pull request's "Protection (trusted checker)"
   log. On an unsealed pull request it prints `the owner signs exactly this
   statement`. Check that its `commit:` line is the commit you reviewed, and
   save it as `statement.txt` with LF line endings.
3. Sign it:
   ```powershell
   & $SealSigner -Y sign -f E:\cosmeo-seal-key -n cosmeo-seal statement.txt
   ```
   It asks for **your** passphrase, and writes `statement.txt.sig`.
4. Copy the two files to `trust/seal-statement.txt` and
   `trust/seal-statement.txt.sig`. Commit **only those two**, then push.

`node scripts/seal.mjs statement --commit <sha> --reference <base>` prints
the same statement locally. That is a convenience: a wrong statement can only
be refused, never accepted.

## Activation (owner only, in this order)

1. **Merge Phase 6 + 6.1 into `integration/combine`** through a pull
   request. CI says `NOT ENFORCED`, which is expected.
2. **Bring `.github/` to `main`** through a pull request, so GitHub runs
   `protection.yml`, the trusted workflow, for pull requests. Until this is
   done, only `ci.yml` checks seals, and a pull request can edit it.
3. **Protect both branches** (Settings → Branches, or Rules):
   - require a pull request;
   - require the status checks **`CI result`** and **`Protection (trusted
     checker)`**, the latter only once it has actually run;
   - require branches to be up to date;
   - block force pushes and deletions;
   - don't allow bypassing.
4. **Make your key** (Signing, step 2) and **set the repository variable**
   `SEAL_OWNER_KEY` to its fingerprint (Settings → Secrets and variables →
   Actions → Variables).
   - From now on nothing can be promoted unsealed.
   - Only your pinned key can bootstrap.
5. **Bootstrap `integration/combine`:**
   1. On a branch, add `trust/allowed_signers.json` with your entry
      (`node scripts/seal.mjs signer-entry --name <you> --public-key E:\cosmeo-seal-key.pub`).
      Check that the fingerprint it prints matches `ssh-keygen -lf`.
   2. Run `npm run seal -- manifest`, commit, open the pull request.
   3. Sign the statement shown, which ends with `trust-root-change: bootstrap`.
   4. Merge once the trusted check says `Seal BOOTSTRAP … signed by <you>`.
6. **Bootstrap `main`** the same way: the pull request that brings the trust
   root to `main` is signed as `bootstrap` for `main`.

## Rotation and recovery (explicit, recoverable)

- **Routine rotation (add or replace a key):**
  1. Change `trust/allowed_signers.json` in a pull request.
  2. The statement says `trust-root-change: rotation from <old trust-root
     sha>`, and is signed by a key in the **current** trust root.
  3. To remove the old key: first add the new key and merge; then remove the
     old key, signed by the new one.
  4. Update `SEAL_OWNER_KEY` to the key you will use for any future recovery.
- **Lost key** (nothing can be signed any more):
  1. Make a new key and set `SEAL_OWNER_KEY` to its fingerprint. That is an
     admin-only action.
  2. In a pull request, replace the trust root with the new key. The
     statement says `trust-root-change: recovery from <old sha>`, and is
     signed by the **new pinned** key.
  3. No branch protection has to be turned off.
- **Compromised key:**
  1. Immediately rotate it out, signed by a key you still trust (or by the
     compromised key, before an attacker does).
  2. Set `SEAL_OWNER_KEY` to a fresh key.
  3. Review recent merges.
- **The trust root can't be deleted.** Its removal is always refused. There
  is no "turn it off" path short of an admin overriding branch protection.

## Recovery from a failed seal

- **A legitimate change after signing:** rebuild the manifest, review again
  and re-sign. Never re-sign a failure you don't understand.
- **An unexpected failure:** treat it as tampering.
  1. The failure names the files, lines or keys involved.
  2. Compare with the reference: `git diff <reference> <commit>`.
  3. Restore from the reference on a new branch.
- **Trusted snapshots:** every sealed commit on GitHub is one.
  - Export one with `git archive <commit>`.
  - Re-verify one with `node scripts/seal.mjs verify --reference <its base> --commit <commit>`.

## Threat model and remaining limitations (honest)

**What the seal protects against (each case is tested):**

- files changed, swapped, removed or added after review;
- a forged manifest or statement;
- someone else's key;
- an agent bootstrapping, replacing, removing or "recovering" the trust root;
- a pull request that weakens the verifier or turns off its own workflows
  (the trusted workflow comes from the base);
- a substituted or modified signing program (the preflight);
- an unpushed reference;
- link and path tricks.

**What it does not protect against:**

1. **Workflows on GitHub.** GitHub runs `protection.yml` from the default
   branch, so nothing is trusted until `.github/` is on `main`. Merges are
   blocked only when branch protection requires the checks. Those are owner
   steps (Activation 2–3). The GitHub semantics are simulated locally (E8);
   they haven't been observed on GitHub yet.
2. **This computer.** An agent running as you could tamper with your shell
   environment or watch your input. The preflight and the fixed path close
   the "fake ssh-keygen" route, not every route. Strongest: sign on another
   device, or use a hardware security key (not supported by the verifier
   yet).
3. **The key file.** Its safety rests on the passphrase. bcrypt with
   `-a 100` makes guessing slow; keep the key off this machine.
4. **No rollback protection.** A complete older sealed state still verifies
   (S14). The append-only protection log limits rolling back safeguards.
5. **The owner signs what they review.** Signing without reviewing defeats
   the seal.
6. **Some files are outside the seal.** Untracked and ignored files
   (`node_modules`, `dist`, `.env`) aren't sealed. Dependencies are pinned by
   the sealed `package-lock.json`.
