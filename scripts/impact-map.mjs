// Change-impact map: which features and tests a change to a file can affect
// (CLAUDE.md §3 and §6). Used by `npm run impact` (scripts/impact.mjs) and
// checked by tests/worker/regression-registry.test.mjs: every source file
// must match a rule, and every test named here must exist.
//
// Rules are checked in order; a file gets EVERY rule it matches, except that
// "fallback" rules apply only when no other rule matched. Patterns are
// path prefixes (ending in "/") or exact paths, relative to the repository.
// worker: Worker suite names (tests/worker/<name>.test.mjs)
// e2e:    browser spec names (tests/e2e/<name>.spec.mjs)
// check:  what to look at by hand (pages, languages, sizes, themes)
const ALL_E2E = ["public", "auth", "register", "marketplace", "journeys", "chat", "chat-long-text", "profile-admin", "titles", "labels", "tap-targets", "browse-errors", "item-buttons", "journeys-more", "notifications-blocks", "item-layout", "consistency"];
const ALL_WORKER = ["migrations", "d1-schema", "auth", "authz", "admin-routes", "marketplace", "messages", "payments", "events", "community", "media-cleanup", "translations", "site-sweep", "bug-review", "audit-fixes", "batch2", "bootstrap-admin", "regression-registry", "frontend-lib", "frontend-app", "leaks", "protection", "seal", "seal-history", "enforcement-audit", "runtime-smoke"];
const LOOK = "ka + en, phone (360 px) + desktop, light + dark";

export const IMPACT_RULES = [
  // ── shared foundations: everything ──
  { area: "Dependencies / build setup", paths: ["package.json", "package-lock.json", "vite.config.js", "tailwind.config.js", "postcss.config.js", "wrangler.jsonc", "index.html", ".gitignore", ".npmrc"], worker: ALL_WORKER, e2e: ALL_E2E, check: [`whole site, ${LOOK}`, "npm run audit"] },
  { area: "Database schema", paths: ["migrations/"], worker: ALL_WORKER, e2e: ALL_E2E, check: ["npm run test:migrations; never edit a locked migration; plan the production apply (docs/OPERATIONS.md)"] },
  { area: "Worker core (app, sessions, access gate, tokens, db helpers)", paths: ["worker/app.js", "worker/index.js", "worker/middleware/", "worker/lib/tokens.js", "worker/lib/adminAuth.js", "worker/lib/db.js", "worker/lib/env.js", "worker/lib/passwords.js", "worker/lib/rateLimit.js"], worker: ALL_WORKER, e2e: ALL_E2E, check: ["sign-in, sign-out, admin gate, waitlisted and suspended accounts"] },
  { area: "Security headers / pages for search engines / link previews", paths: ["worker/lib/securityHeaders.js", "worker/lib/seo.js", "worker/lib/sharePreview.js", "public/"], worker: ["audit-fixes", "runtime-smoke", "site-sweep", "authz", "leaks"], e2e: ["public", "titles", "marketplace"], check: ["view-source of /, /item/1, /u/alice; public/_headers matches"] },

  // ── backend features ──
  { area: "Accounts: register, login, password, email, profile, deletion", paths: ["worker/routes/auth.js", "worker/lib/email.js", "worker/lib/accountSignals.js", "worker/lib/disposableEmail.js", "worker/config/", "shared/usernameRules.js", "scripts/bootstrap-admin.mjs"], worker: ["auth", "authz", "leaks", "batch2", "audit-fixes", "bug-review", "bootstrap-admin", "runtime-smoke"], e2e: ["auth", "register", "profile-admin", "public", "tap-targets", "journeys-more"], check: ["registration, login, logout, password reset, email verification, session expiry, admin access, account deletion"] },
  { area: "Listings and catalog", paths: ["worker/routes/listings.js", "worker/lib/listings.js", "worker/routes/favorites.js", "shared/titleValidation.js", "shared/price.js"], worker: ["marketplace", "authz", "leaks", "audit-fixes", "bug-review", "events", "payments", "batch2", "frontend-lib"], e2e: ["marketplace", "journeys", "browse-errors", "item-buttons", "item-layout", "titles", "journeys-more"], check: ["home, catalog, search, member page, wishlist, event listings, loading placeholders"] },
  { area: "Photos and uploads", paths: ["worker/routes/upload.js", "worker/routes/media.js", "worker/lib/media.js", "worker/lib/imageCheck.js", "worker/lib/imageInfo.js", "worker/jobs/cleanupMedia.js"], worker: ["marketplace", "media-cleanup", "messages", "auth", "authz"], e2e: ["journeys", "marketplace"], check: ["sell form photos, chat photos, avatar and cover"] },
  { area: "Chat and message emails", paths: ["worker/routes/messages.js", "worker/lib/messageEmail.js"], worker: ["messages", "leaks", "site-sweep", "community", "authz", "bug-review"], e2e: ["chat", "chat-long-text"], check: ["inbox, chat page, quick chat on the item page, unread badge"] },
  { area: "Reviews, reports, notifications, blocks, follows, members", paths: ["worker/routes/reviews.js", "worker/routes/reports.js", "worker/routes/notifications.js", "worker/routes/blocks.js", "worker/lib/blocks.js", "worker/routes/follows.js", "worker/lib/follows.js", "worker/routes/users.js"], worker: ["community", "authz", "leaks", "admin-routes", "audit-fixes", "batch2"], e2e: ["journeys", "profile-admin", "journeys-more", "notifications-blocks"], check: ["member page, report sheet, notification bell, blocked member"] },
  { area: "Events", paths: ["worker/routes/events.js", "worker/routes/adminEvents.js", "worker/lib/events.js"], worker: ["events", "authz", "admin-routes", "leaks"], e2e: ["titles", "marketplace", "journeys-more"], check: ["events page, event detail, listings for an event, admin Events tab"] },
  { area: "Payments", paths: ["worker/routes/payments.js", "src/lib/payNow.js", "worker/lib/bog.js", "worker/jobs/expirePaidListings.js"], worker: ["payments", "authz", "marketplace", "frontend-app", "leaks"], e2e: ["journeys-more"], check: ["payments are off in production; PaymentResult page"] },
  { area: "Admin and moderation", paths: ["worker/routes/admin.js", "worker/routes/waitlist.js"], worker: ["admin-routes", "authz", "leaks", "audit-fixes", "batch2"], e2e: ["profile-admin", "journeys", "journeys-more"], check: ["admin dashboard tabs, admin action log"] },
  { area: "Daily jobs", paths: ["worker/jobs/"], worker: ["media-cleanup", "batch2", "payments"], e2e: [], check: ["scheduled() entry in worker/index.js"] },

  // ── frontend ──
  { area: "Frontend core (routing, API client, sign-in state, theme, layout)", paths: ["src/App.jsx", "src/main.jsx", "src/index.css", "src/styles/", "src/lib/api.js", "src/lib/access.js", "src/context/", "src/hooks/", "src/components/ui/", "src/components/ErrorBoundary.jsx", "src/i18n.js"], worker: ["translations", "site-sweep", "frontend-lib", "frontend-app", "leaks"], e2e: ALL_E2E, check: [`every page, ${LOOK}`] },
  { area: "Texts and translations", paths: ["src/locales/", "src/lib/serverMessages.js"], worker: ["translations", "site-sweep", "frontend-lib", "frontend-app"], e2e: ALL_E2E, check: ["Georgian wording rules (site-sweep S4); no raw keys; both languages"] },
  { area: "Shared components (cards, header, menus, modals, prices)", paths: ["src/components/"], worker: ["site-sweep", "frontend-app", "leaks"], e2e: ["marketplace", "journeys", "browse-errors", "labels", "tap-targets", "chat", "item-buttons", "item-layout", "notifications-blocks"], check: [`homepage, catalog, search, member listings, wishlist, event listings, skeletons; ${LOOK}`] },
  { area: "Sign-in and sign-up pages", paths: ["src/pages/auth/", "src/lib/authStyles.js", "src/lib/inviteSession.js", "src/lib/device.js"], worker: ["translations", "frontend-lib"], e2e: ["auth", "register", "public", "tap-targets", "titles"], check: [`sign-in, sign-up, forgot / reset password, verify email, invite; ${LOOK}`] },
  { area: "Catalog, item page, wishlist, member page", paths: ["src/pages/marketplace/Browse.jsx", "src/pages/marketplace/Home.jsx", "src/pages/marketplace/ItemDetail.jsx", "src/pages/marketplace/item/", "src/pages/marketplace/Wishlist.jsx", "src/pages/marketplace/SellerPage.jsx"], worker: ["translations", "site-sweep", "leaks"], e2e: ["marketplace", "journeys", "browse-errors", "item-buttons", "item-layout", "chat", "titles", "labels", "notifications-blocks"], check: [LOOK] },
  { area: "Sell form", paths: ["src/pages/marketplace/Sell.jsx", "src/pages/marketplace/sell/", "src/lib/imageUtils.js"], worker: ["translations", "site-sweep", "frontend-app"], e2e: ["journeys", "labels", "titles"], check: [`new listing and edit, rental fields, photo order, draft restore; ${LOOK}`] },
  { area: "Messages pages", paths: ["src/pages/messages/", "src/lib/chatMessages.js"], worker: ["translations", "site-sweep", "frontend-lib", "leaks"], e2e: ["chat", "chat-long-text"], check: [LOOK] },
  { area: "Account: profile and settings", paths: ["src/pages/account/"], worker: ["translations", "leaks"], e2e: ["profile-admin", "tap-targets", "titles", "notifications-blocks", "journeys-more"], check: [`profile, settings sections (password, avatar, cover, email, blocks, delete account); ${LOOK}`] },
  { area: "Admin dashboard", paths: ["src/pages/admin/"], worker: ["translations", "site-sweep"], e2e: ["profile-admin", "journeys", "journeys-more"], check: ["every admin tab"] },
  { area: "Events and info pages", paths: ["src/pages/events/", "src/pages/info/", "src/lib/events.js", "src/lib/contact.js"], worker: ["translations", "events", "frontend-lib", "leaks"], e2e: ["public", "titles", "journeys-more", "notifications-blocks"], check: [LOOK] },
  { area: "Other frontend helpers", fallback: true, paths: ["src/lib/"], worker: ["translations", "frontend-lib", "frontend-app"], e2e: ALL_E2E, check: ["find the importers: grep -r \"<file name>\" src"] },

  // ── tests and tooling ──
  { area: "Test site and browser test setup", paths: ["scripts/test-site.mjs", "scripts/test-site-data.mjs", "tests/e2e/", "playwright.config.js"], worker: [], e2e: ALL_E2E, check: ["each spec must pass twice in a row (tests share one database)"] },
  { area: "Worker tests and gates", paths: ["tests/worker/", "scripts/verify.mjs", "scripts/audit-check.mjs", "scripts/impact.mjs", "scripts/impact-map.mjs", ".github/", "docs/security/", "eslint.config.js", "tests/protection/", "tests/faults/", "scripts/secret-scan.mjs", "scripts/verified-tree.mjs", "scripts/hooks/", "scripts/seal.mjs", "scripts/trusted-checks.mjs", "scripts/enforcement-audit.mjs", "trust/"], worker: ALL_WORKER, e2e: [], check: ["prove a new check fails on purpose before trusting it (docs/ENGINEERING.md)", "npm run protection; npm run faults (fault-injection, ~30 min)"] },
  { area: "Claude Code safety guard (audit closed; its own rules apply)", paths: [".claude/", "tests/guard/"], worker: [], e2e: [], check: ["read docs/PROJECT_HANDOVER.md first; node tests/guard/run.mjs"] },
  { area: "Documentation", paths: ["docs/", "README.md", "CLAUDE.md", "AGENTS.md"], worker: ["regression-registry"], e2e: [], check: ["docs/REGRESSION_CHECKLIST.md rows still name existing tests"] },
  { area: "Other scripts", fallback: true, paths: ["scripts/"], worker: [], e2e: [], check: ["run the script once locally"] },
];

// Folders whose every file must be covered by a rule (checked by the registry suite).
export const MUST_MAP = ["worker/", "shared/", "src/", "migrations/", "scripts/", "tests/", ".github/"];

const hits = (r, file) => r.paths.some((p) => (p.endsWith("/") ? file.startsWith(p) : file === p));
export const matchRules = (file) => {
  const specific = IMPACT_RULES.filter((r) => !r.fallback && hits(r, file));
  return specific.length ? specific : IMPACT_RULES.filter((r) => r.fallback && hits(r, file));
};
