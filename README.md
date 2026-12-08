# Cosmeo

Georgia's cosplay marketplace (https://www.cosmeo.shop) — buy, sell and rent
cosplay costumes, wigs, props and accessories. Invite-only for now: visitors
join a waitlist; members with an invite (VIP) get full access.

Private repository. Other guides: **docs/HOMEWORK.md** (status and to-do list),
**docs/OPERATIONS.md** (running the live site: logs, rollback, restore, secrets),
**AGENTS.md** (rules for AI assistants), `tests/worker/README.md` (tests).

## How it is built

One **Cloudflare Worker** named `cosmeo` serves everything:

| Part | What | Where |
|---|---|---|
| Website | React 18 + Vite, Tailwind, Wouter routing, i18next (Georgian `ka` is the default, English `en`) | `src/` → built into `dist/` |
| API | Hono on the Worker, all routes under `/api` | `worker/` |
| Database | Cloudflare **D1** `cosmeo` (SQLite) | schema in `migrations/` |
| Photos | Cloudflare **R2** bucket `cosmeo-media-prod`, served at `/api/media/…` | — |
| Email | Resend (verification, password reset, waitlist, new-message emails) | `worker/lib/email.js`, `worker/lib/messageEmail.js` |

Worth knowing:
- **Sign-in is email + password only.** Passwords: PBKDF2 (Web Crypto). Sessions:
  signed tokens revoked through `users.session_version`.
- **Admins** sign in at `/secret-admin-gate` and are created only with
  `scripts/bootstrap-admin.mjs` (never promoted through the site).
- **Photos are resized in the browser** (`src/lib/imageUtils.js`) into a full
  image and a thumbnail; the Worker only checks the bytes (`worker/lib/imageInfo.js`).
- **Server messages are in English;** their Georgian versions live in
  `src/lib/serverMessages.js` (a test fails if one is missing).
- **Link previews:** `/item/:id` and `/u/:username` run the Worker first, which puts that
  item's or member's photo, title and price into `index.html` for Messenger, Instagram
  and other apps (`worker/lib/sharePreview.js`; default picture `public/share-card.jpg`).
- **New-message emails:** at most one per chat every 3 hours, only while unread, never
  the message text, at most 60 a day; members switch them off in Settings.
- **Paid extras (switched off):** boosts and extra listings through Bank of Georgia online
  payments (`worker/lib/bog.js`, `worker/routes/payments.js`). On only when `PAYMENTS_ENABLED`
  is `"true"` and the secrets `BOG_CLIENT_ID` / `BOG_CLIENT_SECRET` are set. Members pay on the
  bank's page; an extra is switched on only by the bank's signed "completed" message.
- **Automatic picture check:** profile pictures, cover photos and listing photos are checked by
  Cloudflare Workers AI (`worker/lib/imageCheck.js`, model Llama 3.2 Vision) before they are stored;
  clearly explicit or violent pictures are refused, costumes and props are fine. If the AI is
  missing or fails, uploads go through (logged). `IMAGE_CHECK="off"` switches it off. Local runs
  and tests use `--local` / `remoteBindings: false`, so they never call the real AI.
- **Events:** admins add conventions, meetups and photoshoots in the admin dashboard
  (Events tab, `worker/routes/adminEvents.js`); members see them at `/events` and can tag a
  listing "for event X" in the Sell form (`listings.event_id`, migration 0012). The catalog
  sorts by newest or price (`/api/listings?sort=price_asc|price_desc`).
- **Look and feel:** one palette — lavender (main), light blue (rentals, links, info), light
  pink (likes, badges), gold only for "top" and boosts — defined once as colour tokens in
  `src/index.css` and named in `tailwind.config.js` (`lavender`, `info`, `blush`, `gold`, each
  with `soft` and `ink`). Pastels are backgrounds; text uses the `ink` shades (all pass
  contrast, light and dark). The even lavender → light blue → light pink gradient
  (`.btn-signature`, `.bg-signature`) is only for the special buttons and highlights: Sell,
  Publish, event buttons and banners, waitlist and sign-in buttons, the desktop home hero.
  Every other button is plain lavender (`.btn-lavender`). Five text sizes: `.type-display` (big headlines, Fredoka +
  Noto Sans Georgian, served from `public/fonts/`), `.type-title`, `.type-heading`,
  `.type-body`, `.type-caption`. Georgian texts speak to the member as "შენ".
- **Logo:** warm gradient — mostly lavender, a small periwinkle touch in the middle, ending in
  light pink (`LOGO_STOPS` / `LOGO_COLORS` in `src/lib/brand.js`). `src/lib/brand.js` holds the artwork; `Logo` (moon + wordmark, always links home),
  `BrandMark` (bold for small sizes, `variant="fine"` for large) and `Wordmark` use it. After
  changing it, run `node scripts/make-icons.mjs` to rebuild the favicon and app icons.
- **Invite codes** (admin dashboard → Invites; migration 0013): each code can have a number of
  sign-ups and an end date. The Waitlist tab's VIP invite makes a personal code (1 sign-up,
  30 days). The invite link check is rate-limited; codes are never written to the admin log.
- **Moderation:** 3 open reports from different members hide a listing until an admin shows it
  again or deletes it (Listings tab, with a reason the seller is told). Suspensions have a reason
  and an end date; the member sees both when signing in. Admins read a reported chat from the
  Reports tab (each opening is logged).
- **Security headers** for every page: `public/_headers` (static files) and
  `worker/lib/securityHeaders.js` (Worker answers) — keep them the same (a test checks). The
  Content-Security-Policy only *reports* for now (browser console).
- A **daily job** (03:17 UTC) counts photos no listing uses
  (`worker/jobs/cleanupMedia.js`); it deletes nothing unless `MEDIA_CLEANUP=delete`. The same
  run ends suspensions whose time is up and forgets old notifications (`worker/jobs/housekeeping.js`).

## Folders

```
src/                         website (React)
  App.jsx                    routes, page loading, access rules (waitlist, admin)
  pages/
    auth/                    sign-in, sign-up, password reset, email check, invite, welcome slides
    marketplace/             home, catalog, item page, member page (/u/name), sell, wishlist
      item/                  item page parts: gallery, details, quick chat, rate the seller
      sell/                  sell form: useSellForm (data + logic), one file per step
    account/                 profile and settings
      profile/               my listings, rate the buyer
      settings/              blocked members, new-message emails switch
    messages/                inbox and chat
    admin/                   admin sign-in and dashboard
      tabs/                  one file per dashboard tab
    info/                    terms & safety, waitlist landing page
    events/                  events list and event page
  components/                parts used on several pages (ui/ = basic building blocks)
  context/ hooks/ lib/       sign-in state, theme, API client, photos, helpers
  locales/{ka,en}/           all texts, Georgian first
worker/                      API on Cloudflare (Hono)
  routes/                    one file per area: auth, listings, messages, admin, …
  lib/ middleware/ jobs/     helpers, access checks, the daily clean-up job
migrations/                  database changes, applied in order (0001, 0002, …)
shared/                      code used by both website and API (listing title rules)
scripts/                     bootstrap-admin.mjs (first admin), make-icons.mjs (favicon + app icons)
tests/worker/                automated tests (local only)
public/                      icons, share picture, headline font, Cloudflare headers
wrangler.jsonc               Worker settings: bindings, domains, schedule (no secrets here)
eslint.config.js             code checker settings (`npm run lint`)
```

## Working on it locally (Windows PowerShell)

PowerShell on this PC blocks `.ps1` scripts, so use `npm.cmd` / `npx.cmd`.

```powershell
git pull
npm.cmd ci
npx.cmd wrangler d1 migrations apply DB --local   # once, creates the local test database
npm.cmd run dev:api                                # terminal 1: the Worker on :8787 (local database, development mode)
npm.cmd run dev                                    # terminal 2: the website on :5000 (forwards /api to :8787)
```

Then open http://localhost:5000. In development mode the Worker uses a random
sign-in secret and does not send emails. Everything local uses a local copy of
the database and photo storage — never production.

## Tests

```powershell
npm.cmd run verify        # lint, build, Worker tests + gates, browser tests
npm.cmd run impact        # what your change can affect, and what to test
```

Everything must pass before merging into `main`; CI runs the same checks.
How to add tests and verify a fix: `docs/ENGINEERING.md`. Test lists:
`tests/worker/README.md`, `tests/e2e/README.md`.

## Settings and secrets (names only — never put values in files or chat)

| Name | Kind | Purpose |
|---|---|---|
| `JWT_SECRET` | secret | signs sign-in sessions (changing it signs everyone out) |
| `RESEND_API_KEY` | secret | sends emails; without it no emails go out |
| `CLIENT_URL` | setting | site address used in email links |
| `PUBLIC_LAUNCH` | setting | `"true"` opens the site to everyone (waitlist off) |
| `MEDIA_CLEANUP` | setting | `delete` lets the daily job remove unused photos |

Secrets are set with `npx.cmd wrangler secret put NAME` (hidden prompt).

## Deploying

Only with the owner's OK. Steps and rollback: **docs/OPERATIONS.md** → "Deploying".
