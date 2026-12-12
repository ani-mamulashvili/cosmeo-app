# Cosmeo engineering guide: tests, quality gates, safe changes

For every developer and every Claude session working on Cosmeo. It puts
CLAUDE.md (the regression-prevention protocol) and AGENTS.md (safety rules)
into concrete commands. When they and this file disagree, CLAUDE.md and
AGENTS.md win.

Commands are for Windows PowerShell in the repository folder. On Mac or Linux,
use `npm` instead of `npm.cmd`.

## 1. The gate: what must pass before a change counts as verified

```powershell
npm.cmd run verify
```

It runs these steps in order and stops at the first failure:

| Step | Command | What fails it |
|---|---|---|
| Protection check | `npm run protection` | a safeguard is weaker than in the pushed reference commit, without a recorded reason (section 1a) |
| Seal (change control) | `npm run seal -- status`; CI step "Seal" | on the way into integration/combine or main: a file differs from the owner-signed manifest, or the signature isn't from a key the base branch trusts (docs/CHANGE_CONTROL.md) |
| Secret scan | `npm run secrets` | a credential-like value in a tracked or new file (section 7) |
| Lint | `npm run lint` | any ESLint error **or warning** (`--max-warnings 0`) |
| Build | `npm run build` | the Vite build fails |
| Worker tests | `npm run test:worker` | any of the 19 suites fails, a `*.test.mjs` file is not registered in `tests/worker/run-all.mjs`, or the coverage gate fails (below) |
| Browser tests | `npm run test:e2e` | any Playwright test fails, or any unexpected browser-console error |

`npm.cmd run verify -- --quick` skips the browser tests. It says
"NOT fully verified" because a quick run is not a verification.

A full pass records exactly which files it checked (`.verify-stamp.json`,
`scripts/verified-tree.mjs`), but only if nothing changed while it ran. Two
optional uses:

- **Check it:** `node scripts/verified-tree.mjs --status`.
- **Enforce it (owner's choice, once per clone):** `npm.cmd run
  hooks:install`. A commit is then refused if:
  - the last full verify didn't pass;
  - anything changed since that verify;
  - any change is left unstaged;
  - a new code file is left out of the commit.

  `git commit --no-verify` skips the hook, visibly.

CI (`.github/workflows/ci.yml`) runs the same steps on every push and pull
request. It also runs the dependency gate (`npm run audit`, section 7). The
job **"CI result"** passes only when every job passed; a failed, cancelled or
skipped job fails it. The fault-injection job may be skipped only on pushes and
on pull requests into branches other than `integration/combine`.

**Pull requests into `integration/combine`** also run the fault-injection
check (section 1b) on GitHub's Linux runner, about 30 to 40 minutes, so work
can't be combined there with a safeguard that no longer catches its faults.

For pull requests, a second workflow, **"Trusted checks"**
(`.github/workflows/trusted-checks.yml`, Phase 6.2), runs after CI on the
`workflow_run` event, from the default branch. It runs the **base branch's**
protection check and seal verifier on the pull request's files and posts the
commit status **`cosmeo/trusted-checks`**. It replaced `protection.yml`,
because GitHub blocks `pull_request_target` by default in public repositories
since 2 December 2026. Require `CI result` and `cosmeo/trusted-checks` on
`main` (section 10; docs/CHANGE_CONTROL.md).

**Weekly** (Monday 04:17 UTC, and on demand under Actions → CI → Run workflow),
CI also runs:

- the fault-injection check (section 1b);
- the most stateful browser specs three times each (flaky-test detection);
- the dependency gate again, so an expiring accepted risk or a new advisory
  fails even without a push.

GitHub only runs scheduled workflows, and only offers "Run workflow", from the
default branch, so the weekly and on-demand runs start once `ci.yml` is on
`main`.

### 1a. The protection check: safeguards can't be weakened silently

`npm run protection` (`tests/protection/check.mjs`) extracts about 940
"safeguard facts" from the files themselves (`tests/protection/inventory.mjs`):

- every Worker suite and test name;
- the assertions in each test;
- every existing test body, line by line;
- skipped tests and allowed console errors;
- the coverage floor and exceptions;
- every endpoint's expected access level;
- every regression-checklist row and its guards;
- the migration lock;
- the impact rules;
- the CI triggers, jobs and the commands that run on every push;
- the "CI result" logic;
- the `verify` steps and the npm scripts;
- accepted vulnerabilities;
- `eslint-disable` directives;
- the secret allowlist;
- the fault list;
- the code of the gates themselves.

It compares them with a **trusted reference**: a commit already on GitHub (the
pushed upstream branch locally; the pull request's base or the previous push
in CI). Only the owner can push, so a local session can't change it.

- **A branch without an upstream** is compared with where it left `main`, not
  with the branch its pull request will go into. Before committing work meant
  for a pull request, also run the check against that PR's base, on the final
  tree:

  ```powershell
  node tests/protection/check.mjs --base <the PR base commit>
  ```

  Otherwise a weakening can pass locally and fail in the PR's CI (PR #5, 12 Dec
  2026: a secret-allowlist entry added after the last PR-base comparison).

- **Refused references:**
  - a commit that isn't on any remote branch (e.g. `--base HEAD` after a local
    commit);
  - in CI, the commit being checked itself (comparing it with itself would
    check nothing).
- **Limit:** a deliberately faked remote-tracking ref can still fool the local
  check. CI and the trusted pull-request check are the authoritative ones.
- **Symbolic links and junctions** in the checked tree are refused, never
  followed. A link could otherwise make the trusted checker read, and print,
  files outside the pull request.

**Weaker means any of these**:

- a test, assertion or suite removed;
- an existing test line removed or edited;
- a line **added** to an existing test that could stop its checks from
  running. That covers:
  - `if`, `return`, `try`/`catch`, a loop, `throw`, `process.exit`;
  - a new function wrapper (with a block or an expression body);
  - a line ending in `&&`, `||`, `??` or `?`;
  - a line opening a template string, or ending in a backslash;
  - redefining `assert`/`expect`/`test`.

  Adding plain lines, such as new assertions, is free.
- a floor lowered;
- an exception, accepted vulnerability or secret allowlist entry added;
- a fault exempted: marked `knownEscape`, or `onlyOn` one platform;
- an access level relaxed;
- a checklist row removed;
- a locked migration edited;
- an impact rule narrowed;
- a CI command removed or made conditional;
- `continue-on-error` added;
- **any change to how a CI step or job runs**: its script, inputs (e.g.
  `fetch-depth`, `persist-credentials`), environment or conditions;
- a gate's code changed.

The checker's own regression tests are in `tests/worker/protection.test.mjs`.

Any of these fails the check unless `tests/protection/changes.json` has a
**new** entry with the exact key the check printed, a reason, the approval and
a date. The log is append-only: editing or removing an entry is itself
reported. An entry that is already pushed can't cover a later weakening.
Every justified weakening is printed under "JUSTIFIED WEAKENINGS — review
these" in every run and in the GitHub job summary. The check **makes a
weakening explicit and reviewable**; it can't make it impossible.

**How exact a justification is:** a key covers one test ("lines removed or
edited", "control flow added") or one gate file or CI step ("changed"). It
also covers any further edits to that same test or file until the next push.
The printed lines are the review evidence.

A session could also edit the checker itself. Two things limit that:

- Locally and on pushes, the reference commit's own copy of the checker runs
  too.
- For pull requests, `trusted-checks.yml` (from the default branch) runs the
  base branch's checker, which the pull request can't change. This is the one
  fully independent judge.

### 1b. Fault injection: do the safeguards still catch faults?

`npm run faults` (`tests/faults/fault-check.mjs`, about 30 minutes) copies the
project into a temporary folder; your working tree is only read. It first runs
every safeguard on the unchanged copy (control run). Then it applies each
fault in `tests/faults/faults.mjs`, one at a time, and checks that the right
safeguard fails **for the right reason**. Afterwards it restores the copy and
checks it is byte-identical again.

The faults cover:

- removed authorization and ownership checks;
- wrong API behaviour;
- migration violations;
- deleted, skipped or loosened tests;
- lowered coverage;
- relaxed access expectations;
- weakened CI and `verify`;
- registry, impact map and dependency-gate bypasses;
- tampering with the checker and the justification log;
- secrets;
- two screen bugs.

A fault whose only safeguard can run on one platform alone is marked `onlyOn`
with a reason. Today that is the two faults in the owner's Windows signing
preflight, which Linux can't run. Elsewhere such a fault is still applied, so
a stale anchor still fails, but it is reported as **not applicable**, never as
detected. It must be detected on its own platform: run `npm run faults` on
Windows before relying on those two. Marking a fault this way is a recorded
weakening (`faults.exceptions`).

Results go to `coverage/faults/results.md`. When you fix a bug, add its fault
to the list. The count of faults caught says those faults are caught; it
**doesn't** say what share of all possible bugs the tests would catch.

Type checking does not apply: the project is plain JavaScript.

### What the gates prove, and what they don't

- **Endpoint coverage: all 96 API endpoints.** Each one is called by at least
  one Worker test, with at least one successful answer
  (`tests/worker/coverage/report.mjs`). A new endpoint without a test fails
  the gate. To exempt one, list it in `tests/worker/coverage/exceptions.json`
  with a reason; it is empty today.
- **Line coverage of `worker/` + `shared/`: 97.6%** (8 Dec 2026). The floor is
  95% (`tests/worker/coverage/thresholds.json`); raise it when coverage rises.
  - "Line" means a code line of which at least part ran. Declaration lines and
    closing braces count as run, so the number is a little generous. It was
    checked to report an unrun branch and an uncalled function as not run.
  - **Frontend logic** (Phase 2) is measured separately, never mixed into the
    backend number. The measured part is the `src/lib` modules the Node
    suites import directly (listed in
    `tests/worker/coverage/frontend-scope.json`): 98% on 2026-12-09, floor
    95% (`frontendMinLinePct`).
    - Every other `src/lib` file is listed there with the reason it isn't
      measured: it needs Vite or the browser, or it only holds constants.
    - A new `src/lib` file fails the gate until it is put in one list.
    - Components and pages are **not** line-measured. Their behaviour is
      covered by `tests/worker/frontend-app.test.mjs` (the API client,
      payment guard, photo helpers and `<Price>`, loaded through Vite) and by
      the browser tests.
    - **Tests for frontend code go in:**
      - `tests/worker/frontend-lib.test.mjs` for plain logic;
      - `tests/worker/frontend-app.test.mjs` for code that needs Vite
        (`@/` imports) or for rendering a component with `react-dom/server`.
- **Authorization: every endpoint has a declared access level** (public,
  session, full, admin) in `tests/worker/authz.test.mjs`. That suite checks
  each level against visitors, broken or forged tokens, waitlisted, suspended
  and ordinary members. It also checks member A versus member B on every route
  that takes an id. A new endpoint without a level fails test A1.
- **The fixed-bug list is binding.** Every row of
  `docs/REGRESSION_CHECKLIST.md` must name a test that still exists, down to
  the test ID (`tests/worker/regression-registry.test.mjs`).
- **Migrations are checked** (section 6).
- Passing gates are **not** proof that nothing broke. Look at the pages
  affected (section 4).

The coverage report of the last full run is in `coverage/worker/summary.json`
(git-ignored). CI keeps it as the `worker-coverage` artifact.

## 2. Running tests

| What | Command | Time |
|---|---|---|
| Everything | `npm.cmd run verify` | ~20 min |
| All Worker suites + coverage gate | `npm.cmd run build` then `npm.cmd run test:worker` | ~12 min |
| Some Worker suites (no coverage gate) | `node tests/worker/run-all.mjs auth authz marketplace` | |
| One Worker suite | `node tests/worker/authz.test.mjs` | |
| Migration safety only | `npm.cmd run test:migrations` | ~1 min |
| All browser tests | `npm.cmd run test:e2e` | ~5 min |
| Some browser tests | `npx playwright test journeys chat --project=desktop` | |
| Dependency gate | `npm.cmd run audit` (asks the npm registry) | |
| What a change can affect | `npm.cmd run impact` | seconds |
| Protection check (vs the pushed reference) | `npm.cmd run protection` | ~5 s |
| Secret scan | `npm.cmd run secrets` | ~1 s |
| Fault injection (all / no browser faults / some) | `npm.cmd run faults`, `… -- --fast`, `… -- --only id1,id2` | ~30 min / ~25 min / varies |
| Is the tree still the verified one? | `node scripts/verified-tree.mjs --status` | seconds |

Everything runs locally. Workers tests use local D1 and R2 in a temporary
folder. Browser tests start their own test site with fresh test data
(`scripts/test-site.mjs`, see `tests/e2e/README.md`). Nothing talks to
Cloudflare or production.

**Two browser-test runs at the same time** (for example two Claude sessions in
one folder) collide on port 8791. Give the second run its own port, database
and login file:

```powershell
$env:E2E_PORT = "8801"; npm.cmd run test:e2e
```

## 3. Fixing a bug: the regression-test process

1. **Reproduce it** on the local test site or in a Worker test. Write down the
   expected and the actual behaviour.
2. **Write the test first, where the bug lives.**
   - Server, logic or data bugs: a Worker suite. Add to the suite of that
     area, or to a new `tests/worker/<name>.test.mjs` registered in
     `run-all.mjs`.
   - Bugs you see on screen: a browser spec in `tests/e2e/`.
   - Name the test with the bug's ID: `test("N5 decimal prices …")` for Worker
     suites, `"… (N5)"` in browser specs.
3. **Prove the test catches the bug.** Run it on the unfixed code and watch it
   fail for the right reason. A test that passes before the fix proves
   nothing.
4. **Find the root cause and the impact:** `npm run impact` (section 4).
5. **Make the smallest fix.** No unrelated refactoring.
6. **Run the focused tests** that `npm run impact` lists, then the full gate
   with `npm run verify`.
7. **Look at the affected pages** in both languages, on a phone and a
   desktop, in light and dark mode.
8. **Add a row to `docs/REGRESSION_CHECKLIST.md`**, in the same change. Use
   the bug ID and the guard: the test file in backticks, then the test IDs.
   For example: `` `payments.test.mjs` Y5 `` or `` e2e `journeys.spec.mjs` ``.
   The registry suite checks that the guard exists.
9. **Read the whole `git diff`.** Commit only what was approved. Never push or
   deploy without the owner's OK.

Never weaken, skip or delete an existing test to make a change pass, and
never change an expected result without saying why.

If a fix breaks something else, **stop** (CLAUDE.md §7). Find out why, fix the
root cause, and add a test for the dependency that was missed.

## 4. Change-impact review (before every change, not only bug fixes)

```powershell
npm.cmd run impact               # files changed in the working tree
npm.cmd run impact -- main       # everything on this branch that differs from main
npm.cmd run impact -- src/components/ListingCard.jsx
```

It prints:

- which features the changed files belong to (`scripts/impact-map.mjs`);
- **which other files are reached through the real imports**
  (`scripts/import-graph.mjs`). A changed file affects every file that imports
  it, directly or through others. For example, `ListingCard` reaches the
  catalog, home, member, wishlist **and event** pages. The router and entry
  files are left out, because they import everything.
- the Worker suites and browser specs of all those files, to run first;
- what to look at by hand (pages, languages, sizes, themes).

Both parts are checked by the registry suite:

- every file in `worker/`, `shared/`, `src/`, `migrations/`, `scripts/`,
  `tests/` and `.github/` (tracked or new) must match a rule;
- every test the map names must exist;
- every local import must resolve, so the graph misses nothing.

A new file without a rule fails. Add the rule in the same change.

The report is a starting point, not the whole picture. Answer the CLAUDE.md §6
questions in the pull request; the pull-request template asks for this.

## 5. Adding a feature without breaking others

1. Run `npm run impact` on the files you plan to touch. Read the tests of
   those areas first.
2. A **new API endpoint** needs all of these, or the gates fail:
   - an access level in `ACCESS` in `tests/worker/authz.test.mjs`;
   - at least one Worker test that calls it successfully;
   - for ids in the path, a member A versus member B test in the same suite.
3. **New tables or columns:** a new migration (section 6). Extend `seed()` in
   `tests/worker/migrations.test.mjs` once the migration reaches production.
4. **New pages or flows:** a browser test of the main path. If the flow
   changes data, add a journey to `tests/e2e/journeys.spec.mjs`. Put shared
   test data back after the test, even when it fails (see its `afterAll`).
5. **New texts:** English and Georgian in `src/locales/`. The translations
   suite fails on a missing key.
6. Run `npm run verify`, then look at the page.

## 6. Database migrations

Rules (`tests/worker/migrations.test.mjs`, run by `npm run test:migrations`
and by `test:worker`):

- **M1:** files are `NNNN_name.sql`, numbered from 0001 with no gap.
- **M2: never edit a migration after it is locked.**
  - `tests/worker/fixtures/migrations.lock.json` keeps each file's SHA-256.
  - Production remembers applied migrations by **name only**, so an edited
    file is never re-run there; production and new databases would differ.
  - Put changes in a new migration.
  - When a new migration is ready (reviewed and tested), lock it:
    `node tests/worker/migrations.test.mjs --lock-new`. This command never
    changes the hash of a file that is already locked.
- **M3: statements that remove or rewrite data** (DROP, DELETE, UPDATE,
  RENAME, REPLACE) need a review note in the file:
  `-- migration-review: <why no data is lost>`. Already-locked files reviewed
  by hand are listed in the lock's `reviewedDataChanges`.
- **U1: upgrade test.** A database at the production state, filled with data
  in every table, takes every newer migration through the real
  `wrangler d1 migrations apply`. It must keep these working:
  - row counts are unchanged;
  - quick_check and foreign-key checks pass;
  - members can still sign in and read their listings and chats;
  - suspended and deleted accounts stay refused.
- **U2:** migration 0015 refuses usernames that differ only in letter case and
  changes nothing. Production must be checked for such duplicates first
  (ROADMAP 0.3).

The lock's `productionApplied` is the last migration applied to production
(**0012** today; 0013–0015 are not live yet). Update it only after the owner
has applied migrations to production.

Before applying to production (owner only, AGENTS.md):

1. `npm run test:migrations`;
2. make a D1 restore point (docs/OPERATIONS.md, "Time Travel");
3. `npx wrangler d1 migrations apply cosmeo --remote`;
4. deploy.

Write migrations so the **currently deployed code keeps working with the new
schema**: add columns and tables, and never remove or rename what live code
uses in the same release.

A failed migration file changes nothing: U2 shows this on the local D1.
Production D1 is expected to behave the same, but that was not tested here.
To roll back a migration, write a new migration that undoes it, or use D1
Time Travel.

## 7. Dependencies and security

- **`npm run audit`** (CI job "dependencies") fails on any HIGH or CRITICAL
  advisory in a production dependency that is not accepted in
  `docs/security/audit-allowlist.json`.
  - An accepted advisory needs a reason and an expiry date. After that date
    the gate fails again.
  - Development-only tools (wrangler, vite, eslint, …) are listed but don't
    block: they never run on the live site.
- **Today (8 Dec 2026):**
  - 1 production advisory: **zod**, HIGH, accepted until 2027-01-15. The fix
    is the zod 4 upgrade (ROADMAP phase 1).
  - 21 development-tool advisories, including a critical one in
    `cross-spawn`. Most are fixed by `npm audit fix` without breaking changes;
    vite needs a major upgrade. Upgrade on their own branch with a full
    `npm run verify`.
- Do not add dependencies without need (CLAUDE.md §4). Never commit secrets,
  and never print environment values or database contents (AGENTS.md).
- **`npm run secrets`** (`scripts/secret-scan.mjs`, in `verify` and CI) checks
  tracked and new files. It never prints a value.
  - **Real key formats** (GitHub, Resend, AWS, Stripe, Slack, Google, private
    keys, JWTs) are refused everywhere, with no allowlist.
  - **Generic assignments** (`*SECRET*`, `*TOKEN*`, `*PASSWORD*`, `*API_KEY*`
    = a long value) are refused unless that exact value in that exact file is
    listed in `tests/protection/secret-allowlist.json`. An entry is the file,
    the SHA-256 of the value, and why it is a test value. Today that's 29
    fixed test values in the Worker suites and the local test site.
  - A new value needs its own entry (`node scripts/secret-scan.mjs --suggest`
    prints the hashes). Adding one is reported by the protection check.
  - An entry that matches nothing fails the scan.

## 8. Investigating a failure

1. **Read the first failure, not the last.** Worker suites print
   `FAIL <id> <name>` and the assertion. Browser tests keep a screenshot, a
   trace and the page's accessibility tree in `test-results/`, and a report in
   `playwright-report/` (`npx playwright show-report`). CI uploads both.
2. **Re-run only that test:** `node tests/worker/<suite>.test.mjs`, or
   `npx playwright test <spec> -g "<name>"`.
3. **Was it failing before your change?** `git stash` your work, or use a
   clean worktree of the last commit, and run the same test. This decides
   between "pre-existing" and "mine". Report the two separately.
4. **Flaky?** A test that fails, then passes on a re-run, is still a bug (in
   the test or the app). Find out which; never retry it away (Playwright
   `retries` is 0 on purpose).
5. **The test is wrong, not the app?** Fix the test and say why in the commit.
   That is not the same as weakening it.
6. `EBUSY … .wrangler/test-site-8791`: another browser-test run (perhaps
   another session) is using that port. Use `E2E_PORT` (section 2); don't
   stop the other run.

## 9. Undoing a bad change

- **Not committed yet:** look at `git diff`, then restore only your own files
  with `git restore <file>`. Never reset the whole tree; other work may be in
  it.
- **Committed, not pushed:** `git revert <commit>` (a new commit that undoes
  it). Avoid rewriting history; ask the owner before any reset.
- **Pushed or merged:** `git revert <commit>`, then a pull request. CI must
  pass on the revert too.
- **Deployed:** roll the Worker back (docs/OPERATIONS.md, "A deploy broke
  something"). A rollback does not undo database migrations: restore D1 with
  Time Travel only with the owner, and know that everything after that moment
  is lost.
- After any revert: run `npm run verify` and add a test for what went wrong.

## 10. GitHub settings to enable for `main` (owner)

None of this was changed by an agent. Checked read-only on 2026-12-08:

- `main` has no branch protection and no rulesets.
- GitHub's Rulesets page says rules "won't be enforced on this private
  repository" on the current plan. According to GitHub's documentation, GitHub
  Pro (personal account) allows classic branch protection on private
  repositories; this was not tried.
- Dependabot and the dependency graph are off.

Once the plan allows it, under Settings → Branches add a rule (or a ruleset)
for `main`:

1. **Require a pull request before merging** (no direct pushes to `main`).
2. **Require status checks to pass**, with **`CI result`** and the commit
   status **`cosmeo/trusted-checks`** (from your status app in spoof-proof
   mode; docs/CHANGE_CONTROL.md). Also tick "Require branches to be up to date
   before merging".
3. **Do not allow bypassing the above settings** (also for administrators).
4. **Block force pushes** and **block deletion** of `main`.
5. Optional: **require conversation resolution** before merging; at least 1
   approval once there is a second person.

Also (Settings → Code security): turn on **Dependabot alerts** and
**security updates**, and **secret scanning** with push protection.

## 11. Instructions for Claude sessions

- Read CLAUDE.md, AGENTS.md, this file, and the newest section of
  `docs/PROJECT_HANDOVER.md` before changing anything.
- Start with `git status`: other sessions may be working in the same folder.
  Never touch, stage or commit files you didn't change. Use `E2E_PORT` for
  browser tests.
- Follow section 3 for bugs and section 5 for features. A fix is done only
  when `npm run verify` passes, the page was looked at, and the checklist row
  exists. Anything not verified is reported as **unverified**.
- When you add a gate or a test, prove it fails on purpose first: add a fault
  for it to `tests/faults/faults.mjs` and run
  `npm run faults -- --only <id>` (throw-away copy, never your folder).
- **Never weaken a safeguard to get a green run.** If `npm run protection`
  flags a change you made on purpose (e.g. a test updated for an intended
  behaviour change):
  - add one entry per flagged line to `tests/protection/changes.json`, with
    the honest reason;
  - say so in your report, so the owner reviews it;
  - never edit or remove old entries;
  - never pick a different reference to make the check pass.
- Never push, deploy, run `--remote` database commands, or change GitHub or
  Cloudflare settings without the owner's explicit OK.
