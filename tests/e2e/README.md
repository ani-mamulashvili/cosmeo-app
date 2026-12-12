# Test site and browser tests

## Local test site

```powershell
npm.cmd run test-site
```

This builds Cosmeo and starts a complete copy of it at http://localhost:8790,
with its own fresh database (`.wrangler/test-site-8790/`, git-ignored) and test
data: four accounts, five listings with photos, an event and a chat. Stop it
with Ctrl+C.

| Account | Password | What it has |
|---|---|---|
| alice@test.local | TestSite-2026-local | 2 listings, a chat with bob |
| bob@test.local | TestSite-2026-local | 2 listings (one rental), the chat with alice |
| carol@test.local | TestSite-2026-local | 1 listing |
| owner@test.local | TestSite-Admin-2026-local | admin, sign in at `/secret-admin-gate` |

These are **test passwords for this local site only** (`scripts/test-site-data.mjs`).

- `--keep`: keep the data from the last run (otherwise each start is fresh).
- `--no-build`: skip the build.
- `--port 8795`: use another port.

Email links (verification, password reset) are printed in the terminal
instead of being sent. Nothing talks to Cloudflare, and no secret or real data
is used.

## Browser tests (Playwright)

```powershell
npm.cmd run test:e2e
```

These start their own fresh test site on port 8791, then open real pages in a
browser at desktop size (1280×800) and phone size (360×780). Locally they use
the Microsoft Edge already on Windows; CI downloads Chromium on the CI machine.
Any error in the browser console fails a test unless the test allows it
explicitly. A report with screenshots of failures is written to
`playwright-report/` (open it with `npx playwright show-report`).

| File | Covers |
|---|---|
| `public.spec.mjs` | landing page, members-only pages closed to visitors, sign-in and terms pages |
| `auth.spec.mjs` | wrong password, sign in through the form, sign out (desktop only: sign-ins are rate-limited) |
| `marketplace.spec.mjs` | catalog with filters and search, item page, hearts and wishlist, toast on screen |
| `chat.spec.mjs` | quick chat history, inbox, chat page, no duplicate messages, chat that isn't yours; your own last message starts with "You:" in your inbox, not in the other person's (P23); inbox item photo and Sold chip (P24), the item strip in the chat with the seller's Mark as sold (P25), Sent then Read under your last message (P26); on computers the chats in a sidebar on the left with the open chat on the right, tablets and phones unchanged (P27) |
| `profile-admin.spec.mjs` | profile listings row, settings, admin panel closed to members, admin dashboard |
| `titles.spec.mjs` | browser-tab titles in English and Georgian, including not-found pages and editing a listing (B8) |
| `labels.spec.mjs` | names for icon-only buttons and the sell form's on/off switches (B7) |
| `tap-targets.spec.mjs` | phone only: small controls are at least 24×24 px to tap (B9); the chat notice's × and an attached photo's × (N7, both projects at 360 px) |
| `register.spec.mjs` | the simpler sign-up page, the required age box and a full sign-up through the form |
| `journeys.spec.mjs` | desktop and phone (360 px): complete journeys: list an item with a photo through the 3-step sell form → catalog → a follower is notified → edit → sold → back on sale → delete; follow / unfollow a member; report a member → the admin resolves it. Shared data is put back even when a step fails |
| `item-buttons.spec.mjs` | item page action buttons fit inside their card on phones, in both languages (N3); one "message the seller" button on every listing a buyer can contact, and it opens the chat (P6) |
| `item-layout.spec.mjs` | item page: on phones title, price and the message button fit on the first screen (P7); on computers the details follow the card (P8); decimal prices and the sell form's 2-decimal rule (P17); the main photo shows whole on a blurred fill (P20); PC photo fits the screen (P18) |
| `journeys-more.spec.mjs` | J4 to J6 on desktop and phone, J7 desktop only (it spends real sign-ins and a sign-up of the site's limits): J4 the admin adds an event → a tagged rental shows on it with price per day, deposit and length → the admin deletes it; J5 the admin hides a listing → members can't find it, the seller is told with a link (N14) → shown again; J6 payment result pages (paid / failed / pending; another member sees no result); J7 account lifecycle: confirm the email and reset the password from the emailed links (read from the test site's `site.log`, `emailLink()`), sign in with the new password, delete the account in Settings |
| `notifications-blocks.spec.mjs` | desktop and phone: J8 notifications bell (erin): unread badge, a notification opens its link and becomes read, a link to a listing that is gone says so, dismiss stays dismissed after a reload, mark all read; the open list fits on the screen (N15). J9 carol blocks alice from her page: alice's listings are hidden from carol, alice's message is refused in Georgian, carol unblocks her in Settings |
| `consistency.spec.mjs` | phone vs desktop consistency (C1–C24): bottom sheets not covered by the tab bar, tab bar hidden while selling, the same menu on phone and desktop, unread count on both, a way into and out of the admin panel, one rule for header buttons, one language button, back arrows that stay on Cosmeo, the same profile numbers as the public page, and on desktop: page titles on one of two columns with headers below the top menu; and the polish items P9 (see all on one line), P10 (search hint fits), P11 (chip rows fade), P15 (/login while signed in), P19 (event date once); on computers Messages stays the current menu link in an open chat (P28) |

Two runs at the same time (e.g. two sessions in one folder) must not share port 8791: start the second with `$env:E2E_PORT = "8801"` (its own port, database and login file).

Each fixed screen bug gets a test here (see `docs/REGRESSION_CHECKLIST.md`).
Tests run one after another on one shared database, and every test must pass
when run again (put changed data back, use unique message texts).
