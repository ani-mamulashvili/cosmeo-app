# Cosmeo documents: which one is current for what

| Document | Use it for | In git? |
|---|---|---|
| `ENGINEERING.md` | **How to work**: the gate (`npm run verify`), the protection check, fault injection, fixing a bug, change-impact review, migrations, dependencies and secrets, undoing a change, GitHub settings, rules for Claude sessions | yes |
| `REGRESSION_CHECKLIST.md` | Every fixed bug and the test that guards it (enforced by the registry suite) | yes |
| `BUG_PREVENTION_ROADMAP.md` | The plan and status of the quality system (phases, items, acceptance criteria, verified results) | not yet (new) |
| `OPERATIONS.md` | Running the live site: health, logs, rollback, D1 restore, secrets (names only), deploying | yes |
| `security/audit-allowlist.json` | Accepted dependency risks, each with a reason and an expiry | yes |
| `BUG_LIST_2026-12-01.md`, `BUG_LIST_2026-12-06.md` | Bug reports of those sweeps (history; current status is in the checklist) | yes |
| `HOMEWORK.md` | Owner tasks outside the code (accounts, settings, phone checks) | yes |
| `ROADMAP.md` | Product roadmap (launch phases) | **no** (untracked) |
| `POLISH_LIST.md` | Small visual polish ideas | **no** (untracked) |
| `PROJECT_HANDOVER.md` | Full history of every session: decisions, results, resume points | **no** (untracked on purpose since 2026-12-01) |

## Owner decision pending: the untracked documents

`PROJECT_HANDOVER.md` is the only complete record of the project's history,
but it is not in git: no history, no backup, nothing on GitHub. The same goes
for `ROADMAP.md`, `POLISH_LIST.md` and (until committed) this roadmap.

The secret scan (`npm run secrets`) already reads untracked files, and found
no credentials in any of them on 2026-12-08. Recommended: track them, or keep
a backup elsewhere. Either way it's the owner's decision. The handover was
kept untracked deliberately during the safety-guard audit.

## Older material

- `tests/guard/handoff/HANDOFF.md`: a historical snapshot of the guard audit.
- `tests/worker/README.md` and `tests/e2e/README.md`: the test suites.
