> **Private repository only.** This file describes accounts and next steps (no passwords or keys). Remove it before ever making this repository public.

# Cosmeo — homework & handover (updated 26 Nov 2026, deployed as `ada2abac`: step 1, cleanup, reorganization, blocking, list batches 1–3, payments (off), cover photos and picture check, follow, events + sorting, new look, site colours choice, header photo, Terms layout, ქოსფლეი spelling)


## Where things are
- **Code:** private GitHub repo `hopeworld777/cosmeo-app`, branch `main` (latest commit).
  Everything below is merged into `main`; the other branches are older copies of the same work. Do NOT use or push to the old public repo `hopeworld777/cosmeo`.
- **Home PC folder:** `C:\Users\Ani\Documents\GitHub\cosmeo-private` (connected to `cosmeo-app`).
  Always run `git pull` before starting work there. The old folder `...\GitHub\cosmeo` (branch `cf/workers`) is a backup only.
- **Website:** https://www.cosmeo.shop (cosmeo.shop redirects to www with a 301 rule).
  Admin sign-in: https://www.cosmeo.shop/secret-admin-gate
- **Cloudflare:** Worker `cosmeo`, D1 `cosmeo`, R2 `cosmeo-media-prod`. Version URLs (preview URLs) are OFF.
- **Live version right now:** `ada2abac` (deployed 26 Nov ~02:20 UTC from `main` @ `478f019`, from the home PC).
  Everything under "Done" below is live, items 1–29 (payments stay switched off, waitlist still on). No database
  update in this deploy. Lint 0 problems, 13 of 13 test suites passed. Checked after deploy: `/api/health` ok, home
  page loads with the new tab title "ქოსფლეის მარკეტფლეისი", classic-colours styles present, cosmeo.shop → www 301,
  member link previews work, `cosmeo.kosmeo.workers.dev` 404, custom domains + daily schedule (03:17 UTC) in place.
  Not yet checked (needs sign-in): the list in homework 1, Settings → "საიტის ფერები", the photo in the top bar on a
  computer, the Safety & Terms page on a computer.
  Previous version for rollback: `c1f4f76e` (before that: `e26922ed`). Database updates `0006`–`0012` went live
  with `c1f4f76e` (restore point before them: 26 Nov 01:21:53 UTC, bookmark
  `0000001e-00000000-0000512f-2d58b7ef2265a98b146d2593da5431cf`); a code rollback keeps them, which is fine.

## Done today
1. www.cosmeo.shop and cosmeo.shop connected to the Worker; old Vercel DNS records removed; redirect rule created.
2. First admin created: `agustifled@gmail.com` (username `cosmeo_admin`); password set by the owner via a one-time link. Admin sign-in works.
3. Phase 4 ported to the Worker (chat, reviews, reports, notifications, wallet) with safety improvements.
   Wallet withdrawals are deliberately OFF (the old one deducted money without recording anything).
4. Phase 5: old Express server + 171 unused packages removed; daily photo clean-up job added (log-only unless `MEDIA_CLEANUP=delete`).
5. Local end-to-end test drive (all main flows) — fixed: guest redirect on deep links, missing translations.
6. Language switch: ქარ | EN everywhere, labels centred; page headers now fit on all phone sizes.
7. Design pass (approved), cute prices "45 ლ" / "45 GEL", everything translated into Georgian (ქარ is the default).
8. Faster loading: pages load in pieces, the iPhone photo converter only downloads when needed.
9. Production readiness: error logging, source maps, emergency guide (OPERATIONS.md).
10. Photo uploads fixed: Android photos without a type work, fake files are refused, Sell keeps the good photos
    and names the bad ones, profile pictures shrunk to 512 px, old profile-picture files deleted, all messages in Georgian.
11. Tests: `npm run build` then `npm run test:worker` → 13 of 13 suites pass (162 tests, local only).
12. Technical bug review (24 Nov, live in `491efb5b`): double-clicked Publish could make two listings sharing photos;
    double-clicked Report filed two reports; "Mark as sold" double click put a listing back on sale; profile "Sold"
    double click showed an error; heart could show the wrong state; a verification link opened twice said "invalid"
    (now "already verified"); a reset link used twice at the same instant could let the refused request set the
    password; a non-text profile location crashed the server; a seller's flagged listing said "not found" (now says
    moderators are checking it). Missing Georgian messages added. New suite `tests/worker/bug-review.test.mjs`.
    (Since then: "Edit a listing" was added in item 18.)
13. Sign-up protection (24 Nov, live in `e26922ed`, free, no phone checks): one inbox = one account (dots and
    "+extra" in an email no longer make a new account); the admin sees "maybe the same person as @x" when two accounts
    used the same browser or connection (stored only as scrambled codes, deleted after 90 days unused); optional
    Cloudflare Turnstile human check on sign-up (off until the owner adds the keys, see homework 8); Terms updated.
    Also live: "Withdrawals coming soon" on Profile and the new README.md.
14. Business model decided (24 Nov): mymarket / Facebook Marketplace style — buyers and sellers pay each other
    directly; Cosmeo earns only from its own services later (3 free listings; extra listing 2 ლ / 30 days, boost
    2 ლ / 3 days, spotlight 5 ლ / 3 days, shop plan for makers ~15 ლ / month — all hidden until card payments
    exist). Ranks give free boosts. Full analysis: the "Cosmeo — Full Analysis & Roadmap" doc on claude.ai.
    Step 1 of the rebuild (live in `c1f4f76e`): every listing says pickup / shipping / both (+ "Shipping" filter),
    shipping tips and updated Terms, the old "Earnings" card removed from Profile, "costume maker / studio" badge,
    chat scam warnings (links; warnings also for the person receiving a risky message).
15. Cleanup (live in `c1f4f76e`): Neon leftovers, 54 unused packages, the wallet, unused routes, helpers, texts
    and icons removed; the "Hidden defect" guide now shows in the safety page; AGENTS.md without Neon wording.
16. Reorganization (live in `c1f4f76e`): code checker (`npm run lint`, 0 problems; it caught a "Mark as sold" bug
    before release); pages grouped into folders; admin dashboard, item page, profile and Sell form split into
    small files (see the folder map in README.md). No visible change. Tests: 11 of 11 suites pass.
17. Blocking (live in `c1f4f76e`): block button in the chat (with confirmation); blocked members can't message
    each other either way and the blocker no longer sees their listings; the blocked person is not told;
    Settings → "Blocked members" with Unblock. Database update `0007`.
18. List batch 1 (live in `c1f4f76e`; no database update needed): "Member since" + number of sales next to sellers
    (item page, chat header; accounts younger than 30 days show "New member · joined N days ago"); choose the cover
    photo and the photo order in Sell; **Edit a listing** (Edit button on the item page and in My listings; owner
    only; removed photos are deleted from storage); the old address `cosmeo.kosmeo.workers.dev` switched off
    (done). Also translated: "Rate this seller", the My listings "Active / Sold" tabs.
19. List batch 2 (live in `c1f4f76e`; database update `0008`):
    - **Seller page** `/u/name`: photo, badge, "member since", rating, sales, live listings, reviews; Report / Block in a ⋯ menu.
    - **Link previews:** item and seller links show photo, title and price in Messenger, Instagram, WhatsApp…
      (anyone with the link sees the preview, even while the site is closed; the page itself still needs a login).
    - **Message emails:** one email per chat until it's read, at most one per chat every 3 hours, never the message
      text, at most 60 a day (Resend free plan: 100/day); switch in Settings. Needs RESEND_API_KEY (homework 2).
    - **Simpler screens:** item page (one Details card), Settings, Profile, Sell form (photos first, rental extras
      under "More details"), chat header; "New member" instead of "joined N days ago"; everything in Georgian.
    - **Badges** "კრაფტერი" (crafter) and "მაღაზია" (shop). **Usernames:** 2–15 English letters, numbers, _ and .;
      "Ani" = "ani" (older longer names stay until changed).
20. List batch 3 (live in `c1f4f76e`; no database update needed): each page has its own browser-tab title; the
    Sell form remembers an unfinished new listing on that device for 24 hours ("Start over" to clear it); Home
    header without the tagline; the "Commission" tab hidden (`SHOW_COMMISSION` in Home.jsx); **size (XS–2XL or
    other) on every listing** and **catalog filters by size and brand**. Drafts were tried and dropped (owner).
21. Payments (live in `c1f4f76e` but **switched off**; database update `0009`): Bank of Georgia online payments for
    **boost** (2 ლ / 3 days, listing first in the catalog with a "ტოპ" label) and **extra listing** (2 ლ / 30 days
    over the free 3; hidden until paid; expires and can be renewed). Members pay on the bank's page; only the
    bank's signed "completed" message switches an extra on. Turned on by homework 9.
22. Cover photos + picture check (live in `c1f4f76e`; database update `0010`): members upload their own cover
    photo (Settings → "ფონის ფოტო"), shown on Profile and their public page, fading into the card. Profile
    pictures, covers and listing photos are checked by Cloudflare Workers AI (free up to 10,000 units/day, ~30 per
    check); clearly explicit or violent pictures are refused, costumes/props/fake blood are fine; if the AI is down
    uploads still go through. Meta's Llama licence is accepted automatically on first use (owner agreed). Also:
    Terms section 11 "Paid services & refunds", contact hello@cosmeo.shop, cleaner catalog filter pills.

23. Follow a member (live in `c1f4f76e`; database update `0011`): Follow button + follower count on member pages;
    followers get a notification (tap opens the listing) when a new listing goes live.
24. Events + sorting (live in `c1f4f76e`; database update `0012`): admin dashboard → Events tab (name, dates, place,
    short description, cover photo); members see `/events` and an "upcoming events" strip on Home, can tag a listing
    "for event X" in the Sell form; each event page lists the tagged rentals ("available for {date}") and items.
    Catalog: sort by newest / cheapest first / most expensive first.
25. New look (live in `c1f4f76e`; no database update): lavender (main) + light blue (rentals, links, info) + light pink
    (likes, badges), gold only for "top"/boosts; warm logo gradient (mostly lavender, a touch of periwinkle, pink);
    bold moon + star for small sizes (new favicon, app icons, share picture); lowercase "cosmeo" wordmark everywhere,
    tapping the logo goes home; full three-colour gradient only on Sell / Publish / event / waitlist / sign-in
    buttons and the desktop hero, other buttons plain lavender; "night at a convention" dark mode; all screens pass
    contrast in light and dark; 5 text sizes + headline font (Fredoka + Noto Sans Georgian); Georgian texts use "შენ".
26. Site colours choice (26 Nov, live in `ada2abac`): Settings → "საიტის ფერები" lets each member pick the new
    look or **Classic** (the original violet → pink, white button text, old day/night colours, violet → pink logo,
    Nunito headlines). Same layout and features; saved on that device only, like light/dark. Waitlist / sign-in
    pages and app icons stay in the new look.
27. Fix (26 Nov, live in `ada2abac`): on computer screens the round button at the top right always showed the first
    letter; it now shows the profile photo and changes right after Settings → Save (phones already did).
28. Safety & Terms page on computer screens (26 Nov, live in `ada2abac`): no longer stretched edge to edge —
    centred column; Safety tab in two columns (guides + meetup places left, quick tips + trust box right); Terms
    tab one readable column. Phones unchanged. Note: the "Trust Tiers" box still describes Bronze / Silver / Gold
    medals that the site doesn't have yet (planned ranks: Newbie, Hero, Champion, Legend) — reword or hide.
29. Georgian terminology (26 Nov, live in `ada2abac`): **ქოსფლეი / ქოსფლეიერი** everywhere (old კოსპლეი /
    კოსპლეერი forms gone) and **მარკეტფლეისი** for "marketplace" everywhere (owner's choice) — site texts,
    browser tab title, link previews, message emails.

## Homework (owner, on the PC / in browsers)
1. ~~Deploy the new `main`~~ — **done 26 Nov** (version `c1f4f76e`, database updates 0006–0012 applied).
   **Still to check on your phone (signed in):** Sell asks
   "how does the buyer get it?", catalog has a "Shipping" filter, Settings has "I am a…", your own listing has an
   "Edit" button, tapping a seller opens their page, Settings has "Email me about new messages" and a cover photo,
   uploading a normal cosplay photo works (Cloudflare → AI → Workers AI shows a little usage). Also: the new
   colours and moon logo show, the admin dashboard has an "Events" tab, and the catalog has a sort button.
   (Already checked: https://cosmeo.kosmeo.workers.dev no longer opens the site.)
   For future deploys (PowerShell, one command at a time):
   `cd C:\Users\Ani\Documents\GitHub\cosmeo-private` → `git pull` → `npm.cmd ci` → `npm.cmd run lint` → `npm.cmd run build` → `npm.cmd run test:worker` → `npx.cmd wrangler deploy`
   Roll back if needed: Cloudflare → Workers & Pages → cosmeo → Deployments → pick the previous version (now `c1f4f76e`) → Rollback.
   If a new file appears in `migrations/`, FIRST take a restore point (`npx.cmd wrangler d1 time-travel info cosmeo`,
   note the bookmark), then run `npx.cmd wrangler d1 migrations apply cosmeo --remote` (live database — ask first).
   (Deploying from the cloud workspace is not possible: its proxy breaks Cloudflare's asset upload.)
2. **RESEND_API_KEY** as a Worker secret — without it, verification/reset emails are not sent, so new members can't verify or sell.
3. **Old public repo** `hopeworld777/cosmeo` → Settings → Change visibility → Private (it exposes old Replit secrets).
4. **Delete old services:** Railway (`striking-blessing-production-178d.up.railway.app`), Vercel project, Neon database.
5. **Cloudflare token `claude-cosmeo`:** set D1 back to Read, or delete it (expires 30 Nov anyway).
6. **Workers Paid ($5/month)** recommended before inviting users (free plan: 10 ms CPU per request; a password check takes ~18 ms).
7. **After deploying, try on your phone:** Sell → add one real iPhone photo and one Android photo; Settings → change the profile picture.
   (A real iPhone HEIC photo could not be made in the cloud workspace, so this is the one thing still to confirm.)
8. **Optional — turn on the human check (Cloudflare Turnstile, free):** Cloudflare → Turnstile → Add widget for
   `cosmeo.shop` → put the *site key* in `wrangler.jsonc` as `TURNSTILE_SITE_KEY` (a coding session can do this) and
   set the *secret key* yourself with `npx.cmd wrangler secret put TURNSTILE_SECRET_KEY` → deploy. Both are needed; until then it stays off.
9. **Payments (after the business account):** register as individual entrepreneur → Bank of Georgia business
   account → apply for Online Payments (ask: fee per payment, deposit, monthly fee, foreign cards, a test mode).
   Give the bank the callback address `https://www.cosmeo.shop/api/payments/callback`. When the bank sends the
   keys, add them yourself (never in chat or GitHub): `npx.cmd wrangler secret put BOG_CLIENT_ID` and
   `npx.cmd wrangler secret put BOG_CLIENT_SECRET`; then a coding session sets `PAYMENTS_ENABLED` to `"true"`
   in `wrangler.jsonc`, you deploy, and we try one small real payment.

10. **Make hello@cosmeo.shop receive mail** (the Terms tell members to write there): Cloudflare → cosmeo.shop →
   Email → Email Routing → forward hello@cosmeo.shop to your own inbox (free). Then send it a test email.
11. **Child-abuse image scanning (free, 5 minutes):** Cloudflare → cosmeo.shop → Caching → Configuration →
   CSAM Scanning Tool → Configure → enter your email.
## Running the site (added 23 Nov, evening)
- Emergency guide: **OPERATIONS.md** (logs, rollback, database restore, secrets).
- Now that the logging is live: turn on **Workers Issues** notifications (Workers & Pages → cosmeo → Observability) so Cloudflare emails you on errors.
- Add a free uptime monitor (e.g. UptimeRobot) for https://www.cosmeo.shop/api/health.
- Workers Paid: real data shows ~1% of requests above the free plan's 10 ms CPU limit (slowest ~41 ms) — no failures yet, upgrade before inviting users.

## Next coding tasks (can be done in the cloud workspace)
- Done in batch 3: tab titles, Sell form memory, lighter Home, size + brand filters. Possible next: sorting
  (newest / price), fandom and condition filters.
- **Later (owner):** waitlist page changes; deals (below).
- **Step 2 — Deals:** "we have a deal" from the chat, the seller marks it sold to that buyer, the buyer confirms;
  reviews only after a confirmed deal. Then **step 3 — ranks and boosts** (Newbie, Hero, Champion, Legend;
  free monthly boosts; plan in branch `plan-ranks-verification`).
- Anti-scam extras: "member since" + sales shown — done (item 18). "Check your bank app, not a screenshot" tip —
  owner said Later. No links in chat for accounts younger than 7 days — not decided yet.
- Done in batch 2: share previews, public seller page, message emails (full list: "Change list" tab in the roadmap doc).
- Terms now have section 11 "Paid services & refunds"; contact email is hello@cosmeo.shop (src/lib/contact.js).
- **Invite codes in the admin dashboard:** parked by the owner (the waitlist tab can already email VIP invites).
- ~~Switch off `cosmeo.kosmeo.workers.dev`~~ — done (`workers_dev: false`), live since `c1f4f76e`.
- Later, when it's quiet: split Home.jsx (667 lines) and Chat.jsx (647 lines) like the other big pages.

## Rules (from the owner)
Ask first before: deploying, production database writes, creating/promoting admins, secrets, Cloudflare settings,
billing, pushing to GitHub, deleting anything. Never show or store secret values. Explain in plain language.
