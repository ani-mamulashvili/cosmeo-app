# Worker tests (Cloudflare Workers + D1 + R2)

Local-only tests for the new backend in `worker/`. They run the real Worker
app against a real local D1 database (all `migrations/` applied by wrangler)
and a local R2 bucket, in a temporary folder outside the repository. Nothing
is sent to Cloudflare; Resend email calls are intercepted.

```powershell
npm.cmd run build
npm.cmd run test:worker
```

| Suite | What it covers |
|---|---|
| `migrations.test.mjs` | Migration safety: numbering, locked migrations never edited (`fixtures/migrations.lock.json`), data-changing statements only in reviewed files, upgrade from the production state (0012) with data in every table (no row lost, members still sign in), 0015 refusing case-duplicate usernames without changing anything |
| `authz.test.mjs` | Authorization matrix: every endpoint's access level (public / session / full / admin) checked against visitors, forged tokens, waitlisted, suspended and ordinary members; member A versus member B on every route with an id (data must be unchanged) |
| `frontend-lib.test.mjs` | Frontend logic in `src/lib` imported directly (line coverage measured): marketplace access rules, event and site dates in ka/en, server-message translation (every entry real Georgian), back navigation, device id, chat helpers |
| `frontend-app.test.mjs` | Frontend code that needs Vite, loaded through Vite's SSR loader with `vite.config.js`: API client (token header, translated errors with status/code, offline, query strings), the payment redirect guard (bug N12), photo type sniffing, `<Price>` rendered with `react-dom/server` |
| `leaks.test.mjs` | Response-field leak checks (Phase 2): every GET endpoint is called as a visitor, another member and the admin, plus the main write answers and sign-in / sign-up; no answer contains password or token hashes, session versions, canonical emails, IPs or user agents (K1), nobody sees another member's email, suspension reason, bank order or private account fields, link-preview HTML included (K2), self-check (K3), `shapeUser()` second safety net (K4). API response contract (`api-contract.mjs`): every answer the frontend reads has the fields it uses with the right types (C1), every read in `src/lib/api.js` has a contract or a recorded reason (C2), the contract answers leak nothing (C3), self-check (C4). Run with `--discover` (field names) or `--shapes` (field types) to list every field each caller sees |
| `protection.test.mjs` | The protection checker itself: links refused, self-reference refused in CI, CI step changes reported, added control flow reported, the weekly CI step on main |
| `regression-registry.test.mjs` | Every row of `docs/REGRESSION_CHECKLIST.md` names a guard test that still exists (down to the test ID); the change-impact map (`scripts/impact-map.mjs`) covers every tracked source file and names only existing tests |
| `d1-schema.test.mjs` | Migrations apply cleanly and idempotently; schema matches the old PostgreSQL schema plus the intentional D1 changes (0002–0004); constraints, cascades, timestamps |
| `auth.test.mjs` | Register/login, admin gate (`/api/auth/admin/login`), session versions and revocation, hashed one-time tokens, rate limits, API gate, profile, avatar, account deletion, email |
| `admin-routes.test.mjs` | Public `POST /api/waitlist`; all 17 `/api/admin` routes, the admin action log, and the moderation safety rules |
| `marketplace.test.mjs` | Uploads (header verification, limits, ownership metadata, rate limit), listings (create/validation/photo ownership/beta limit, browse, detail, seller actions) and favorites. Uses `sharp` (dev only) to generate test images |
| `bug-review.test.mjs` | Bug review (24 Nov): double-clicked Publish / Report / sold / favorite / password reset / account deletion sent at the same moment, the email-verification link opened twice, odd profile values, and an odd-input sweep over every write route (no server errors allowed) |
| `messages.test.mjs` | Chat (Phase 4): starting and reusing conversations, inbox (fields, unread counts, order, deleted users), reading and read-marking, replies, refusals (strangers, banned/deleted participants, own listing, empty/too long), chat photos (own chat upload only, derived thumbnail, one message per photo) and rate limits |
| `community.test.mjs` | Phase 4: reviews (only between people who both wrote in a conversation about the listing; averages; replacing a review; deleted accounts), member reports (targets must exist, own conversations only, duplicates), notifications (own only, read/dismiss), plus rate limits |
| `media-cleanup.test.mjs` | Phase 5 daily job: only upload keys older than 48 h and not used by a listing, chat message or profile picture are candidates; dry-run (default) deletes nothing; delete mode keeps everything in use, recent, avatars and other files; the Worker `scheduled()` entry |
| `translations.test.mjs` | Every translation key used in `src/` exists in English and Georgian, both files have the same keys, and every message the server can send has a Georgian version in `src/lib/serverMessages.js` |
| `site-sweep.test.mjs` | Site-wide bug sweep (1 Dec): the item page's quick chat continues an existing conversation, a chat never shows a message twice, deleted members get a translated label, the Georgian wording rules (რეპორტი, ფესტივალი, ქოსფლეი, no Matsuri), browser-tab titles for Messages and Wishlist |
| `audit-fixes.test.mjs` | Audit fixes (26 Nov): sign-up email/bio checks, resend-verification and invite-check limits, waitlisted accounts can't upload or search, waitlist email cap, sales counted from sold listings, 3 reports hide a listing, admin hide/delete with a reason told to the seller, admin reads a reported chat (logged), catalog city/price filters and paging on the server, chat unread count and "newer than", who may rate a seller, favourites keep sold items, picture check on full + small photos and chat photos, security headers (and that `public/_headers` matches) |
| `batch2.test.mjs` | Audit fixes batch 2 (26 Nov): heart counts + whether I hearted, seller views, change password and sign out everywhere, 8-character passwords, reserved usernames, invite codes with limits and end dates (admin Invites, personal waitlist invites), suspensions with a reason and an end (lifted at sign-in or by the daily tidy-up), give a waitlisted account access, mark all notifications read, old notifications forgotten, deletion log without readable emails, a payment that could not be applied, Georgian-first emails |
| `bootstrap-admin.test.mjs` | `scripts/bootstrap-admin.mjs` (first admin only, never promotes, refuses squatted emails) |
| `runtime-smoke.test.mjs` | `wrangler dev` on the real Workers runtime: static assets, SPA fallback, register → login → `/me`, D1/R2 behaviour |

`run-all.mjs` refuses to run when a `*.test.mjs` file is not in its list, and after a full run applies the coverage gate (`coverage/report.mjs`: every endpoint called with a successful answer, line coverage of `worker/` + `shared/` not below `coverage/thresholds.json`). See `docs/ENGINEERING.md`.

Run some suites with `node tests/worker/run-all.mjs auth authz` (no coverage gate), a single suite with `node tests/worker/<suite>`. Test passwords and
secrets in these files are fixed test values, never real credentials.
`d1-schema.test.mjs` compares the D1 schema with the old PostgreSQL schema, kept
as `tests/worker/fixtures/postgres-schema.sql` (the old Express `server/` was removed in Phase 5).
