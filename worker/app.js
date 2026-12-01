// Builds the Cosmeo Worker app (Hono). The production entry point is index.js.
import { Hono } from "hono";
import { ConfigError } from "./lib/env.js";
import { getJwtSecret } from "./lib/tokens.js";
import { apiGate } from "./middleware/auth.js";
import { turnstileEnabled } from "./lib/accountSignals.js";
import { createAuthRoutes } from "./routes/auth.js";
import mediaRoutes from "./routes/media.js";
import adminRoutes from "./routes/admin.js";
import waitlistRoutes from "./routes/waitlist.js";
import listingsRoutes from "./routes/listings.js";
import favoritesRoutes from "./routes/favorites.js";
import uploadRoutes from "./routes/upload.js";
import messagesRoutes from "./routes/messages.js";
import reviewsRoutes from "./routes/reviews.js";
import reportsRoutes from "./routes/reports.js";
import notificationsRoutes from "./routes/notifications.js";
import blocksRoutes from "./routes/blocks.js";
import usersRoutes from "./routes/users.js";
import followsRoutes from "./routes/follows.js";
import eventsRoutes from "./routes/events.js";
import paymentsRoutes, { paymentsConfig } from "./routes/payments.js";
import { listingPreview, memberPreview } from "./lib/sharePreview.js";
import { previewPage, sitePage, sitemap } from "./lib/seo.js";
import { addBaseHeaders } from "./lib/securityHeaders.js";

export function createApp() {
  const app = new Hono();

  // Security headers on every response (worker/lib/securityHeaders.js).
  // Responses from the static assets have read-only headers, so the response
  // is copied first. Runs after errors too (onError sets c.res before this
  // continues).
  app.use("*", async (c, next) => {
    await next();
    const res = c.res;
    if (!res || res.status === 101) return;
    const copy = new Response(res.body, res);
    addBaseHeaders(copy.headers);
    c.res = undefined;
    c.res = copy;
  });

  // Public, no database.
  app.get("/api/health", (c) => c.json({ ok: true, ts: new Date().toISOString() }));
  app.get("/api/config", (c) =>
    c.json({
      waitlistEnabled: c.env?.PUBLIC_LAUNCH !== "true",
      // Public key for the "I'm human" check on sign-up (null when not set up).
      turnstileSiteKey: turnstileEnabled(c.env) ? c.env.TURNSTILE_SITE_KEY : null,
      // Paid extras (off until the bank keys are set and PAYMENTS_ENABLED=true).
      payments: paymentsConfig(c.env),
    })
  );

  // Fail closed BEFORE any route runs: in production a missing or too-short
  // JWT_SECRET stops every API request here (500), so nothing is half-done
  // (e.g. an account created and then no session issued).
  app.use("/api/*", async (c, next) => {
    getJwtSecret(c.env);
    await next();
  });

  // Invite-only beta gate: every /api route except auth, waitlist, health,
  // config and media needs a valid login AND VIP/ADMIN access.
  app.use("/api/*", apiGate);

  app.route("/api/media", mediaRoutes);
  app.route("/api/auth", createAuthRoutes());
  app.route("/api/waitlist", waitlistRoutes);
  // Marketplace (behind apiGate: logged-in VIP/ADMIN, or all once PUBLIC_LAUNCH).
  app.route("/api/listings", listingsRoutes);
  app.route("/api/favorites", favoritesRoutes);
  app.route("/api/upload", uploadRoutes);
  // Phase 4: buyer ↔ seller chat (behind apiGate as well).
  app.route("/api/messages", messagesRoutes);
  app.route("/api/reviews", reviewsRoutes);
  app.route("/api/reports", reportsRoutes);
  app.route("/api/notifications", notificationsRoutes);
  app.route("/api/blocks", blocksRoutes);
  // Public member pages (/u/:username in the app).
  app.route("/api/users", usersRoutes);
  app.route("/api/follows", followsRoutes);
  app.route("/api/events", eventsRoutes);
  // Paid extras (Bank of Georgia). /api/payments/callback is public: the bank calls it, signed.
  app.route("/api/payments", paymentsRoutes);
  // Admin-only API: apiGate (above) checks the session; the router then
  // requires an admin-scoped token and the full admin definition.
  app.route("/api/admin", adminRoutes);

  // Unknown /api paths: JSON 404 — never the frontend's index.html.
  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

  // Pages (worker/lib/seo.js). Every address except /assets/* and /fonts/*
  // runs the Worker first (wrangler.jsonc "run_worker_first"), so each page
  // can tell search engines its title, its official address, or "not found".
  // Item and member pages: index.html with that item's / member's link preview
  // (photo, title, price) for Messenger, Instagram and other apps.
  app.get("/item/:id", previewPage(listingPreview, "id"));
  app.get("/u/:username", previewPage(memberPreview, "username"));
  app.get("/sitemap.xml", sitemap);

  // Files (anything with an extension: robots.txt, favicon.ico, …) come from
  // the static assets as before; every other GET is a page of the app.
  app.all("*", (c) => {
    if (!c.env?.ASSETS) return c.text("Not found", 404);
    const isPage = ["GET", "HEAD"].includes(c.req.method) && !/\.[a-z0-9]+$/i.test(new URL(c.req.url).pathname);
    return isPage ? sitePage(c) : c.env.ASSETS.fetch(c.req.raw);
  });

  // Never leak internals in error responses.
  app.onError((err, c) => {
    if (err instanceof ConfigError) {
      console.error("[worker] configuration error:", err.message);
      return c.json({ error: "Server is not configured correctly." }, 500);
    }
    console.error("[worker] unhandled error:", err?.message || String(err));
    return c.json({ error: "Internal error" }, 500);
  });

  return app;
}
