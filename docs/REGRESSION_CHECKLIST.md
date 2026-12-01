# Regression checklist

Every bug that has been fixed in Cosmeo, and what stops it from coming back.
Required by CLAUDE.md §8. The goal: **a fix must never create a new bug, and an
old bug must never return.** No loops of fixing bugs.

## Rules for every fix (short form of CLAUDE.md / AGENTS.md)

1. Reproduce the bug first. Write a test that **fails** because of it, added
   to `npm run test:worker` (`tests/worker/run-all.mjs`). Where a test isn't
   practical (pure layout), write down the exact browser check instead.
2. Find the root cause and everything that uses the code you change (pages,
   API routes, phone/desktop, Georgian/English, light/dark).
3. Make the smallest change. No unrelated refactoring.
4. Before calling it done, all of these must pass: the new test,
   `npm run lint`, `npm run build`, then **all** of `npm run test:worker`.
   Then check the affected pages and their neighbours in the browser, and
   read the whole `git diff`.
5. If anything else breaks: **stop**, find out why the fix caused it, and fix
   the root cause. Never stack patches. If the same bug returns twice,
   rethink the design.
6. Add the bug to the table below in the same change.
7. Never weaken or delete an existing test to make a change pass.

## Fixed bugs and their guards

Earlier rounds are guarded by whole suites (see `tests/worker/README.md`):

| Round | Guarded by |
|---|---|
| Phase 1–5 backend port (schema, auth, marketplace, chat, community, media clean-up) | `d1-schema`, `auth`, `marketplace`, `messages`, `community`, `media-cleanup`, `runtime-smoke` |
| Bug review, 24 Nov 2026 (double submits, races, odd inputs) | `bug-review.test.mjs` |
| Audit fixes, 26 Nov 2026, batches 1 and 2 | `audit-fixes.test.mjs`, `batch2.test.mjs` |
| Admin routes and moderation rules | `admin-routes.test.mjs` |
| Payments, events, catalog sorting | `payments.test.mjs`, `events.test.mjs` |
| Missing translations, untranslated server messages | `translations.test.mjs` |
| First-admin script | `bootstrap-admin.test.mjs` |

Site-wide bug sweep, 1 Dec 2026 (branch `bugfix/site-sweep`):

| # | Bug | Guard |
|---|---|---|
| SW1 | Item page quick chat hid an existing conversation and replaced it after sending | `site-sweep` S1, S2 + browser: item with an earlier chat shows it |
| SW2 | Toasts cut off past the left edge on phones | Browser at 375px: toast 16px from both edges; desktop still bottom right |
| SW3 | `/chat/<bad id>` showed a fake empty chat and polled every 5 s | Browser: "Conversation not found", no repeat requests |
| SW4 | Sent message could appear twice (send vs. refresh race) | `site-sweep` S2 |
| SW5 | Button inside a button on Profile (console error) | Browser: no `button button`, no console warning; row opens list; "+ New" opens /sell |
| SW6 | Georgian Messages tab titled with the Notifications word; Wishlist title ≠ heading | `site-sweep` S5 |
| SW7 | "საჩივარი" used for report | `site-sweep` S4 (all Georgian wording rules) |
| SW8 | Deleted accounts shown as English "Deleted User", linked to a missing profile | `site-sweep` S3 + browser |
| SW9 | Photo buttons labelled in English only | `site-sweep` S6 + browser |
| SW10 | Quick chat close/send buttons without labels | Browser (accessibility tree) |
