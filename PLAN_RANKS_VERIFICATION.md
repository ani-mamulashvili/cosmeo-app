# Ranks & verification — owner's decisions (24 Nov 2026, updated)

Status: **decided, not built yet.** The site stays closed (waitlist on) until this and payments are done.
ID checks and payments are not part of this step.

## Ranks (earned automatically)

| Rank | How to earn it | Unlocks |
|---|---|---|
| 🌱 Newbie · ახალბედა | Verified email | 3 active listings (today's limit), buying, chat |
| 🦸 Hero · გმირი | 2 completed deals, rating ≥ 4.0, account 2+ weeks old | 10 active listings, **rentals** |
| 🏆 Champion · ჩემპიონი | 10 deals, rating ≥ 4.5, account 3+ months old, no warnings in the last 90 days | 30 listings, badge on listings, small search boost |
| 👑 Legend · ლეგენდა | 30 deals, rating ≥ 4.7, account 6+ months old, no warnings in the last 90 days | Unlimited listings, top badge, featured on Home |

- **A deal counts only when the buyer confirms** "I received it" (no fake sales between friends).
- **Deals between accounts used on the same device don't count** toward ranks (see sign-up protection).
- **Ranks can go down:** a warning or a falling rating can lower a rank; a ban removes it.
- The badge shows next to the name on profiles, listing cards, item pages and chat;
  the profile shows progress ("3 deals until Champion").
- Existing users start as Newbie (there is no record yet of who bought what).
- The admin "Verified creator" badge stays as it is (separate from ranks).

## Verification

| Step | Required for |
|---|---|
| ✉️ Email (exists) | Everything |
| 📱 Phone (SMS) | **Not now** (budget). Later: smsoffice.ge, ~3 tetri per code, 5,000 SMS for 150 ლ |
| 🪪 ID check | **Not now** — revisit together with payments |
| ✅ Verified creator (admin badge, exists) | Badge only |

## Sign-up protection (instead of phone checks) — built, branch `signup-protection`
Free, no phone needed. Selling still needs a confirmed email.
- One inbox = one account (Gmail dots and "+anything" count as the same email).
- Scrambled code of the device and internet connection at sign-up and login; the admin user list shows
  "⚠ same device" (strong) and "same internet" (weak) warnings. Nobody is blocked automatically.
  Codes are forgotten after 90 days or when the account is deleted; explained in the Terms (Privacy).
- Optional Cloudflare Turnstile "I'm human" check on sign-up (free).
- Owner to switch Turnstile on: Cloudflare dashboard → Turnstile → Add widget (domain www.cosmeo.shop,
  mode "Managed") → send the **site key** (public) to Claude to put in wrangler.jsonc → add the
  **secret key** yourself: `npx.cmd wrangler secret put TURNSTILE_SECRET_KEY`.
- Before deploying it: `npx.cmd wrangler d1 migrations apply cosmeo --remote` (new migration 0005).

## Build order

1. **Deals** (foundation): when the seller marks an item sold, they pick the buyer from people who
   messaged them; the buyer gets "Did you receive it?"; confirming completes the deal.
   Reviews then require a completed deal.
2. **Ranks**: rank stored on each user, recalculated after every deal, review or warning (plus the daily
   job as a safety net); listing limits and rentals follow the rank; badges and progress card;
   rank shown in the admin dashboard.
3. **Phone verification**: postponed (budget). When wanted: SMS provider smsoffice.ge, key added by the
   owner as a Worker secret (never in chat or files); codes rate-limited and stored scrambled.

Start step 1 only after the current bug review is merged (it changes the same "sold" buttons).

## Still to decide later
- Search boost size and how many listings are featured on Home.
