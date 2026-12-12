// Cosmeo on Cloudflare Workers — production entry point.
//
// One Worker serves everything:
//   - /api/*  → the Hono API (worker/app.js; routes ported phase by phase)
//   - anything else → the built Vite frontend from `dist/` (wrangler "assets",
//     with single-page-app fallback to index.html), configured in wrangler.jsonc.
//   - a daily scheduled run (wrangler.jsonc "triggers") → clean-up of
//     abandoned uploaded photos (worker/jobs/cleanupMedia.js; log-only unless
//     MEDIA_CLEANUP=delete), and forgetting sign-up device/network codes
//     older than 90 days (worker/lib/accountSignals.js), and hiding extra
//     (paid) listings whose 30 days ran out (worker/jobs/expirePaidListings.js).
//
// Bindings (wrangler.jsonc): DB (D1), MEDIA (R2 bucket), ASSETS (static files).
// Plain settings (vars): PUBLIC_LAUNCH, CLIENT_URL, optional MEDIA_CLEANUP.
// Sign-in is email + password only (no Google). Admins are designated by hand
// in D1 (scripts/bootstrap-admin.mjs); admin access is enforced server-side by
// requireAdmin on every /api/admin request (worker/routes/admin.js).
// Secrets (never in this repo; added in Cloudflare): JWT_SECRET, RESEND_API_KEY,
// optional TURNSTILE_SECRET_KEY (with the public var TURNSTILE_SITE_KEY).
// Local development only: APP_ENV=development (anything else is treated as production).
import { createApp } from "./app.js";
import { cleanupMedia } from "./jobs/cleanupMedia.js";
import { pruneSignals } from "./lib/accountSignals.js";
import { expirePaidListings } from "./jobs/expirePaidListings.js";
import { housekeeping } from "./jobs/housekeeping.js";

const app = createApp();

export default {
  fetch: (request, env, ctx) => app.fetch(request, env, ctx),
  scheduled: (_event, env, ctx) => {
    ctx.waitUntil(
      cleanupMedia(env).catch((err) => console.error("[media-cleanup] failed:", err?.message || String(err)))
    );
    // Forget device/network codes not seen for 90 days (sign-up protection).
    ctx.waitUntil(
      pruneSignals(env).catch((err) => console.error("[account-signals] prune failed:", err?.message || String(err)))
    );
    // Extra (paid) listings whose 30 days ran out go back to "waiting for payment".
    ctx.waitUntil(
      expirePaidListings(env).catch((err) => console.error("[paid-listings] expiry failed:", err?.message || String(err)))
    );
    // Suspensions whose time is up end; old notifications are forgotten.
    ctx.waitUntil(housekeeping(env));
  },
};
