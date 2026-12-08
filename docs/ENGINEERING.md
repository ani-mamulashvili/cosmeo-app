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
| Lint | `npm run lint` | any ESLint error **or warning** (`--max-warnings 0`) |
| Build | `npm run build` | the Vite build fails |
| Worker tests | `npm run test:worker` | any of the 19 suites fails, a `*.test.mjs` file is not registered in `tests/worker/run-all.mjs`, or the coverage gate fails (below) |
| Browser tests | `npm run test:e2e` | any Playwright test fails, or any unexpected browser-console error |

`npm.cmd run verify -- --quick` skips the browser tests. It says
"NOT fully verified" because a quick run is not a verification.

CI (`.github/workflows/ci.yml`) runs the same steps on every push and pull
request. It also runs the dependency gate (`npm run audit`, section 7). The
job **"CI result"** passes only when every job passed; a failed, cancelled or
skipped job fails it. It is the one check to require on `main` (section 10).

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
  - The frontend (`src/`) has **no line coverage** measurement. The browser
    tests cover it by behaviour.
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

It prints, from `scripts/impact-map.mjs`:

- which features the changed files belong to;
- the Worker suites and browser specs to run first;
- what to look at by hand (pages, languages, sizes, themes).

The map is checked: every tracked file in `worker/`, `shared/`, `src/`,
`migrations/`, `scripts/`, `tests/` and `.github/` must match a rule, and
every test the map names must exist. A new file without a rule fails the
registry suite. Add the rule in the same change.

The map is a starting point, not the whole picture. For shared code, also
search for importers (`git grep -n "ListingCard" src`) and answer the
CLAUDE.md §6 questions in the pull request. The pull-request template asks
for this.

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

None of this was changed by an agent. Not checked yet: the repository is
private and the agent had no signed-in GitHub access. Under Settings →
Branches → add a rule (or a ruleset) for `main`:

1. **Require a pull request before merging** (no direct pushes to `main`).
2. **Require status checks to pass**, with the check **`CI result`**. Also
   tick "Require branches to be up to date before merging".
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
- When you add a gate or a test, prove it fails on purpose first, in a
  throw-away copy (as done for every gate on 8 Dec 2026; see the handover).
- Never push, deploy, run `--remote` database commands, or change GitHub or
  Cloudflare settings without the owner's explicit OK.
