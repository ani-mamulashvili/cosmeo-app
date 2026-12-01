// Security headers for every response the Worker itself produces (the API,
// the item / member pages with link previews). Static files get the SAME
// headers from public/_headers (tests/worker/audit-fixes.test.mjs checks
// that the two lists agree).
//
//   - HSTS: browsers use https:// only for a year (plain http:// is refused
//     after the first visit; switch on "Always Use HTTPS" in Cloudflare too).
//   - X-Frame-Options / frame-ancestors: Cosmeo can't be shown inside another
//     site's frame (stops "clickjacking").
//   - nosniff: files are only ever treated as their declared type.
//   - Referrer-Policy: other sites learn at most "www.cosmeo.shop", never the
//     page address (e.g. a password-reset link).
//   - Permissions-Policy: no camera, microphone, location or payment APIs.
//   - Content-Security-Policy-Report-Only: the rule list the site should obey
//     (only our own scripts, Cloudflare's human check and visitor statistics,
//     Google Fonts). It only
//     REPORTS for now (in the browser console), so nothing can break; switch
//     to enforcing (rename the header) after checking the console is clean.
//
// THEME_SCRIPT_HASHES: SHA-256 of the small inline script in index.html that
// picks light/dark before the page paints — once with Windows line endings
// (how it is built on the home PC) and once with Unix ones (any other
// computer). Change that script → update both (the test recomputes them).
export const THEME_SCRIPT_HASHES = [
  "sha256-Im0B5Dj7H/V2SGxsmfNCk58ISarjI/tQMpGb9EHa9XQ=",
  "sha256-Hzor7czVgrcI0ibdm9eqIYB7lfXg0sMK4pk5TEvoclQ=",
];

export const SITE_CSP = [
  "default-src 'self'",
  `script-src 'self' ${THEME_SCRIPT_HASHES.map((h) => `'${h}'`).join(" ")} https://challenges.cloudflare.com https://static.cloudflareinsights.com`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://cloudflareinsights.com",
  "frame-src https://challenges.cloudflare.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

export const BASE_HEADERS = {
  "Strict-Transport-Security": "max-age=31536000",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

// API answers are data, never pages: nothing may load or run from them.
const API_CSP = "default-src 'none'; frame-ancestors 'none'";

// Hono middleware: adds the headers after the route has answered, without
// overriding a header a route set on purpose (e.g. /api/media's own CSP).
export async function securityHeaders(c, next) {
  await next();
  let res = c.res;
  const isHtml = (res.headers.get("Content-Type") || "").includes("text/html");
  const extra = {
    ...BASE_HEADERS,
    ...(isHtml ? { "Content-Security-Policy-Report-Only": SITE_CSP } : { "Content-Security-Policy": API_CSP }),
  };
  try {
    for (const [k, v] of Object.entries(extra)) if (!res.headers.has(k)) res.headers.set(k, v);
  } catch {
    // Responses passed through from the static-asset layer have read-only
    // headers: copy the response first.
    res = new Response(res.body, res);
    for (const [k, v] of Object.entries(extra)) if (!res.headers.has(k)) res.headers.set(k, v);
    c.res = res;
  }
}
