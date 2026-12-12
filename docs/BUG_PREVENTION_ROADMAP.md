# Cosmeo bug-prevention roadmap

Written 2026-12-08 as an assessment and plan. **Phase 1 was implemented the
same day** (local, not committed): see section 0. Sections 1–5 describe the
state *before* Phase 1 and are kept as the record of the assessment.

**Baseline:** commit `d439d50` on `integration/combine`. GitHub Actions run
[#2](https://github.com/ani-mamulashvili/cosmeo-app/actions/runs/47973424250)
was green. Every job log was read: `check`, `e2e`, `dependencies` and
`CI result`. A local `npm run verify` on the same code gave the same numbers.

Related documents:

- `docs/ENGINEERING.md`: how to work today.
- `docs/ROADMAP.md`: the product roadmap.
- `docs/REGRESSION_CHECKLIST.md`: every fixed bug and its guard test.
- `docs/PROJECT_HANDOVER.md`: the history.

---

## 0. Phase 1 status (verified locally 2026-12-08; uncommitted)

| Item | Status | Evidence |
|---|---|---|
| **P1.1** Protection baseline | **Done, verified locally** | `npm run protection`: 942 facts vs the pushed reference. The pushed-reference rule and the trusted checker were tested in a throw-away repo; 29 of the 50 faults are caught by it (or by the trusted checker) |
| **P1.2** Fault injection | **Done, verified locally** | `npm run faults`: 50/50 faults detected, every control run passed, every copy restored byte-identical |
| **P1.3** Weekly scheduled CI | **Configured, not yet run on GitHub** | `ci.yml` `schedule` + `workflow_dispatch`; YAML parsed; "CI result" logic tested with 5 event/result combinations. Runs once on `main` (GitHub runs scheduled workflows from the default branch) |
| **P1.4** Impact accuracy | **Done, verified locally** | `npm run impact` follows the real import graph (162 files, 516 imports, 0 unresolved); the registry suite checks it; 2 faults |
| **P1.5** Flaky detection | **Configured; local repeat run: see below** | weekly CI step `--repeat-each=3` on journeys, chat, profile-admin |
| **P1.6** Secret scan | **Done, verified locally** | `npm run secrets` in `verify` and CI; 3 faults; one real hole found and fixed |
| **P1.7** Verified-tree stamp + hook | **Done, verified in a throw-away repo; hook not installed here** | 9 commit scenarios behave as intended; one real bug found and fixed. Installing the hook in this clone is the owner's decision (`npm run hooks:install`) |
| **P1.8** Documentation | **Done; one owner decision open** | `docs/README.md` index, `ENGINEERING.md` §1a/§1b/§4/§7/§10/§11. Whether to track `PROJECT_HANDOVER.md` in git is the owner's decision |

**Final full verification (2026-12-08, `E2E_PORT=8801`):** `npm run verify`
passed all 6 steps:

| Step | Result | Time |
|---|---|---|
| Protection check | passed | 2 s |
| Secret scan | passed | 1 s |
| Lint | passed | 8 s |
| Build | passed | 14 s |
| Worker suites | 19 of 19, 245 checks, 0 failed | 689 s |
| Coverage gate | 96/96 endpoints, lines 97.6% | (in the Worker step) |
| Browser tests | 83 passed, 9 skipped (the intended desktop-only/phone-only skips, unchanged) | 218 s |

The verified-tree stamp was written; `--status` confirms the tree is the
verified one.

**Flaky check** (the weekly CI command, run locally: journeys, chat and
profile-admin 3× each). The first run found **2 failures**, and they were
real: profile-admin's "change password (B1)" test couldn't run twice.
- Changing the password ends erin's other sessions, so the sign-in saved at
  the start of the run was dead on the next repeat.
- It's a test problem, not an app problem; normal runs execute it once, which
  is why CI was green.
- Fix: the test now saves the fresh sign-in after putting the password back
  (lines only added).

After the fix, the same command passed: 72 passed, 12 skipped (phone runs of
desktop-only tests). Because that changed a tracked file, `npm run verify` was
run again on the final tree: see the handover for its result.

### Owner review fixes (2026-12-08, after the Phase 1 review)

The owner's review found three weaknesses. All are fixed and each is proven
by new faults (now **59 faults, 59/59 detected**; control run passed for all
13 safeguards):

- **A. Token exposure in the trusted workflow.**
  - `protection.yml` no longer keeps the token on disk
    (`persist-credentials: false` on both checkouts).
  - The checker refuses symbolic links and junctions without following them,
    and prints nothing from their targets.
  - Faults: `review-a-linked-folder` (the token marker is never printed) and
    `review-a-trusted-credentials`.
- **B. Reference switched off on direct pushes.**
  - Every CI step and job is fingerprinted (script, inputs, environment,
    conditions), in both workflows.
  - In CI, a reference equal to the commit being checked is refused.
  - The unused bypasses `--allow-unpushed-base` and `PROTECTION_BASE` were
    removed.
  - Faults: `review-b-ci-reference-self` and
    `review-b-self-reference-guard-removed`.
- **C. Added lines could disable assertions.** Added `if`, `return`,
  `try`/`catch`, loops, `throw`, `process.exit`, function wrappers, or
  redefining `assert`/`expect`/`test` in an existing test are now reported as
  "control flow added".
  - An edited line (removed + added of the same kind) stays under "lines
    removed or edited".
  - Faults: `review-c-if-false`, `review-c-early-return`, `review-c-try-catch`.
- **U5:** `<= 4` → exactly `4` (photos 1–2 checked, photo 3 never).
  - Fault `review-u5-photo-skips-check`: a photo skipping its check, which the
    old assertion missed.
- **CI skip rule:** investigated and kept. "Skipped" is accepted only for the
  `faults` job, and only on push/pull_request; widening it is caught (fault
  `review-ci-skip-rule-widened`).
- **New regression suite** `tests/worker/protection.test.mjs` (P1–P4) pins
  these checker behaviours inside `npm run test:worker`.
- **Follow-up round:** six more ways to disable an unchanged assertion by
  adding lines around it were found and closed:
  - a line ending in `&&` or `||` (and `??`, `?`);
  - an arrow function with an expression body;
  - a template string;
  - a backslash line continuation;
  - a function header without its brace.

  They are covered by P4 (now 10 variants) and three new faults
  (`review-c-short-circuit`, `review-c-arrow-expression`,
  `review-c-template-string`). The fault list now has **62 faults: 62/62
  detected**; the control run passed for 13 safeguards.
- **Final pre-commit review:** fix B made the weekly run on `main` compare
  HEAD with itself, so it would always have failed.
  - Fix: on such runs, compare HEAD with its parent.
  - Proven by P5, which runs the real step script, and by fault
    `final-weekly-self-reference` (63 faults; the 3 related faults were
    re-run, 3/3).

### What the fault suite proved (first 50 faults, 13 categories)

| Category | Faults | Caught by |
|---|---|---|
| Removed authorization checks | 4 | authz suite (A2, A4, A5b, A6) |
| Broken ownership | 5 | authz suite (B1, B3, B4, B5, B7), messages suite |
| Wrong API behaviour | 4 | community, messages, payments (Y5), authz A1 |
| Migration safety | 3 | migrations suite (M1, M2, M3) |
| Removed / skipped / loosened tests | 9 | protection check (incl. assertion loosened with the same count, and an expected value changed to match a bug) |
| Coverage gate | 2 | protection check |
| Relaxed access expectation | 1 | protection check |
| CI and `verify` weakened | 6 | protection check |
| Registry | 2 | registry suite, protection check |
| Dependency gate | 2 | protection check |
| Tampering with the protection itself | 5 | protection check, **trusted checker** |
| Impact map / import graph | 2 | protection check, registry suite |
| Secrets | 3 | secret scan, protection check |
| Screens (browser) | 2 | browse-errors, labels specs |

### Weaknesses found BY the fault runs, and fixed

1. **Test B1 didn't prove ownership on edit.** It sent an incomplete edit, so
   the request was refused for missing fields (400), and the helper accepted
   400 as a refusal. With the seller check removed, it still passed.
   - Fix: a complete, valid edit (the same edit succeeds for the seller), and
     ownership refusals must be 401/403/404.
2. **The known escape: a loosened assertion with the same count.**
   - Fix: every existing test body in every suite is pinned line by line.
     Adding lines is free; removing or editing one needs a recorded reason.
3. **The secret scanner missed `API_TOKEN`-style names.** The keyword had to
   start the name.
   - Fix: the keyword may be anywhere in the name; 10 more test values were
     found and allowlisted by exact hash.
4. **The secret allowlist was a whole folder.**
   - Fix: exact file + value hash only; new values need their own entry, and
     unused entries fail.
5. **A local commit could serve as its own reference** (`--base HEAD`, or a
   re-pointed upstream).
   - Fix: the reference must be on a remote branch (tested: both refused).
6. **The local checker can be switched off by the change it judges.**
   - Fix: `.github/workflows/protection.yml` (`pull_request_target`) runs the
     base branch's checker on pull requests. Locally, the reference's copy
     still runs.
   - This is the remaining limit on pushes: real independence exists only for
     pull requests.
7. **The verified-tree fingerprint depended on git's line-ending setting**
   (found by the hook test).
   - Fix: hash the bytes directly.
8. **`npm run verify` stopped at once**, because importing the stamp module
   ran its command line (found by the first full verify).
   - Fix: a main-module guard.
9. **New gate files had no impact rule.** This would only have failed CI after
   commit; the fault suite's control run found it.
   - Fix: rules added, and the check now includes new, uncommitted files.

**Not test gaps:**

- One fault (boost on a sold listing) was an *equivalent mutation*: removing
  only `status = 'active'` changes nothing, because sold/deleted always also
  set `is_active = 0`. It was replaced by a fault that changes behaviour.
- One fault (API gate) crashed the suite in setup instead of failing A2. It
  was replaced by a precise one.

### The differences against `main` (resolved one by one)

A pull request from this branch into `main` is compared with `main`, which
predates the quality system. **24** differences remain after two false
alarms from the tool were fixed:

- lines merely moving to a newly added last test;
- the migration lock treated as "reviewed files added".

Each has its own exact entry in `tests/protection/changes.json`, with the
reason found by reading the diff:

- **8 tests only extend lines:** more routes, fields, cases or tables.
- **WL2** was rewritten, and still asserts invite codes are never logged.
- **5 tests' expected values follow intended behaviour changes:**
  reason-prefixed admin log, own visits not counted, sold favourites kept, a
  4th daily job, new schema columns.
- **U5** checks both photo sizes, two at a time.
- **2 runtime-smoke tests were renamed:** one gained a `noindex` assertion;
  for the other, 200 → 404 for unknown pages is intended SEO behaviour.
- **4 gate changes:** zod accepted until 2027-01-15, ESLint ignores the
  guard's own files, the runner and `verify` gained gates.

No difference removed protection. All entries are marked "owner confirmation
pending".

### Limits that remain

- **Approval is not proof.** A session can add a justification entry in the
  same change as the weakening. It is exact, printed in every run and in the
  GitHub summary, and judged by the base branch's checker on pull requests,
  but nothing technically stops it until `main` requires reviewed pull
  requests (GitHub plan; P2.1).
- **On direct pushes** (no pull request), the checker that runs is the
  pushed code's own, plus the reference's copy, which it launches. Fully
  independent judging is guaranteed only for pull requests.
- **Pinning catches every edit to an existing test**, but not a weak NEW test.
  Fault injection covers the categories listed, not all possible bugs.
- **The fault list must be kept up to date:** a fault whose anchor disappears
  fails the run ("NOT APPLIED"), which forces an update.

---

## 1. Summary

### What Cosmeo has (verified)

- **The backend is well protected.**
  - 19 Worker suites run the real app against a local D1 database and R2
    storage: 243 checks.
  - Every one of the 96 API endpoints is called by a test with a successful
    answer.
  - 97.6% of the lines in `worker/` and `shared/` run during the tests.
  - Each endpoint has a declared access level (public, session, full, admin),
    tested against the wrong kinds of caller. Member A vs member B is tested
    on every route that takes an id.
  - Removing four real access checks on purpose was caught.
- **Migrations are protected.**
  - Locked migrations can't be edited.
  - Statements that delete or rewrite data need a review note.
  - The upgrade from the production schema (0012), with data in every table,
    loses no row.
  - Migration 0015 refuses case-duplicate usernames and changes nothing.
- **Fixed bugs stay fixed.** Each row of the regression checklist must name a
  test that still exists, down to its ID.
- **The gates run as one command and in CI.**
  - `npm run verify` runs them all.
  - CI has an aggregating "CI result" job.
  - Each gate was shown to fail on a deliberate fault.

### Where it is weak

1. **Nothing stops a red build from reaching `main` or production.**
   - `main` has no protection, and GitHub's Rulesets page says this private
     repository can't enforce rules on the current plan.
   - The documented deploy steps (`docs/OPERATIONS.md`) don't require a green
     CI or `npm run verify`.
2. **The protection can be weakened without any check noticing.** A session
   could do any of these and the gates would still pass:
   - delete a test inside a suite;
   - lower the coverage floor;
   - list an endpoint as an exception;
   - mark an endpoint "public" in the access map;
   - remove a CI job from the "CI result" list;
   - add `continue-on-error` to a CI step.

   Only a human reading the diff would notice.
3. **The frontend is protected only by behaviour.**
   - About 16,900 lines in `src/` have no unit tests and no coverage
     measurement.
   - The browser tests (92, of which 83 run) never open these pages:
     - the real events pages;
     - the payment-result page;
     - rentals;
     - account deletion;
     - the password-reset and email-verification flows (only their titles
       are checked).
   - Dark mode and iPhone Safari (WebKit) are never tested.
   - No visual comparison.
4. **Production is not watched.**
   - No browser error reporting.
   - No confirmed alerts or uptime monitor.
   - No staging site.
   - Photos in R2 have no backup.
   - A restore has never been rehearsed.

**Recommendation:** next, **Phase 1: "Make the protection tamper-evident and
the gates honest"** (section 6). It needs no owner accounts, no money and no
production access, and it closes the weakness that lets a fix silently remove
the very checks meant to catch it. At the same time, the owner can make the
two decisions only they can make: the GitHub plan for branch protection, and
turning on Dependabot (item P2.1).

---

## 2. Verified baseline (8 Dec 2026, `d439d50`)

| Gate | Command / job | Result on GitHub |
|---|---|---|
| Lint, warnings blocking | `npm run lint` (`--max-warnings 0`) | passed |
| Build | `npm run build` | passed |
| Worker suites | `npm run test:worker` (19 suites) | 19/19, 243 checks |
| Endpoint coverage gate | `tests/worker/coverage/report.mjs --check` | 96/96 endpoints with a successful test |
| Line coverage floor | `thresholds.json` (95%) | 97.6% (3961/4060) |
| Browser tests | `npm run test:e2e` (13 specs, desktop 1280 + phone 360, Chromium) | 92 tests: 83 passed, 9 skipped on purpose |
| Dependency gate | `npm run audit` | passed (zod HIGH accepted until 2027-01-15; 21 dev-tool advisories reported) |
| Aggregation | job `CI result` | all 3 jobs success |

**Faults injected and caught.** Each was applied in a throw-away copy of the
project, on 8 Dec:

- a failing Worker test;
- a suite that was not registered;
- an edited locked migration;
- a renamed guard test;
- a new endpoint without a test or an access level;
- an unaccepted vulnerability;
- a lint warning;
- a failing browser test;
- four removed access checks (waitlist gate, admin-token scope, listing
  ownership, notification ownership);
- `npm run verify` stopping at the first failure.

These were one-off manual runs: **no automated job repeats them.**

---

## 3. Current state

### 3.1 Implemented and verified

| Protection | Where | What it really protects |
|---|---|---|
| Real-app backend tests | `tests/worker/*.test.mjs` (19 suites) | API behaviour, validation, races, odd input, emails (intercepted), payments callback signature, daily jobs, translations, Georgian wording rules, security headers, SEO pages |
| Endpoint coverage | `tests/worker/coverage/` | every endpoint is called and succeeds at least once; a new untested endpoint fails CI |
| Authorization matrix | `tests/worker/authz.test.mjs` | 4 access levels against visitor, forged or garbage token, waitlisted, suspended (both paths), member vs admin, demoted admin; A-vs-B ownership on listings, chats, notifications, payments, photos, own-account routes, hidden listings, reviews, reports; refused requests change nothing |
| Migration safety | `tests/worker/migrations.test.mjs`, `fixtures/migrations.lock.json` | migration numbering, no edits to locked files, reviewed data changes, upgrade with data from production state 0012, 0015's atomic refusal |
| Schema equality | `tests/worker/d1-schema.test.mjs` | tables and columns, foreign keys, cascades and unique constraints are what was intended |
| Regression registry | `tests/worker/regression-registry.test.mjs` | the 29 checklist rows keep their guard files and test IDs |
| Suite registration | `tests/worker/run-all.mjs` | a new `*.test.mjs` file can't be forgotten |
| Browser behaviour tests | `tests/e2e/` (13 specs) | sign-in and sign-up, catalog and search, item page, wishlist, chat (incl. duplicates and long links), profile and settings (password change), admin members tab, tab titles in ka/en, accessible names, tap targets, catalog error state, item buttons at 320/360 px, 3 journeys (sell → … → delete with follower notified; follow; report → admin resolves); **any unexpected console error fails a test** |
| Lint | `eslint . --max-warnings 0` | unused variables, hook rules, React rules |
| Dependency gate | `scripts/audit-check.mjs` | no unaccepted HIGH/CRITICAL advisory in production dependencies; accepted ones expire |
| CI aggregation | `.github/workflows/ci.yml` `CI result` | a failed, cancelled or skipped job turns the one result red |
| Claude safety guard | `.claude/hooks/guard.mjs` | blocks push, deploy, remote database commands and edits to its own files (2,164 audited cases) |

### 3.2 Implemented but not tested enough

| Protection | Gap |
|---|---|
| **Line coverage 97.6%** | Measures lines that *ran*, not results that were *checked*. A test that calls code without asserting anything raises it. Declaration lines count as run. No mutation testing, so we don't know how many faults the assertions would really catch. |
| **Endpoint coverage** | "One successful call" is the bar. It doesn't check that error paths, edge cases or response fields are tested. |
| **Impact map** (`npm run impact`) | It is checked that every file has a rule and every named test exists. It is **not** checked that the rules are right (e.g. that a component's real importers are listed). It is advisory: nothing requires running it. |
| **Fault-injection proof** | Done once, by hand. If a later change makes a gate stop detecting faults (e.g. an assertion loosened), nothing notices. |
| **Browser tests on phones** | The 360 px phone runs skip real sign-in, password change and journey J7 (sign-in limits). Since Phase 2 stage 4 the other journeys run on phones too. There is no WebKit (iPhone Safari) at all. |
| **Migration upgrade data** | Representative rows written by hand, not a copy of real data. Real-data risks (e.g. the 0015 duplicate check, ROADMAP 0.3) still need the owner. |
| **Accessibility** | Names, switch state and tap sizes are tested; contrast (known issue N8), focus order (N10) and an automated scan are not. |

### 3.3 Partially implemented

| Area | What exists | What's missing |
|---|---|---|
| Frontend regression prevention | browser behaviour tests; console-error trap; translations key check | unit tests for frontend logic (sell-form validation, price formatting, dates, access rules); coverage of `src/`; pages never opened (section 1) |
| Security regression | headers (incl. CSP) checked against `public/_headers`; HTML in titles escaped in previews; authz matrix; rate limits; token tampering | secret scanning of commits; static analysis; an automated XSS check in the browser; open issues K1 and K3 have no tests yet |
| Change-impact analysis | map + `npm run impact` + PR template | the map isn't checked against real imports; nothing requires running it |
| Production diagnostics | Workers `observability` on (`wrangler.jsonc`); logs keep no secrets; `/api/health` | alerts and uptime monitor not confirmed; frontend errors only go to the visitor's console (`ErrorBoundary`) |
| Backup and rollback | documented: Worker rollback, D1 Time Travel (`docs/OPERATIONS.md`) | R2 photos have no backup; restore never rehearsed; no staging |
| Deploy safety | manual steps in `docs/OPERATIONS.md`; the Claude guard blocks agents from deploying | the steps omit `verify`, browser tests, green CI and "deploy only from `main`" |
| Documentation | `ENGINEERING.md`, checklist, READMEs, handover | `PROJECT_HANDOVER.md` (3,809 lines), `ROADMAP.md`, `POLISH_LIST.md` are **not in git** (no history, no backup); several overlapping plan documents |

### 3.4 Missing

1. Detection of weakened protection: test counts, thresholds, exceptions,
   the access map and CI structure aren't compared with an approved baseline.
2. Automated, repeated fault injection (mutation-style checks of the key
   rules).
3. A scheduled CI run, so expiring accepted risks and new advisories fail
   without waiting for a push.
4. Visual regression (screenshots compared with approved ones).
5. Dark mode and WebKit in the browser tests.
6. API contract checks between `src/lib/api.js` (90 calls) and the Worker's
   responses.
7. Frontend error reporting to the server.
8. A deploy gate that refuses to deploy unverified code.
9. Staging environment.
10. R2 backup and a rehearsed restore.
11. Flaky-test detection (repeat runs).
12. A CPU-time budget check (the free plan's 10 ms limit, see OPERATIONS.md).

### 3.5 Blocked by external limits or owner decisions

| Item | Blocker |
|---|---|
| Require "CI result" before merging to `main`; block force pushes | GitHub plan. The Rulesets page says rulesets "won't be enforced on this private repository" on the current plan. Per GitHub's documentation, classic branch protection on private repositories needs GitHub Pro (personal) or Team; this was not tried. Owner decision (billing). |
| CODEOWNERS review enforcement | Needs branch protection (same blocker) and a second reviewer. |
| Dependabot alerts and security updates; dependency graph | Off today. Free to turn on in Settings → Advanced Security; owner action (repository setting). |
| Secret scanning / CodeQL in GitHub | For private repositories these need GitHub Advanced Security (paid). A free local alternative is possible (P1.6). |
| Staging site, R2 backup bucket, alerts, uptime monitor | Cloudflare resources and account settings: owner approval (AGENTS.md). |
| Real-data checks (0015 duplicates, restore rehearsal on production backups) | Production access: owner only. |
| Pushes | The Claude guard allows only the owner to push. That is intended, but every CI round needs the owner. |

---

## 4. Can the current system catch regressions?

| Question | Answer and evidence |
|---|---|
| Do tests cover important behaviour **and failure cases**? | **Backend: yes, mostly.** The suites test refusals, odd input, races and double clicks (bug-review), and limits. **Frontend: partly.** Error states are tested for the catalog and chat, not for sell, settings or admin. |
| Can tests detect unauthorized access and data leakage? | **Backend API: yes**, systematically (authz matrix, proven by removing 4 checks). **Not covered:** leaks through response *fields*. For example, an email address added to a public member response would pass every test unless a suite checks that field. Also not covered: leaks in HTML previews beyond the tested escaping. |
| Do tests catch broken user journeys? | **The main ones, on desktop:** sell → edit → sold → delete, follow, report → admin, chat, sign-up, sign-in, password change. **Since Phase 2 stage 3 (uncommitted):** rentals, events, account deletion, reset password, verify email, admin listing moderation, payment result pages (P2.2). **Not:** notifications UI, blocking UI, starting a payment in a browser (no bank locally). **Since stage 4:** notifications bell, blocking; the journeys also run on the 360 px phone except J7 (sign-in limits). **Not:** starting a payment in a browser (no bank locally), iPhone Safari. |
| Do tests detect changes that break dependent features? | **Backend: largely**, because suites go through the real app and shared code. **Frontend: only where a browser test visits the dependent page.** Changing `ListingCard` is caught on the catalog and the wishlist, not on event listings or the member page grid in dark mode. |
| Do coverage thresholds mean real protection? | **Partly.** The endpoint gate guarantees no completely untested endpoint. The 95% line floor guarantees code runs, not that its result is checked. Without mutation checks, a test that asserts nothing still counts. |
| Are deliberate faults detected reliably? | **Yes, for the faults tried, once.** Not repeated, so a future change could silently break detection. |
| Does `npm run verify` include every important gate? | **Almost.** It runs lint, build, Worker suites (incl. migrations, authz, registry, coverage gate) and browser tests. **Not included:** the dependency gate (it needs the network; CI runs it). |
| Can CI silently skip required checks? | **Within one run, no:** "CI result" fails on failed, cancelled or skipped jobs. **But** an edit to `ci.yml` could remove a job from `needs`, add `continue-on-error`, or limit the `on:` triggers, and no check would notice. And because `main` is unprotected, a red "CI result" doesn't block anything. |
| Can Claude weaken or remove protection without detection? | **Yes; this is the biggest blind spot.** The Claude guard protects its own files and dangerous commands, not tests or gates. A session could do any of these, and every gate would stay green: <br>- delete a check in a suite; <br>- lower `minLinePct`; <br>- add an exception; <br>- reclassify an endpoint as public; <br>- drop a suite from `SUITES` together with its file; <br>- edit `ci.yml`. <br><br>Today only the owner reading the diff would catch it. |

**Other blind spots found:**

- Tests run in Chromium/Edge only. Georgian users on iPhones use Safari (WebKit).
- Browser tests use the waitlist mode only. Two Worker suites test
  `PUBLIC_LAUNCH=true`; no browser test does.
- Several sessions have worked in the same folder at the same time. Ports were
  solved with `E2E_PORT`, but one session can still overwrite another's files
  without any check.
- `docs/PROJECT_HANDOVER.md` holds the only full record and is not in git.

---

## 5. Area-by-area assessment

Status key: ✅ verified · 🟡 partial · ❌ missing · ⛔ blocked. Item IDs refer
to section 6.

| # | Area | Status | Main gaps | Items |
|---|---|---|---|---|
| 1 | Backend regression prevention | ✅ | assertion strength unknown (no mutation checks); response-field leaks | P1.2, P1.3, P2.4 |
| 2 | Frontend regression prevention | 🟡 | no unit tests for logic; untested pages; no coverage of `src/` | P2.2, P2.3 |
| 3 | API contract and endpoint testing | ✅ | (Phase 2 stage 4, uncommitted) the fields the frontend reads are contracted for 22 endpoints; write answers not contracted | P2.4 |
| 4 | Authentication, authorization, ownership | ✅ | field-level leaks; K1 and K3 open, without tests | P2.4, P2.6 |
| 5 | Security regression testing | 🟡 | no secret scanning, no static analysis, no browser XSS check | P1.6, P2.6 |
| 6 | Database integrity and migration safety | ✅ | real-data preconditions are owner checks; no rehearsed restore; production must stay on the old+new compatible pattern | P3.4 |
| 7 | Browser and end-to-end journeys | 🟡 | (Phase 2 stages 3 and 4, uncommitted: J4 to J9 added, phone runs for all but J7) no iPhone Safari; no payment started in a browser | P2.1, P2.2 |
| 8 | Visual and responsive regression | ❌ | no screenshot comparison; no dark mode; no WebKit | P2.5 |
| 9 | Change-impact analysis | 🟡 | map not checked against imports; not required | P1.4 |
| 10 | Test quality / false confidence | 🟡 | protection can be weakened silently; one-off fault injection; no flaky detection | P1.1, P1.2, P1.5 |
| 11 | Dependency vulnerability monitoring | 🟡 | gate only on push; Dependabot off; dev-tool advisories (incl. critical `cross-spawn`) unaddressed; zod accepted to 2027-01-15 | P1.3, P2.7, P2.1(owner) |
| 12 | CI/CD and GitHub enforcement | ⛔/🟡 | `main` unprotected (plan); no deploy gate; Node 20 action warnings | P2.1, P3.1 |
| 13 | Production error monitoring | 🟡 | observability on; alerts, uptime and frontend errors missing | P3.2 |
| 14 | Backup, recovery, rollback | 🟡 | R2 has no backup; no rehearsal; no staging | P3.3, P3.4 |
| 15 | Claude's workflow and discipline | 🟡 | rules are documented but not enforced: nothing proves `verify` ran on what is committed; parallel sessions in one folder | P1.1, P1.4, P1.7 |
| 16 | Documentation and maintenance | 🟡 | handover not in git; overlapping plans; this roadmap must be kept current | P1.8 |
| 17 | Accessibility (added) | 🟡 | contrast (N8), keyboard order (N10), no automated scan | P2.5 |
| 18 | Performance / CPU budget (added) | ❌ | free-plan 10 ms CPU limit, Error 1102 risk; no measurement in tests | P3.5 |
| 19 | Parallel-session safety (added) | 🟡 | `E2E_PORT` only | P1.7 |

---

## 6. The roadmap

Each item lists: priority · status · problem prevented · what to build ·
dependencies and risks · how it is tested · acceptance criteria. "Owner"
marks steps only the project owner can do.

### Phase 1: Make the protection tamper-evident and the gates honest (next; local work, no external needs)

**P1.1 Protection baseline (detect weakened tests and gates)**

- **Priority:** Critical. **Status:** missing.
- **Prevents:** a fix that "passes" because a session deleted or loosened the
  check that would have failed. For example:
  - a removed assertion;
  - a lowered floor;
  - a new exception;
  - an endpoint reclassified as public;
  - a dropped suite;
  - an edited `ci.yml`.
- **Build:** a committed `tests/protection-baseline.json` and a check in the
  registry suite that compares the repository with it. The baseline records:
  - per Worker suite, the test IDs or names;
  - per browser spec, the test titles;
  - the endpoint ACCESS levels;
  - `minLinePct` and the coverage exceptions;
  - the audit allowlist;
  - the structure of `ci.yml`: jobs, `needs`, no `continue-on-error`, triggers
    `push` + `pull_request`, the required steps;
  - the `verify.mjs` steps.

  Any **reduction** fails unless the baseline is updated in the same commit
  with a `reason` field. Additions update it automatically
  (`--update-additions`).
- **Dependencies and risks:** none external. The risk is that someone updates
  the baseline together with the weakening, but that change is then explicit
  and visible in the diff and the PR template. Real enforcement needs P2.1
  (review on `main`).
- **Tested by:** fault injection in a throw-away copy, each of which must fail:
  - delete a test;
  - lower the floor;
  - add an exception;
  - mark an endpoint public;
  - remove a job from `needs`;
  - add `continue-on-error`.

  Adding a test must still pass.
- **Accepted when:**
  - all 6 weakening faults fail `npm run test:worker` with a message naming
    the change;
  - legitimate additions pass;
  - the documented way to accept a reduction needs a written reason;
  - verified locally and in CI.

**P1.2 Automated fault-injection suite ("do the tests still bite?")**

- **Priority:** High. **Status:** done once by hand.
- **Prevents:** tests that still pass but no longer detect the bug they guard
  (loosened assertions, broken setup), i.e. false confidence.
- **Build:** `scripts/fault-check.mjs`. It runs a curated list of about 20–30
  realistic faults, each a small text change in a temporary copy of the
  project:
  - remove an ownership condition;
  - drop the waitlist gate;
  - skip input validation;
  - break the rate limiter;
  - remove escaping in previews;
  - remove the catalog error state;
  - swap a Georgian text key;
  - …

  For each fault, it runs only the suites that should catch it, and reports
  any fault that **survives**. No new dependency (a hand-picked list, not a
  full mutation tool).
- **Dependencies and risks:** each fault must still apply after code changes.
  An anchor that no longer matches fails loudly and asks for an update.
  Runtime is about 10–20 min, so it runs on a schedule (P1.3) and on demand,
  not on every push.
- **Tested by:** a deliberately weakened test (e.g. assertion removed) must
  make its fault "survive" and fail the script.
- **Accepted when:**
  - every listed fault is caught on the current code;
  - a deliberately weakened test is reported;
  - documented in ENGINEERING.md;
  - new bug fixes add their fault to the list (checklist column).

**P1.3 Scheduled CI**

- **Priority:** High. **Status:** missing.
- **Prevents:** an accepted risk expiring, or a new advisory appearing, without
  anyone noticing until the next push; fault-injection drift.
- **Build:** `schedule:` (weekly) in `ci.yml`, or a separate workflow, running
  the full gate + `npm run audit` + `scripts/fault-check.mjs`. A failure shows
  in GitHub and email.
- **Dependencies and risks:** GitHub sends failure emails to the owner by
  default. Scheduled workflows run on the default branch only, so it takes
  effect after the merge to `main`.
- **Tested by:** `workflow_dispatch` (manual trigger) run once; an expired test
  allowlist entry in a branch must fail it.
- **Accepted when:** a weekly run exists and is visible in Actions, and it
  fails on an expired allowlist entry and on a surviving fault.

**P1.4 Change-impact enforcement and accuracy**

- **Priority:** High. **Status:** partial.
- **Prevents:** a change to shared code checked only on the obvious page (the
  rule says `ListingCard` affects 7 specs; the real importers might differ).
- **Build:**
  1. An import-graph check: a small script reads `import` lines in `src/`
     and `worker/`, and fails if a file is imported by an area whose tests the
     map doesn't list.
  2. `npm run impact -- main` output included in the PR template, and in the
     Claude bug-fix report (section 7).
- **Dependencies and risks:** dynamic imports and aliases (`@/`) must be
  resolved. Keep the parser simple: regex on static imports plus the `@/`
  alias.
- **Tested by:** adding an import of `ListingCard` to an unmapped page must
  fail the check until the map is updated.
- **Accepted when:**
  - the check runs in the registry suite;
  - the current map passes it (or is corrected);
  - the injected unmapped import fails.

**P1.5 Flaky-test detection**

- **Priority:** Medium. **Status:** missing (retries are 0, which is good).
- **Prevents:** intermittent failures being "re-run until green", and real
  timing bugs being hidden.
- **Build:** in the scheduled CI, the browser tests with `--repeat-each=3` on
  the most stateful specs (journeys, chat, profile-admin). A spec that fails
  once in 3 is reported as flaky with its trace.
- **Tested by:** an injected timing-dependent test must be flagged.
- **Accepted when:** the scheduled run includes repeats, and current specs
  pass 3/3.

**P1.6 Secret scanning without paid features**

- **Priority:** Medium. **Status:** missing.
- **Prevents:** committing a token, password or key. The old public repository
  already leaked secrets (`docs/ROADMAP.md`).
- **Build:** a small `scripts/secret-scan.mjs`. It applies the regexes of
  common key formats to the staged diff and tracked files, with an allowlist
  for the documented test passwords. It runs in CI. Alternative: gitleaks as a
  CI-only binary (no npm dependency).
- **Tested by:** a planted fake key in a throw-away copy must fail it; the test
  passwords in `scripts/test-site-data.mjs` must not.
- **Accepted when:** it is in CI and `verify`, has no false alarms on the
  current repository, and the planted key fails it.

**P1.7 "Verified tree" stamp and parallel-session safety**

- **Priority:** Medium. **Status:** missing.
- **Prevents:** committing code that differs from what `npm run verify`
  actually checked (edits after verify, or another session's files slipping
  in).
- **Build:**
  - `verify.mjs` writes `.verify-stamp` with a hash of the exact tracked and
    staged content it checked.
  - An opt-in git `pre-commit` hook (`npm run hooks:install`, owner's choice,
    because it changes git config) refuses a commit whose staged content
    doesn't match a passing stamp, unless `--no-verify` is typed explicitly.
  - ENGINEERING.md: each parallel session uses its own git worktree, not the
    same folder.
- **Dependencies and risks:** the hook must be quick (compare hashes only).
  Changing `core.hooksPath` is persistent configuration: owner decision.
- **Tested by:**
  - commit after verify passes;
  - edit after verify → refused;
  - a failed verify → refused.
- **Accepted when:** these 3 scenarios behave as described, and
  ENGINEERING.md and CLAUDE.md say so.

**P1.8 Documentation housekeeping**

- **Priority:** Medium. **Status:** partial.
- **Prevents:** losing the only full project record; contradictory plans.
- **Build:**
  - Owner decision: track `docs/PROJECT_HANDOVER.md`, `ROADMAP.md` and
    `POLISH_LIST.md` in git (they are untracked on purpose today), or back
    them up elsewhere.
  - Add a one-page index in `docs/README.md` that says which document is
    current for what.
  - Make this roadmap the single place for quality work.
- **Accepted when:** every doc in `docs/` is listed in the index with its
  purpose, and the handover is backed up (in git or elsewhere).

### Phase 2: Wider behaviour coverage (frontend, journeys, visual) and the owner's GitHub decisions

**P2.1 GitHub enforcement (owner) and CI upkeep**

- **Priority:** Critical. **Status:** blocked (plan).
- **Prevents:** a red "CI result" merging to `main`; force pushes rewriting
  `main`.
- **Build (owner):**
  - Choose a plan that allows branch protection on this private repository
    (GitHub Pro for a personal account, per GitHub's documentation; verify
    before buying).
  - Then require a pull request and the status check "CI result", up to date,
    with no bypass; block force pushes and deletion.
  - Turn on the dependency graph, Dependabot alerts and Dependabot security
    updates (free).
- **Build (agent):**
  - update `actions/checkout`, `setup-node` and `upload-artifact` to versions
    on Node 24 (removes the warnings);
  - add `.github/dependabot.yml` for npm and actions (weekly, grouped).
- **Tested by:** a test PR with a deliberately failing test must show
  "Merging is blocked"; a direct push to `main` must be refused.
- **Accepted when:** both are observed on GitHub, and the settings are
  recorded in ENGINEERING.md §10.

**P2.2 Missing user journeys and phone runs**

- **Priority:** High. **Status:** partial. **Items 1 to 6 DONE in Phase 2
  stage 3 (2026-12-09, verified locally, uncommitted); items 7 to 9 and the
  payment pages' bank side NOT DONE.**
  - **Built:** `tests/e2e/journeys-more.spec.mjs`, desktop only at stage 3,
    about 1.5 min (stage 4 added the phone runs; see item 9 below).
    - J4 (items 1, 2): the admin adds an event in the Events tab → a member
      finds it on `/events` → a rental tagged for it is listed on the event
      page → the item page shows price per day, deposit and rental length →
      the admin deletes the event → it is gone and the rental is untagged.
      Tagging the rental uses local SQL (the sell form is covered by J1).
    - J5 (item 6): the admin hides a listing in the Listings tab → members
      can't find it → the seller gets a notification with a link → the admin
      shows it again → it is back in the catalog.
    - J6 (payment pages, not in the list above): the paid, failed and
      pending result pages for their owner; another member never sees the
      result. Payment rows come from local SQL, because the local site has no
      bank. Starting a payment and the bank's signed message are covered by
      the `payments` Worker suite, not in a browser.
    - J7 (items 3, 4, 5): a new account confirms its email from the emailed
      link → asks for a reset → sets a new password from the emailed link →
      signs in with it through the form → deletes the account in Settings →
      the old session, the new password and the member page all stop working.
  - **Email links:** `scripts/test-site.mjs` now also writes the local site's
    output to `<test database>/site.log` (git-ignored, removed with the
    folder); `emailLink()` in `tests/e2e/helpers.mjs` reads them.
  - **Real bug found and fixed:** N14. The seller's notification link to
    their own hidden listing was removed at once.
  - **Faults:** `ui-payment-failed-shown-as-checking` (J6) and
    `notif-seller-link-closed` (N14), both caught.
  - **Stage 4 (2026-12-10, verified locally, uncommitted): items 7, 8 and 9
    DONE.**
    - `tests/e2e/notifications-blocks.spec.mjs`, desktop and phone:
      - J8: the notifications bell. Unread badge; a notification opens its
        link and becomes read; a link to a listing that is gone says so;
        dismiss stays dismissed after a reload; mark all read; the open list
        fits on the screen.
      - J9: blocking. carol blocks alice from her page, alice's listings are
        hidden from carol, alice's message is refused in Georgian, and carol
        unblocks her in Settings.
    - Phone runs (item 9): J1 to J6 and J8 to J9 now run on desktop AND the
      360 px phone. J7 stays desktop only: each run spends 2 real sign-ins
      and 1 sign-up of the site's limits (10 sign-ins per 15 minutes, 5
      sign-ups per hour), so a phone copy would bring a full run to the
      sign-in limit. Its forms' phone layout is checked by `register` and
      `public`.
    - **Real bug found and fixed:** N15. On a 360 px phone the notifications
      list started 17 px off the left edge on the Events and Profile pages.
      The phone run failed before the fix.
    - **Faults:** `ui-bell-list-off-screen` (run at phone size: the fault
      runner now accepts `e2e:<spec>@phone`) and `ui-block-hides-nothing`,
      both caught.
    - **Not done:** WebKit (iPhone Safari) is still not tested.
- **Prevents:** breaking flows that users rely on but no test opens.
- **Build:** new journeys (desktop + 360 px phone where the layout differs).
  Shared data is put back afterwards, as in `journeys.spec.mjs`.
  1. A rental listing (deposit, duration) is created and shown correctly.
  2. Events list → event page → listings for that event.
  3. Password reset with the printed link → sign in with the new password.
  4. Email verification link.
  5. Account deletion: data gone, sign-in refused.
  6. Admin hides and approves a listing, and the seller sees the reason.
  7. Notifications bell: list, read, dismiss.
  8. Block a member from their page: chat refused, unblock.
  9. Phone run of J1–J3 (sell form on a phone).
- **Dependencies and risks:**
  - Sign-in rate limits: use saved tokens.
  - The email links come from the test-site log, which needs a helper to read
    them.
  - Runtime: about +3 min.
- **Tested by:** each new journey is shown to fail with a fault injected in
  its flow (P1.2 list).
- **Accepted when:**
  - all 9 pass twice in a row on the same test site;
  - each is listed in `tests/e2e/README.md` and the impact map;
  - the CI total stays under 15 min.

**P2.3 Frontend logic unit tests (no new dependency)**

- **Priority:** Medium. **Status: DONE, Phase 2 stage 1 (2026-12-09,
  verified locally, uncommitted).**
  - **Built, differently from the plan below:**
    - The tests run as normal Node suites inside the existing runner
      (`tests/worker/frontend-lib.test.mjs`, `frontend-app.test.mjs`), so they
      inherit registration, pinning, the registry and fault injection; a
      separate runner would duplicate all of that.
    - Code that needs Vite (the API client, the payment guard, the photo
      helpers, components) is loaded through Vite's own SSR loader, with
      components rendered by `react-dom/server`. No new dependency.
  - **Coverage:** a separate frontend scope
    (`tests/worker/coverage/frontend-scope.json`): 8 `src/lib` modules
    measured, 98% of 303 lines, floor 95%. The other 10 `src/lib` files are
    listed with the reason they aren't measured. Components and pages are not
    line-measured.
  - **Real bug found and fixed:** N12, the payment redirect accepted
    look-alike domains (`evilbog.ge`). A failing test came first
    (`frontend-app` V4), then the fix; it is in the regression checklist.
  - **5 new faults**, all caught.
  - **Not done:** sell-form validation rules live inside the `useSellForm`
    hook (not exported); they stay covered by the browser journey J1.
    Price decimals (N5) are still an open owner decision: the test covers
    whole amounts and the `decimals` option, not the rounding policy.
- **Prevents:** bugs in pure frontend logic that browser tests reach only
  slowly or not at all. Examples: price formatting (N5), dates, member names,
  server-message translation, access rules, sell-form validation rules.
- **Build:**
  - `tests/frontend/*.test.mjs` using Node's built-in `node:test`, for plain
    `.js` modules in `src/lib/` and `shared/` that don't need JSX;
  - registered in `verify` and CI;
  - optional: NODE_V8_COVERAGE for those modules, with the same report.
- **Tested by:** an injected fault in each tested function must fail.
- **Accepted when:** the `src/lib` modules with real logic (about 10) have
  tests of normal and edge cases, and they run in `verify` and CI.

**P2.4 API contract and response-field checks**

- **Priority:** High. **Status: PART 2 (leaks) DONE, Phase 2 stage 2
  (2026-12-09, verified locally, uncommitted); part 1 (renamed or removed
  fields) DONE in stage 4 (2026-12-10).**
  - **Built:** `tests/worker/leaks.test.mjs`.
    - Every GET endpoint from the route inventory is called as a visitor and
      as another member; admin endpoints are called as the admin. The main
      write answers are collected too (sell, message, follow, block,
      favourite, report, profile edit), plus sign-up, member sign-in and admin
      sign-in, and the link-preview HTML pages (`/item/:id`, `/u/:username`).
      79 answers in all.
    - K1: no answer, to anyone, has password or token hashes, session
      versions, canonical emails, Google ids, IPs or user agents.
    - K2: visitors and other members never see another member's email
      (searched as text, so HTML and nested objects count), a suspension
      reason, a bank order id or private account fields.
    - K3: a self-check that the checks catch planted leaks.
    - K4: `shapeUser()` still strips secret columns as a second safety net.
  - Built as a deny-list, not a committed per-endpoint contract file: it
    catches every leak the plan named with no file to keep updated.
  - **Real bug found and fixed:** N13. The admin sign-in answered with the
    full user row (internal `email_canonical`, and any column added later).
    It now uses the same field list as an ordinary sign-in.
  - **4 faults**, all caught: member page with email, item page with seller
    email, `shapeUser` not removing the hash, admin sign-in full row.
  - **Part 1 DONE in stage 4 (2026-12-10, verified locally, uncommitted).**
    - `tests/worker/api-contract.mjs` lists, for 22 endpoints, the 143 fields
      the frontend reads, with their types, as found in `src/`. The checks run
      in `leaks.test.mjs` against real answers, with fixtures so that no list
      is empty:
      - C1: every field is present with its type;
      - C2: every read in `src/lib/api.js` (29) has a contract or a recorded
        reason (only the 8 admin pages), and no reason is stale;
      - C3: the contract answers leak nothing (K1 and K2 rules);
      - C4: a self-check that a renamed field, a changed type and an empty
        list are reported.
    - The protection check reads the contract as text (it never runs it):
      removing a route or a field, loosening a type or excusing a read counts
      as weaker.
    - **Faults:** `contract-field-renamed`, `contract-type-changed`,
      `contract-new-read-unlisted`, `contract-field-dropped` and
      `contract-excuse-added`, all caught.
    - **Limits:** the field lists were taken from `src/` by reading it, not
      generated; a field the frontend starts reading is only checked once it
      is added here. Write answers (POST, PATCH) are not contracted.
  - **Limits:** admin answers are checked only for K1 (admins may see
    emails). Error answers and answers for states the fixtures don't create
    are only as complete as the fixtures.
- **Prevents:** two kinds of failure:
  1. The frontend breaking because a response field was renamed or removed.
  2. **Data leakage through fields**, e.g. an email, `password_hash`,
     `email_canonical` or `is_admin` appearing in a public or other-member
     response.
- **Build:** for every endpoint (driven by the same inventory as the authz
  suite), record the response field names per caller type in a committed
  contract file. A Worker check then fails on:
  - a removed field the frontend uses (found by scanning `src/` for the
    field);
  - an added field from a deny-list of sensitive columns, in any response that
    is not the account owner's own.
- **Dependencies and risks:** the contract changes legitimately; update it
  with the change (as P1.1).
- **Tested by:** adding `email` to the public member response must fail;
  renaming `title` in listings must fail.
- **Accepted when:**
  - every endpoint has a contract;
  - both injected faults fail;
  - the current code passes.

**P2.5 Visual, dark-mode, WebKit and accessibility checks**

- **Priority:** Medium. **Status:** missing.
- **Prevents:** layout breakage (text cut off, overlaps, the N3/N6 class of
  bug), dark-mode contrast problems, Safari-only bugs, accessibility
  regressions.
- **Build:**
  1. Playwright `toHaveScreenshot` for about 12 key pages × {ka, en} × {360,
     1280} × {light, dark}, approved images kept in git. Generated and
     compared **only on CI Linux**, because fonts differ on Windows. A small
     tolerance.
  2. A WebKit (iPhone-sized) project running the smoke specs (public, auth,
     marketplace, journeys J1).
  3. An automated accessibility scan with `@axe-core/playwright` (one
     justified dev dependency) on the same pages, failing on new serious
     issues. N8 and N10 are known exceptions until they are fixed.
- **Dependencies and risks:** screenshots break on intended changes, so the
  owner must approve new images (they are visible in the PR). Watch flakiness
  from animations: disable motion in tests.
- **Tested by:**
  - a 2 px padding change must fail the screenshot test;
  - a removed `aria-label` must fail the scan;
  - a Safari-only CSS issue (if found) gets a test.
- **Accepted when:** the baseline images are approved, and CI fails on the
  injected visual change and on the removed `aria-label`.

**P2.6 Security regression additions**

- **Priority:** High. **Status:** partial.
- **Prevents:** reintroduced XSS, auth bypasses via the open issues, and a
  weaker CSP.
- **Build:**
  - Browser test: a listing, a bio and a chat message containing
    `<img src=x onerror=…>` and `"><script>` render as text and run nothing
    (page error trap).
  - Tests for K1 (members-only pages must not call the API before the access
    check) and K3 (a reset link must not give a suspended member a session).
    Written as failing tests, then the owner decides on the fixes.
  - The CSP must not gain `unsafe-inline` / `unsafe-eval` without a baseline
    update (P1.1).
- **Tested by:** removing escaping in a preview, or rendering a bio as HTML,
  must fail.
- **Accepted when:** the XSS checks are in CI; K1 and K3 have tests (failing
  until fixed, kept out of CI as known failures until the owner decides); the
  CSP is in the baseline.

**P2.7 Dependency upkeep**

- **Priority:** High for zod (the risk acceptance expires on 2027-01-15),
  Medium for the rest.
- **Build:**
  - zod 4 on its own branch;
  - `npm audit fix` (non-breaking) for the development tools, incl. the
    critical `cross-spawn`;
  - vite major upgrade, planned separately.
- **Tested by:** the full `npm run verify` + CI on each branch.
- **Accepted when:** the production audit is clean without an allowlist, and
  there are no critical dev-tool advisories.

### Phase 3: Release safety and production (needs owner accounts or approval)

**P3.1 Deploy gate**

- **Priority:** High. **Status:** missing.
- **Prevents:** deploying code that wasn't verified, or isn't on `main`.
- **Build:** `npm run predeploy` (`scripts/predeploy-check.mjs`). It refuses
  unless all of these hold:
  - on `main`;
  - the working tree is clean;
  - HEAD equals `origin/main`;
  - `npm run verify` passed on this exact tree (stamp, P1.7);
  - no unapplied migration exists without a confirmed D1 restore point (the
    owner answers).

  `docs/OPERATIONS.md` deploy steps call it. Optionally, the owner checks
  "CI result" for that commit.
- **Dependencies and risks:** the deploy itself stays manual and owner-only
  (AGENTS.md). The script never deploys.
- **Tested by:** each refusal condition triggered locally.
- **Accepted when:** every condition refuses as expected, and OPERATIONS.md is
  updated.

**P3.2 Production monitoring**

- **Priority:** High. **Status:** partial.
- **Prevents:** users hitting errors nobody sees.
- **Build:**
  - Owner: Cloudflare Workers error notifications and an uptime monitor on
    `/api/health` (OPERATIONS.md already recommends both).
  - Code: a small `POST /api/client-errors` endpoint (rate-limited, no
    personal data, message + page + build id) called by `ErrorBoundary` and
    `window.onerror`, logged to Workers observability. It goes through the
    authz matrix and the contract checks.
- **Tested by:** a Worker test for the endpoint (limits, size, no personal
  data); a browser test that a thrown render error is reported.
- **Accepted when:**
  - an injected error appears in the Workers logs on staging or local;
  - the owner confirms the alerts are on;
  - the uptime monitor shows "up".

**P3.3 Staging environment**

- **Priority:** Medium. **Status:** missing (ROADMAP phase 2).
- **Prevents:** problems found only on real Cloudflare, or only on real
  phones, after going live.
- **Build (owner approval):** a separate Worker, D1 and R2 (`env.staging` in
  `wrangler.jsonc`), with test data. Migrations are applied there first. A
  phone check there before each release.
- **Accepted when:** staging deploy + migration apply + smoke journeys pass on
  staging before a production deploy, and this is documented.

**P3.4 Backup and restore rehearsal**

- **Priority:** High (R2 has no backup). **Status:** partial.
- **Prevents:** permanent loss of photos; a restore going wrong under
  pressure.
- **Build:**
  - Owner: a periodic R2 copy (a second bucket or an external copy) and a
    periodic D1 export.
  - Agent: a written restore drill done on staging or a local copy: export →
    import → app works (U1-style checks).
- **Accepted when:** one drill is done end to end and recorded with timings,
  and the backup age is checked by the scheduled CI or by hand monthly.

**P3.5 CPU-time budget**

- **Priority:** Low (Medium if staying on the free plan). **Status:** missing.
- **Prevents:** Error 1102 (CPU over 10 ms on the free plan) after a change
  makes a hot route heavier.
- **Build:**
  - in `runtime-smoke`, record the CPU or wall time for login, browse and
    item, compared with a generous budget;
  - in production, watch the Workers metrics (owner).
- **Accepted when:** a deliberately slowed route fails the budget locally.

### Order and size

| Phase | Items | Effort (rough) | External needs |
|---|---|---|---|
| 1 | P1.1–P1.8 | 2–4 sessions | none (P1.7 hook, P1.8 tracking: owner yes/no) |
| 2 | P2.1–P2.7 | 4–7 sessions | owner: GitHub plan, Dependabot switch, image approvals |
| 3 | P3.1–P3.5 | 3–5 sessions | owner: Cloudflare resources, alerts, backups |

Phase 1 comes first because every later item adds tests, and those tests are
only worth something if removing them is noticed (P1.1) and their bite is
re-checked (P1.2). P2.1 (owner) can happen at any time; the sooner the
better.

---

## 7. The standard for every future bug fix (Claude and humans)

Claude works through these steps without asking for approval of ordinary
technical decisions. It stops and asks only where CLAUDE.md §12 and AGENTS.md
require it:

- auth, authorization or production data;
- destructive migrations;
- architectural changes;
- pushing or deploying;
- account, billing or GitHub/Cloudflare settings;
- unclear side effects.

1. **Investigate the root cause.** Read the code path end to end (route, lib,
   middleware, page, component). Explain *why* it happens, not just where.
2. **Identify affected features and dependencies.** Run
   `npm run impact -- <files>`, search for importers, and answer the CLAUDE.md
   §6 questions (phone/desktop, ka/en, light/dark, data, permissions).
3. **Reproduce the bug** on the local test site or in a Worker test. Write
   down the expected and the actual behaviour.
4. **Add or improve the regression test first**, and prove it fails on the
   unfixed code for the right reason. Name it with the bug ID. Once P1.2
   exists, add the fault to the fault list.
5. **Implement the smallest appropriate fix.** No unrelated refactoring, no new
   dependency without need, no weakening of any test or gate. Once P1.1
   exists, any baseline reduction needs a written reason.
6. **Run the impact analysis again** on the actual diff, and run the focused
   tests it lists.
7. **Run full verification:** `npm run verify` (and `npm run audit` if
   dependencies changed). Use `E2E_PORT` if another session may be running.
8. **Review for unintended side effects.** Read the whole `git diff` and check
   `git status` for files that aren't yours. Look at the affected pages in both
   languages, phone + desktop, light + dark.
9. **Document:** add a row to `docs/REGRESSION_CHECKLIST.md` (bug, guard file,
   test IDs) in the same change, and a short note in the handover.
10. **Report honestly**, separately:
    - root cause;
    - files changed;
    - test that failed before / passes now;
    - focused and full results;
    - pages looked at;
    - **what was not verified**;
    - pre-existing vs new failures.

    Commit only what was approved. Never push or deploy without the owner's
    OK.

If the fix breaks something else: stop, find out why, fix the root cause, and
add a test for the missed dependency. If the same bug returns twice, rethink
the design (CLAUDE.md §7).

---

## 8. Target: what a mature system guarantees

When Phases 1–3 are done, Cosmeo should be able to promise:

1. **Nothing reaches `main` or production unverified.** `main` requires a
   green "CI result" through a pull request; deploys are refused unless the
   exact code passed `verify` and is on `main` (P2.1, P3.1).
2. **Protection can't shrink silently.** Removing or loosening any test,
   threshold, exception, access rule or CI step fails CI unless explicitly
   recorded with a reason, visible in review (P1.1).
3. **Tests are proven to bite, continuously.** A weekly run injects known
   faults and fails if any survive (P1.2, P1.3).
4. **Every endpoint is authorized, contracted and tested.** It has an access
   level, an A-vs-B test where it takes an id, a response contract, and no
   sensitive field leaks (existing + P2.4).
5. **Every important journey works in both languages, on a phone and a
   computer, in Chromium and Safari, in light and dark mode,** and looks as
   approved (P2.2, P2.5).
6. **Schema changes are safe by construction.** Migrations are locked,
   reviewed, upgrade-tested from the production state, applied to staging
   first, with a restore point (existing + P3.3).
7. **Every fixed bug has a permanent, named guard**, and the list of guards is
   enforced (existing registry + fault list).
8. **Problems in production are seen within minutes**, and recovery is
   rehearsed (P3.2, P3.4).
9. **Dependency risks are visible and time-limited** (existing gate +
   Dependabot + scheduled run).
10. **Every Claude session follows section 7**, and its claims are checkable
    from the commit (verify stamp, checklist row, report).

**What it will still not guarantee:** that there are no bugs. Tests check
known behaviour, so new kinds of failure still need human judgment, phone
checks, and production monitoring.

---

## 9. Known limitations and external blockers

- **GitHub plan:** no enforceable branch protection on this private repository
  today. CODEOWNERS review is also unenforceable.
- **Owner-only actions:**
  - pushes (the Claude guard);
  - deploys;
  - remote database commands;
  - GitHub and Cloudflare settings;
  - billing;
  - backups;
  - real-data checks (0015 duplicates).
- **No `gh` CLI or Docker locally.** CI is verified by pushing (owner) and
  reading the logs in the built-in browser (signed in by the owner).
- **Windows vs Linux:** local browser tests use Edge, CI uses Chromium. Visual
  baselines must be made on CI only.
- **Free Cloudflare plan:** 10 ms CPU, 7-day D1 Time Travel, no R2 backup by
  default.
- **Workers AI image check** is not exercised end to end (tests mock it; the
  test site switches it off).
- **Payments are off in production.** They are tested in Worker suites only.
- **Measurements to read with care:**
  - Line coverage counts executed lines, not checked results.
  - The endpoint gate needs one successful call per endpoint.
  - The fault-injection proof was one-off.
- **Uncertain in this assessment:**
  - What GitHub plan allows branch protection here: GitHub's documentation
    says GitHub Pro; this was not tried.
  - Whether Cloudflare alerts or an uptime monitor already exist on the owner's
    account: not visible from the repository.

---

## 10. Recommendation for the next phase

Start **Phase 1**, in this order:

1. **P1.1** protection baseline;
2. **P1.2** fault-injection suite;
3. **P1.3** scheduled CI;
4. then P1.4–P1.8.

It is entirely local, needs no money or production access, and makes all
later testing trustworthy: after it, a session can't make CI green by quietly
deleting a check, and the tests are re-proven weekly.

In parallel, the owner decides:

- the GitHub plan for branch protection (P2.1); without it, the gates advise
  rather than enforce;
- turning on Dependabot (free);
- whether to track `docs/PROJECT_HANDOVER.md` in git (P1.8).
