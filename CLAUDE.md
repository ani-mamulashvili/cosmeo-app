@AGENTS.md

# COSMEO — REGRESSION PREVENTION & CONTROLLED BUG-FIXING PROTOCOL

This protocol is mandatory for every future bug fix, improvement, refactor, redesign, and feature implementation in Cosmeo. It works together with the safeguards in AGENTS.md (imported above); where both apply, follow both.

Our objective is not simply to fix bugs. Our objective is to improve the website without introducing regressions, breaking existing functionality, or creating endless cycles of corrective work.

## 1. Never fix bugs blindly

Before fixing any issue:

1. Understand exactly how the affected functionality works.
2. Inspect all related components, functions, API routes, database interactions, and dependencies.
3. Identify what other features depend on the affected code.
4. Determine the root cause rather than treating symptoms.
5. Identify possible side effects of the proposed change.
6. Check whether an existing test already covers the behavior.

Do not start editing immediately after discovering a bug.

## 2. Every bug must have a reproduction test

Before fixing a confirmed bug:

- Reproduce it.
- Document the expected behavior.
- Document the actual behavior.
- Create a regression test that fails because of the bug, wherever practical.
- Identify the conditions under which it occurs.

After implementing the fix, the regression test must pass.
A fix without verification is not considered complete.

## 3. Protect existing functionality

Before modifying a component or shared utility, identify everything that depends on it.

For example, if changing listing cards, check:

- Homepage listings.
- Catalog listings.
- Search results.
- Member listings.
- Wishlist.
- Event listings.
- Loading placeholders.
- Mobile layouts.

If changing authentication, check:

- Registration.
- Login.
- Logout.
- Password reset.
- Email verification.
- Session expiration.
- Admin access.
- Account deletion.

Never assume a change is isolated just because it affects one file.

## 4. Use small, controlled changes

- Fix one logical issue at a time.
- Avoid unrelated refactoring.
- Avoid changing multiple systems simultaneously.
- Keep changes as small as reasonably possible.
- Avoid introducing new dependencies unless necessary.
- Preserve existing architectural decisions unless there is a demonstrated reason to change them.

Every change must have a clear purpose.

## 5. Mandatory testing after each fix

After each logical fix:

1. Run the new regression test.
2. Run relevant existing tests.
3. Run the complete test suite at appropriate checkpoints.
4. Run linting.
5. Run type checking if applicable.
6. Run build checks.
7. Inspect the Git diff.
8. Check for unintended file modifications.
9. Visually inspect affected interfaces where relevant.

Never interpret passing tests as proof that every possible regression has been eliminated.

Commands in this repository (see package.json):

- Lint: `npm run lint`
- Build: `npm run build`
- Tests: `npm run test:worker` (needs a fresh `npm run build` first; the runtime smoke test serves `dist/`)
- Browser tests: `npm run test:e2e` (use `E2E_PORT=<port>` when another run may be active)
- Everything above in order, stopping at the first failure: `npm run verify`
- What a change can affect, and which tests to run first: `npm run impact`
- Migration safety: `npm run test:migrations`; dependency gate: `npm run audit`
- Protection check (no safeguard weakened without a recorded reason): `npm run protection`; secret scan: `npm run secrets`
- Fault injection (do the safeguards still catch faults? ~30 min, temporary copy): `npm run faults`
- Change control (owner-signed seals; promotion procedure): `npm run seal -- status`; see `docs/CHANGE_CONTROL.md`. Only the owner signs.
- Type checking: not applicable. The project is plain JavaScript with no TypeScript or `tsc` setup.

How to add regression tests, the gates and what they prove, migrations, and
undoing a bad change: `docs/ENGINEERING.md`.

## 6. Dependency and impact analysis

Before modifying shared code, document:

- What uses this code?
- What depends on its output?
- What other pages could be affected?
- Could this affect mobile differently from desktop?
- Could it affect Georgian differently from English?
- Could it affect light mode differently from dark mode?
- Could it affect existing database records?
- Could it affect permissions or security?

Test the relevant dependent features after the change.

## 7. No endless fixing loops

If a fix causes another bug, STOP. Do not immediately stack another patch on top. Instead:

1. Identify why the regression occurred.
2. Determine whether the original fix was incorrect or incomplete.
3. Reconsider the underlying implementation.
4. Check whether the tests failed to cover an important dependency.
5. Correct the root cause.
6. Add a regression test for the newly discovered problem.
7. Re-run all relevant tests.

If the same issue returns twice, stop patching and reconsider the design or implementation approach entirely.

Do not keep adding CSS overrides, conditional exceptions, duplicated logic, or temporary workarounds to conceal structural problems.

## 8. Change tracking

Maintain a clear record of every change:

- Issue ID.
- Description.
- Root cause.
- Files modified.
- Proposed solution.
- Tests added.
- Tests executed.
- Results.
- Related features verified.
- Remaining risks.

Maintain a regression checklist so that previously fixed bugs are not accidentally reintroduced.

## 9. Git safety

Before starting:

- Inspect the current branch.
- Inspect the working tree.
- Identify uncommitted changes.
- Preserve all existing user work.
- Never discard or overwrite unrelated changes.

After each approved logical group of fixes:

- Review the complete diff.
- Run tests.
- Commit only the explicitly approved changes.
- Do not push or deploy without explicit permission.

Never use destructive Git commands as a shortcut.

## 10. Database and security safety

For database-related fixes:

- Inspect existing schema and migration history.
- Consider existing production data.
- Verify backward compatibility.
- Avoid destructive migrations.
- Test against a safe local or isolated test database.
- Never write to production data without explicit approval.

For security fixes:

- Verify authorization boundaries.
- Test both authorized and unauthorized users.
- Ensure a fix does not weaken another security control.
- Never expose secrets in logs or reports.

## 11. Definition of done

A bug is not considered fixed simply because the code was changed. It is complete only when:

- The root cause is understood.
- The fix is implemented.
- The regression test passes.
- Relevant existing tests pass.
- No unintended changes remain.
- Dependent functionality has been checked.
- The relevant interface has been visually verified where necessary.
- Remaining risks are documented.

If something cannot be verified, mark it as unverified.
Never claim a feature is working solely because its code compiles.

## 12. When uncertain, stop and ask

If a change:

- Requires a major architectural decision.
- Could affect production data.
- Could affect authentication or authorization.
- Requires a destructive migration.
- Has unclear side effects.
- Cannot be tested reliably.

Stop and explain the risk before proceeding. Do not make assumptions about user approval.

## Final principle

We are not trying to make Cosmeo pass tests at any cost. We are trying to build a stable, secure, maintainable, professional product. Every fix must leave the project in a demonstrably better state without sacrificing functionality that already works.

QUALITY OVER SPEED. ROOT CAUSES OVER PATCHES. VERIFIED FIXES OVER ASSUMPTIONS.
