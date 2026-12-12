# Cosmeo — running the live site (what to do when something goes wrong)

No secrets in this file. Commands are for Windows PowerShell in
`C:\Users\Ani\Documents\GitHub\cosmeo-private` (use `npx` instead of `npx.cmd` on Mac/Linux).
Production = Worker `cosmeo`, D1 database `cosmeo`, R2 bucket `cosmeo-media-prod`, site https://www.cosmeo.shop.

## Is the site up?
- Open https://www.cosmeo.shop/api/health → should show `{"ok":true,...}`.
- Recommended: a free uptime monitor (e.g. UptimeRobot) that checks that address every 5 minutes and emails you if it fails.

## Where to see errors
- **Logs** (after the first deploy with `observability` in `wrangler.jsonc`):
  Cloudflare → Workers & Pages → cosmeo → **Observability**. Kept 7 days. Never contain passwords, tokens, email bodies or recipients.
- **Speed and failures:** same page → **Metrics** (requests, errors, CPU time).
- **Alerts:** turn on **Workers Issues** notifications in the dashboard so Cloudflare emails you on new errors.

## Error 1102 ("Worker exceeded resource limits")
The free plan allows 10 ms of CPU per request; a sign-in (password check) can take longer.
Measured on 23 Nov 2026: 99% of requests under 11.4 ms, slowest 0.1% around 41 ms, no 1102 errors yet.
Fix: upgrade to **Workers Paid** (Cloudflare → Workers & Pages → Plans; from $5/month). Do not weaken password hashing.

## A deploy broke something → roll back
- Dashboard: Workers & Pages → cosmeo → **Deployments** → pick the last good version → **Rollback**.
- Or: `npx.cmd wrangler rollback` (asks which version).
A rollback changes the code only — not the database, R2 photos or secrets.

## Database damaged or wrong data deleted → restore (Time Travel)
D1 keeps a restore point for every minute: last **7 days** (Free) or **30 days** (Paid). Always on.
1. Find the restore point just *before* the problem (time in UTC):
   `npx.cmd wrangler d1 time-travel info cosmeo --timestamp="2026-11-23T18:30:00+00:00"`
2. Restore (this **replaces the current database** with that moment — everything after it is lost; the command prints a bookmark you can use to undo the restore):
   `npx.cmd wrangler d1 time-travel restore cosmeo --timestamp="2026-11-23T18:30:00+00:00"`
Ask first if unsure — this is the one command here that cannot be taken back casually.

## Photos (R2)
- Photos have **no automatic backup** — a deleted photo is gone.
- The daily clean-up job only **counts** unused photos (see Observability logs, `[media-cleanup]`).
  It deletes only if the Worker setting `MEDIA_CLEANUP` is `delete`. Leave it unset until you have checked a few daily reports.

## Fake or duplicate accounts
- Admin dashboard → Users: "⚠ იგივე მოწყობილობა" = the account was used on the same phone/computer as another
  account (strong sign). "იგივე ინტერნეტი" = same Wi-Fi or mobile connection around the same time (weak sign, can be a coincidence).
- Nobody is blocked automatically; decide yourself (warn or ban). Device/network codes are scrambled, never raw IPs,
  and are forgotten after 90 days without use or when the account is deleted.

## Secrets (names only — values live in Cloudflare and Bitwarden)
- `JWT_SECRET` — set. Changing it signs everyone out.
- `RESEND_API_KEY` — **not set yet**: verification and password-reset emails are not sent until it is.
- `TURNSTILE_SECRET_KEY` — optional, for the "I'm human" check on sign-up. It only switches on when the
  public site key is also in `wrangler.jsonc` (`TURNSTILE_SITE_KEY`); with only one of the two, sign-up works without the check.
Set or change with `npx.cmd wrangler secret put NAME` (hidden prompt) — never in a file or chat.

## Deploying
`git pull` → `npm.cmd ci` → `npm.cmd run lint` → `npm.cmd run build` → `npm.cmd run test:worker` → `npx.cmd wrangler deploy`
If a new file appears in `migrations/`, apply it **before** deploying: `npx.cmd wrangler d1 migrations apply cosmeo --remote`.
