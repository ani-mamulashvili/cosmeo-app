# Ranks & verification — owner's decisions (24 Nov 2026)

Status: **decided, not built yet.** The site stays closed (waitlist on) until this and payments are done.
ID checks and payments are not part of this step.

## Ranks (earned automatically)

| Rank | How to earn it | Unlocks |
|---|---|---|
| 🌱 Newbie · ახალბედა | Verified email | 3 active listings (today's limit), buying, chat |
| 🦸 Hero · გმირი | 2 completed deals, rating ≥ 4.0, **phone verified** | 10 active listings, **rentals** |
| 🏆 Champion · ჩემპიონი | 10 deals, rating ≥ 4.5, account 3+ months old, no warnings in the last 90 days | 30 listings, badge on listings, small search boost |
| 👑 Legend · ლეგენდა | 30 deals, rating ≥ 4.7, account 6+ months old, no warnings in the last 90 days | Unlimited listings, top badge, featured on Home |

- **A deal counts only when the buyer confirms** "I received it" (no fake sales between friends).
- **Ranks can go down:** a warning or a falling rating can lower a rank; a ban removes it.
- The badge shows next to the name on profiles, listing cards, item pages and chat;
  the profile shows progress ("3 deals until Champion").
- Existing users start as Newbie (there is no record yet of who bought what).
- The admin "Verified creator" badge stays as it is (separate from ranks).

## Verification

| Step | Required for |
|---|---|
| ✉️ Email (exists) | Everything |
| 📱 Phone — SMS code to a +995 number | **Selling and renting out** (buying and chat need only email) |
| 🪪 ID check | **Not now** — revisit together with payments |
| ✅ Verified creator (admin badge, exists) | Badge only |

## Build order

1. **Deals** (foundation): when the seller marks an item sold, they pick the buyer from people who
   messaged them; the buyer gets "Did you receive it?"; confirming completes the deal.
   Reviews then require a completed deal.
2. **Ranks**: rank stored on each user, recalculated after every deal, review or warning (plus the daily
   job as a safety net); listing limits and rentals follow the rank; badges and progress card;
   rank shown in the admin dashboard.
3. **Phone verification**: needs an SMS provider first (owner picks one and adds its key as a Worker
   secret — never in chat or files). Codes are rate-limited and stored scrambled, like reset links.

Start step 1 only after the current bug review is merged (it changes the same "sold" buttons).

## Still to decide later
- SMS provider (compare Georgian gateways vs. Twilio on price for +995 numbers).
- Search boost size and how many listings are featured on Home.
