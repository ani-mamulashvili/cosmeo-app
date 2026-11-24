> **Private repository only.** This file describes accounts and next steps (no passwords or keys). Remove it before ever making this repository public.

# Cosmeo — homework & handover (updated 24 Nov 2026, after the bug-review deploy)


## Where things are
- **Code:** private GitHub repo `hopeworld777/cosmeo-app`, branch `main` (latest commit).
  Everything below is merged into `main`; the other branches are older copies of the same work. Do NOT use or push to the old public repo `hopeworld777/cosmeo`.
- **Home PC folder:** `C:\Users\Ani\Documents\GitHub\cosmeo-private` (connected to `cosmeo-app`).
  Always run `git pull` before starting work there. The old folder `...\GitHub\cosmeo` (branch `cf/workers`) is a backup only.
- **Website:** https://www.cosmeo.shop (cosmeo.shop redirects to www with a 301 rule).
  Admin sign-in: https://www.cosmeo.shop/secret-admin-gate
- **Cloudflare:** Worker `cosmeo`, D1 `cosmeo`, R2 `cosmeo-media-prod`. Version URLs (preview URLs) are OFF.
- **Live version right now:** `491efb5b` (deployed 24 Nov ~02:12 UTC from `main` @ `b407323`, from the home PC).
  Everything under "Done" below is live, including the bug review (item 12). Checked after deploy: JWT_SECRET present,
  preview URLs off, custom domains + daily clean-up schedule (03:17 UTC, log-only) in place, live API/pages respond correctly.
  Previous version for rollback: `1bd80339` (before that: `741a2a66`).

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
11. Tests: `npm run build` then `npm run test:worker` → 11 of 11 suites pass (local only).
12. Technical bug review (24 Nov, live in `491efb5b`): double-clicked Publish could make two listings sharing photos;
    double-clicked Report filed two reports; "Mark as sold" double click put a listing back on sale; profile "Sold"
    double click showed an error; heart could show the wrong state; a verification link opened twice said "invalid"
    (now "already verified"); a reset link used twice at the same instant could let the refused request set the
    password; a non-text profile location crashed the server; a seller's flagged listing said "not found" (now says
    moderators are checking it). Missing Georgian messages added. New suite `tests/worker/bug-review.test.mjs`.
    Note: there is no "edit listing" feature in the site (only sold / available / delete).

## Homework (owner, on the PC / in browsers)
1. ~~Deploy~~ — **done 24 Nov** (latest: version `491efb5b`). For future deploys (PowerShell, one command at a time):
   `cd C:\Users\Ani\Documents\GitHub\cosmeo-private` → `git pull` → `npm.cmd ci` → `npm.cmd run build` → `npm.cmd run test:worker` → `npx.cmd wrangler deploy`
   Roll back if needed: Cloudflare → Workers & Pages → cosmeo → Deployments → pick the previous version (now `1bd80339`) → Rollback.
   (Deploying from the cloud workspace is not possible: its proxy breaks Cloudflare's asset upload.)
2. **RESEND_API_KEY** as a Worker secret — without it, verification/reset emails are not sent, so new members can't verify or sell.
3. **Old public repo** `hopeworld777/cosmeo` → Settings → Change visibility → Private (it exposes old Replit secrets).
4. **Delete old services:** Railway (`striking-blessing-production-178d.up.railway.app`), Vercel project, Neon database.
5. **Cloudflare token `claude-cosmeo`:** set D1 back to Read, or delete it (expires 30 Nov anyway).
6. **Workers Paid ($5/month)** recommended before inviting users (free plan: 10 ms CPU per request; a password check takes ~18 ms).
7. **After deploying, try on your phone:** Sell → add one real iPhone photo and one Android photo; Settings → change the profile picture.
   (A real iPhone HEIC photo could not be made in the cloud workspace, so this is the one thing still to confirm.)

## Running the site (added 23 Nov, evening)
- Emergency guide: **OPERATIONS.md** (logs, rollback, database restore, secrets).
- After the next deploy: turn on **Workers Issues** notifications (Workers & Pages → cosmeo → Observability) so Cloudflare emails you on errors.
- Add a free uptime monitor (e.g. UptimeRobot) for https://www.cosmeo.shop/api/health.
- Workers Paid: real data shows ~1% of requests above the free plan's 10 ms CPU limit (slowest ~41 ms) — no failures yet, upgrade before inviting users.

## Next coding tasks (can be done in the cloud workspace)
- ~~Technical bug review~~ — done 24 Nov (see Done, item 12). Admin listing feature/delete and account deletion
  were checked by automated tests only (not clicked through in a browser) — worth a quick manual try.
- **Ranks, verification, payments:** plan written, waiting for the owner's decisions. The site stays CLOSED
  (waitlist on) until these are done.
- **Invite codes in the admin dashboard:** parked by the owner for now.
- Switch off `cosmeo.kosmeo.workers.dev` (`workers_dev: false` in wrangler.jsonc + deploy).
- ~~Wallet "Withdrawals coming soon"; replace `replit.md`~~ — done 24 Nov on branch `homework-small-fixes`
  (there was no withdrawal form any more: the earnings card on Profile now says "Withdrawals coming soon";
  `replit.md` replaced by an accurate **README.md**). Not live until the next deploy.

## Rules (from the owner)
Ask first before: deploying, production database writes, creating/promoting admins, secrets, Cloudflare settings,
billing, pushing to GitHub, deleting anything. Never show or store secret values. Explain in plain language.
