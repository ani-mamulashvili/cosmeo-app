# Regression checklist

Every bug that has been fixed in Cosmeo, and what stops it from coming back.
Required by CLAUDE.md §8. The goal: **a fix must never create a new bug, and an
old bug must never return.** No loops of fixing bugs.

## Rules for every fix (short form of CLAUDE.md / AGENTS.md)

1. Reproduce the bug first. Write a test that **fails** because of it: server
   and logic bugs in `npm run test:worker` (`tests/worker/run-all.mjs`), screen
   bugs in `npm run test:e2e` (`tests/e2e/`, real browser on the local test
   site). Prove the test catches the bug: run it against the old code and
   watch it fail for the right reason.
2. Find the root cause and everything that uses the code you change (pages,
   API routes, phone/desktop, Georgian/English, light/dark).
3. Make the smallest change. No unrelated refactoring.
4. Before calling it done, all of these must pass: the new test,
   `npm run lint`, `npm run build`, then **all** of `npm run test:worker` and
   `npm run test:e2e` (CI runs the same on every push).
   Then check the affected pages and their neighbours in the browser, and
   read the whole `git diff`.
5. If anything else breaks: **stop**, find out why the fix caused it, and fix
   the root cause. Never stack patches. If the same bug returns twice,
   rethink the design.
6. Add the bug to the table below in the same change. Write the guard as the
   test file in backticks, then the test IDs, e.g. `` `payments.test.mjs` Y5 ``:
   `tests/worker/regression-registry.test.mjs` fails if a named guard or ID
   disappears.
7. Never weaken or delete an existing test to make a change pass.

The full process, with commands, is in `docs/ENGINEERING.md` (section 3).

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
| SW1 | Item page quick chat hid an existing conversation and replaced it after sending | `site-sweep` S1, S2; e2e `chat.spec` quick chat (proven to fail on the old code) |
| SW2 | Toasts cut off past the left edge on phones | e2e `marketplace.spec` heart/toast at 360px (proven to fail on the old code) |
| SW3 | `/chat/<bad id>` showed a fake empty chat and polled every 5 s | e2e `chat.spec` "isn't yours" (one request in 6 s) |
| SW4 | Sent message could appear twice (send vs. refresh race) | `site-sweep` S2; e2e `chat.spec` (count stays 1 after a refresh) |
| SW5 | Button inside a button on Profile (console error) | e2e `profile-admin.spec` (no `button button`; row opens; "+ New" → /sell) |
| SW6 | Georgian Messages tab titled with the Notifications word; Wishlist title ≠ heading | `site-sweep` S5; e2e tab titles |
| SW7 | "საჩივარი" used for report | `site-sweep` S4 (all Georgian wording rules) |
| SW8 | Deleted accounts shown as English "Deleted User", linked to a missing profile | `site-sweep` S3 + browser check (no e2e: needs a deleted account in the test data) |
| SW9 | Photo buttons labelled in English only | `site-sweep` S6; e2e `marketplace.spec` item page |
| SW10 | Quick chat close/send buttons without labels | e2e `chat.spec` (finds them by their Georgian labels) |

Full-site audit fixes (1 Dec 2026, `docs/BUG_LIST_2026-12-01.md`):

| # | Bug | Guard |
|---|---|---|
| B1 | Settings → Change password did nothing: the password form was nested inside the profile form, so "Save password" reloaded the page | e2e `profile-admin.spec` "change password in Settings (erin)" (proven to fail on the old code) + "profile Save button still saves"; the other Settings sections were re-checked once by hand-run scripts (avatar + Save, Enter to save, username error, cover, look, email switch, unblock, delete dialog, sign out everywhere) |
| B2 | A boost paid for a listing that was sold or deleted during payment was recorded as applied (money taken, no refund notice) | `payments.test.mjs` Y5 (failed before, passes after); Y1–Y4 unchanged |
| B6 | Admin toast said "…ღია საჩივრები დაიხურა" (wording rule: რეპორტი) | `site-sweep` S4 now scans every .js/.jsx/.mjs file in `src/`, `worker/` and `shared/` (it used to scan only the translation files, which is how the admin text slipped through); `translations` T4 keeps the admin text and its English entry identical |
| B10 | The sell form printed debug lines (with upload addresses) in every visitor's browser console | `site-sweep` S7: no `console.log`/`console.debug` anywhere in `src/` (failed on the 4 lines, passes after); the sell flow (publish, edit, sold/available, delete, back a step) re-checked on desktop and phone with an empty console |
| B8 | In English mode 11 pages kept the Georgian home title (landing, forgot/reset password, verify email, admin sign-in, onboarding, the item/member/event not-found pages, unknown addresses); editing a listing was titled "List an Item" | e2e `titles.spec.mjs` (desktop + phone): every page's English title, the Georgian home title still identical to `index.html` (search engines), Georgian "page not found", a visitor on an unknown address still sent to the landing page; proven to fail on the old code |
| B7 | Six icon-only controls had no name for screen readers (phone bar + Sell, catalog filter, back on Terms and Settings, sell-form photo ×, for sale / for rent switches without on/off state) | e2e `labels.spec.mjs` (desktop + phone): each control's name from the site's own texts, the filter's `aria-expanded`, the switches' `role="switch"` + `aria-checked` changing on tap; proven to fail on the old code |
| B9 | Tap targets too small on phones: show-password eye 16×16 (sign-in, admin sign-in, sign-up, reset), sign-up age checkbox 16×16, catalog sort menu 20px tall, Settings links 16–20px tall | e2e `tap-targets.spec.mjs` (phone, 360px): every target at least 24×24 px (WCAG 2.5.8), the bigger age-checkbox area still ticks the box and keeps its spoken name; proven to fail on the old code. Same look: screenshots of all six spots before and after the fix were pixel-identical (6 Dec) |
| SU1 | Owner request (6 Dec): the sign-up page had too much text ("join" three times at the top, a 4-line age box). Removed the "join" pill and the second line (texts `joinBadge` / `authSubtitleRegister` deleted), shortened `ageConfirmCheckbox` (same meaning; the full rule stays in Terms), heading gap kept for compact pages without a subtitle (`AuthLayout`, only the sign-up form) | e2e `register.spec.mjs` (desktop + phone): one heading, no pill or second line, the short age text, labels / hints / safety link / consent line / sign-in link still there; the age box is still required and a full sign-up through the form reaches the check-your-inbox screen. Before/after screenshots checked (ka + en, phone + desktop). The test site now clears its own rate-limit counters after seeding, so a form sign-up is possible in tests |
| N1 | A two-word Georgian catalog search ("ჯენშინის კოსტიუმი") failed with a server error, and the admin member search failed for long emails. Cause: D1 refuses `LIKE` patterns over 50 bytes and a Georgian letter is 3 bytes. Fix: `containsSql` (`instr(lower(col), lower(?)) > 0`, `worker/lib/listings.js`) in the catalog and admin searches: same matching (anywhere in the text, English letters in any case, `%` and `_` literal), no length limit. The username search (`/api/auth/search-user`, "starts with") was not changed: it does not fail, because the `username COLLATE NOCASE` index (migration 0015) lets SQLite answer it without the pattern check. | worker `marketplace` B1b (20-letter Georgian title, Georgian description, long no-match, 100 letters, case, `%`, `_`, sold and suspended sellers stay out), `admin-routes` U1b (64-character email, case, long Georgian), `audit-fixes` F4b (username search: starts-with, case, `_`/`%` literal, never yourself, long input → empty list; guards the index dependency). B1b and U1b failed (500) before the fix. Browser check on the test site: Georgian searches with and without a match, English searches unchanged, phone + desktop |
| N2 | When the catalog couldn't load (e.g. N1), the previous listings and their count stayed on screen with no message, so a failed search looked like it matched everything. Fix (`Browse.jsx`): on a failed first-page load the list empties, the count line hides, and "Couldn't load the listings / check your connection / Try again" shows (same look and texts as the item page's error; one new text `browse_load_failed`, en + ka). "Try again" loads again. A failed "Show more" is unchanged (keeps what is shown). | e2e `browse-errors.spec.mjs` (desktop + phone): a forced server error empties the list, hides the count, shows the message, and "Try again" brings the result back. It failed before the fix (5 old listings / the old count still shown). A second test keeps the normal "nothing found" screen unchanged. Normal catalog compared with the bug-sweep screenshots of the old code: only test-data differences (an unread badge, a test rating). Error screen checked in ka + en, light + dark, phone + desktop |
| N4 | A message with a long link (e.g. a normal Instagram link) or a very long word ran off the screen: the bubble sized itself to the longest word, so the start of the message was cut off (up to 1,947 px off-screen) and the quick chat scrolled sideways. Fix: `[overflow-wrap:anywhere]` on the message bubble in `Chat.jsx` and `QuickChat.jsx` (a long word may break inside the bubble; normal text still wraps between words). The inbox preview was already clipped to one line and is unchanged. | e2e `chat-long-text.spec.mjs` (desktop + phone): a long link and a 300-letter word stay inside the screen on the chat page and in the quick chat, the inbox preview too, and nothing scrolls sideways. It failed before the fix. Existing `chat.spec.mjs` unchanged and passing. Normal chat compared with the bug-sweep screenshots: only message times differ. Long link checked at 360 / 320 px (light, dark), desktop, and in the quick chat |
| N3 | The item page's action buttons ran past their card: in Georgian on phones the main "მიწერე გამყიდველს" (listing for sale and rent) and the owner's "delete" were cut off; at 320 px also in English ("Message Seller", "Delete Listing"); in English at 360 px "Message Seller" stuck out of the card by ~9 px; and on desktop the long Georgian owner labels pushed the side panel ~11 px wider than designed (narrower photo). Cause: the shared Button style never wraps text (`whitespace-nowrap`) and the two button rows couldn't wrap. Fix (`ItemDetail.jsx`, the two rows only): the rows may wrap (buttons stack when they can't sit side by side), and the sold / delete / message buttons may wrap their label to two lines (`h-auto min-h-14 whitespace-normal`). The rent-price button is unchanged (its content is short; letting it grow made it 5 px taller, so that was undone). The shared Button component is unchanged. | e2e `item-buttons.spec.mjs`: 5 versions (sale, rent, sale + rent, own, own sold) × ka + en × 360 + 320 px phone and desktop; every button on screen, inside its card, text not clipped. It failed before the fix (6 versions). Before/after screenshots of all 35 views (incl. 768 px): rent-only, English desktop and tablet views pixel-identical; changes only where labels didn't fit |

## Known open issues (not fixed yet)

| # | Issue | Why not fixed | Test |
|---|---|---|---|
| K3 | A suspended member can still get a session through a password-reset link (reset issues a new token without the suspension check that sign-in has). Every marketplace API refuses suspended accounts and the app shows the suspension screen, so the session can only change the member's own profile. | Auth code: owner approval first; low impact. Proposed: reset (and email verification) return the same suspension answer as sign-in, without a token. | none yet |
| K1 | A signed-out visitor who opens `/home` or `/item/<id>` (seen; `/browse` likely the same) sees that page for a moment, and it asks the API once (refused with 401) before the redirect to the landing page. No data is shown; the server refuses correctly. | The fix changes which pages are shown before launch (access logic): owner decision first (CLAUDE.md §12). Proposed: show those pages only once access is known (signed in with access, or after the public launch). | e2e `public.spec` allows those 401s explicitly; remove the allowance when K1 is fixed |
