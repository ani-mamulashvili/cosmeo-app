# Change control: owner-signed seals (Phase 6)

A **seal** is a SHA-256 manifest of every tracked file, signed by the
project owner's Ed25519 key.

Before code is **promoted** (merged into `integration/combine` or `main`),
CI checks two things:

- every file matches a sealed manifest;
- the manifest was signed by a key the **trusted reference** already
  trusts.

The trusted reference is a commit that is already on GitHub. For a pull
request it is the base branch.

SHA-256 only detects changes; it can't stop anyone from editing a file. The
protection comes from **who may sign** and **where the trusted keys are read
from**. Neither of those can be changed by the agent doing the work.

## Who can do what (the trust boundary)

| | Agent (Claude) | Owner | GitHub |
|---|---|---|---|
| Edit files, run tests, commit locally | yes | yes | |
| Build an (unsigned) manifest | yes | yes | |
| Sign a manifest | **no**: has no key and no passphrase; `sign` and `keygen` refuse input that isn't typed in a real terminal | yes | |
| Push, merge | **no**: blocked by the session's deny rules and the command guard (`.claude/hooks/guard.mjs`) | yes | |
| Decide which keys are trusted | **no**: the trust root is read from the reference commit, never from the change | by a merged pull request signed with a key that is already trusted | runs the check |

What a change **can't** do to get itself accepted:

- add its own key to the trust root (S11);
- edit the manifest or the signature (S6, S12, S14);
- weaken the verifier: the reference's own copy of `scripts/seal.mjs` judges
  it (E4, E5);
- name an unpushed local commit as the reference (E3).

## Files

| File | What it is |
|---|---|
| `scripts/seal.mjs` | The tool and verifier. It uses only Node itself, no other packages. |
| `trust/allowed_signers.json` | The trust root: the owner's public key(s). It doesn't exist yet; it is added at bootstrap (below). |
| `trust/manifest.json` | Canonical `{ format, files: { path: sha256 } }` for every tracked file except the two seal files. |
| `trust/manifest.sig` | Ed25519 signature over `cosmeo-seal-v1\nmanifest-sha256:<digest>\n`, plus the key id. |
| `tests/worker/seal.test.mjs` | Adversarial tests S1–S18 and E1–E9 (run by `npm run test:worker` and `npm run verify`). |
| `tests/faults/faults.mjs` | Five faults that weaken the verifier (`seal-*`). The fault runner proves the tests catch each one. |

**Where it is checked:**

- **`.github/workflows/ci.yml`, step "Seal".**
  - Pull requests into `integration/combine` or `main`: verifies the pull
    request's head commit against its base, using the base's own copy of the
    verifier.
  - Pushes to those two branches: verifies the new commit against the
    previous one.
  - Every other branch (experiments): status only, nothing to sign.
- **`.github/workflows/protection.yml`.** For pull requests, GitHub runs this
  workflow from the base branch. The base branch's verifier, with the base
  branch's trust root, reads the pull request's files without running them.
- **`npm run verify`.**
  - It shows the seal status for information only: unsealed work is normal
    while working.
  - The adversarial suite runs as part of `npm run test:worker`.
- **The protection check.** It tracks `scripts/seal.mjs` and
  `trust/allowed_signers.json`. Changing either needs a recorded reason in
  `tests/protection/changes.json`.

## What makes a seal fail (it fails closed, exit 1)

**Manifest and signature:**

- the manifest is missing, not canonical, has duplicate or extra fields, an
  unsafe path (`..`, absolute, drive letter, backslash, empty part, control
  character), a bad hash, or lists its own files;
- the signature is missing, not valid JSON, or made for another manifest;
- the signature was made by a key that isn't in the **reference's** trust
  root, or it doesn't verify.

**Files:**

- any file was changed, is missing, or is extra (each is listed by name);
- a symbolic link or submodule is in the sealed commit.

**Trust root and reference:**

- the trust root has no keys, a wrong key id, a key that isn't Ed25519, or
  isn't valid JSON;
- the reference isn't on a remote branch, or isn't a commit.

Exit code 2 means a usage or setup problem, which is also a failure.

**Line endings.** Text (any file without a NUL byte) is compared with CRLF
read as LF, so Windows and Linux checkouts seal the same. Binary files are
compared byte for byte.

## Exact promotion procedure

1. **Work on an experiment branch or worktree.** Nothing is signed during
   work. `npm run verify` shows only "Seal status".
2. **Finish normally.** Run `npm run verify`, review the diff, commit.
3. **Build the manifest:** run `npm run seal -- manifest`, then commit
   `trust/manifest.json`. The agent may do this step, because an unsigned
   manifest grants nothing.
4. **The owner signs**, in their own terminal, never through an agent:
   1. Review the commit: `git log -p origin/integration/combine..HEAD`.
   2. Sign it: `node scripts/seal.mjs sign --key <path to your key> --name <you>`.
      - It refuses if the working tree has uncommitted changes, or if the
        committed manifest doesn't match the commit.
      - It recomputes everything from git's own objects of `HEAD`, not from
        the files on disk.
      - It asks for the passphrase.
   3. Optional: `node scripts/seal.mjs verify --reference origin/integration/combine --commit HEAD`.
   4. Commit `trust/manifest.sig`. It changes no sealed file.
5. **Push and open the pull request.** CI must say
   `Seal verified: … signed by <you>`.
6. **Merge with "Create a merge commit".**
   - The pull request must be up to date with its base. Otherwise the merged
     files differ from what you signed, the push check on the merge commit
     fails, and you re-seal.
   - After the merge, the push run verifies the merge commit as well.

A change to the code needs a new manifest and a new signature. That is one
signature per promotion, not per edit.

## Bootstrap (one time, owner only)

Until the owner's key is merged, CI reports
`Seal: NOT ENFORCED … the reference has no trust root yet`. That is honest:
nothing is enforced yet.

1. **Create your key**, in your own terminal:
   `node scripts/seal.mjs keygen --out <file OUTSIDE the repository> --name <you>`.
   - It asks for a passphrase of at least 16 characters, twice.
   - It writes an encrypted private key.
   - It prints your **key id** and the public-key entry.
2. **Add the trust root** on a new branch: create `trust/allowed_signers.json`
   as `{ "format": "cosmeo-seal-signers-v1", "signers": [ <the printed entry> ] }`.
   Then build the manifest, commit, sign (promotion step 4) and commit the
   signature.
3. **Open the pull request** into `integration/combine`.
   - CI reports `Seal BOOTSTRAP`: the change adds the trust root, and its
     manifest must be signed by a key it adds (proof of possession).
   - **Check that the key id is the one keygen printed for you**, then merge.
4. **From then on**, every pull request into `integration/combine` needs your
   signature. Nothing in a later change can switch this off, because the base
   branch decides. `main` gets the same once the trust root is merged there.

A new trust root goes through the same pull-request review as any change. It
also needs a recorded reason in the protection log, because the protection
check tracks `trust/allowed_signers.json`.

## Recovery

- **A seal fails because of a legitimate change** (for example a file edited
  after signing): rebuild the manifest, review again, re-sign. Never re-sign
  a failure you don't understand.
- **A seal fails unexpectedly:** treat it as tampering.
  1. The failure names every changed, missing or extra file.
  2. Compare with the reference: `git diff <reference> <commit> -- <files>`.
  3. Restore the files from the reference on a new branch:
     `git checkout <reference> -- <files>`.
  4. Re-seal only after review.
- **Trusted snapshots:** every sealed commit on GitHub is one. To get an
  independent copy, run `git archive <commit>`. To re-verify one, run
  `node scripts/seal.mjs verify --reference <its base> --commit <commit>`.
  Seals are never rewritten in place, and old ones stay in git history.
- **Adding or rotating a key:** change `trust/allowed_signers.json` in a pull
  request that is signed by a key that is **already** trusted. Then remove
  the old key the same way.
- **All keys lost or compromised:** no change can be signed any more. As
  repository admin, the owner can merge a pull request that replaces the
  trust root by overriding the checks (break-glass). This is an owner-only
  action on GitHub.
  - Record why in the pull request.
  - Generate the new key on a clean machine.

## Threat model and limitations (honest)

**What the seal protects against:**

- an agent or process changing files after the owner reviewed and signed
  them;
- tampering with the manifest or the signature;
- an agent approving its own work by adding a key;
- a change that weakens the verifier and judges itself;
- an unpushed reference;
- link and path tricks.

**What it does NOT protect against:**

1. **Merges are blocked only if GitHub enforces the check.** The seal is a
   CI check. It stops a merge only if branch protection on
   `integration/combine` and `main` requires "CI result" and "Protection
   (trusted checker)". **That is the owner's setting; it isn't turned on.**
   Until it is, a failed seal is a red flag, not a lock.
2. **The trusted workflow isn't active yet.** `protection.yml` runs only once
   `.github/` exists on `main`, the default branch. Until then the check is
   the `ci.yml` step. A pull request can edit `ci.yml`, but the protection
   check flags any change to it, and the owner reviews it.
3. **Key safety rests on the passphrase.** Any process on this computer,
   including an agent, can read an encrypted key file. Its safety rests on
   the passphrase.
   - Keep the key off this machine if you can (a USB stick or a password
     manager) and never type the passphrase where an agent can read it.
   - Optional: a command-guard rule that blocks reading the key's path. The
     guard was not changed (owner's decision).
4. **No rollback protection.** A complete *older* signed state still verifies
   (test S18). The append-only protection log and reviewed pull requests
   limit this; the seal itself doesn't prevent it.
5. **Local checks don't enforce.** `npm run verify` and the verified-tree
   stamp are self-attested by whoever runs them. Enforcement happens on
   GitHub.
6. **The owner signs what they review.** Signing without reviewing defeats
   the seal.
7. **Some files are outside the seal.**
   - Untracked and ignored files are not sealed: `node_modules`, `dist`,
     `.env`, `.dev.vars`, local databases.
   - Dependencies are pinned by the sealed `package-lock.json`. `npm ci`
     checks each package's integrity hash from that file.
8. **Not tested on GitHub yet.** The tests use throw-away keys only. No real
   owner key exists yet, and the GitHub side hasn't run with a trust root
   (see Bootstrap).
