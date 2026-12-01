// Security headers (audit SEC-1).
//
// Every response that passes through the Worker gets the basic set (see
// BASE_HEADERS). Pages (index.html, served by renderPage in seo.js) also get a
// Content-Security-Policy:
//   - scripts only from this site, Cloudflare Turnstile (the "I'm human"
//     check on sign-up) and Cloudflare's visitor statistics, plus the one
//     small inline theme script in index.html, allowed by its SHA-256
//     fingerprint, worked out from the page itself, so editing that script
//     never breaks the policy;
//   - images, fonts and API calls only from this site (photos come from
//     /api/media), plus data:/blob: images for photo previews while selling;
//   - no plugins, no <base> tricks, forms only to this site, and the site
//     can't be shown inside another site's frame (clickjacking).
// 'unsafe-eval': the iPhone photo (HEIC) converter, heic2any, builds code from
// text inside its helper Worker, and a Worker made from a blob follows this
// page's policy. Injected <script> tags and scripts from other sites stay
// blocked. Remove it if heic2any is ever replaced.
// Inline styles stay allowed ('unsafe-inline' for styles only): React style
// attributes and a few <style> blocks with keyframes need it, and styles
// can't run code.
// API answers (JSON) are data, never pages: they get API_CSP, so nothing can
// load or run from them even if one is opened directly in a browser.
// Files in /assets/ and /fonts/ are served without the Worker; public/_headers
// gives them the same basic set (tests/worker/audit-fixes.test.mjs checks
// that the two lists agree).

export const BASE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Cross-Origin-Opener-Policy": "same-origin",
};

// The headers public/_headers must also give static files (no COOP there:
// those files are never opened as pages).
export const STATIC_HEADER_NAMES = ["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Strict-Transport-Security"];

export const API_CSP = "default-src 'none'; frame-ancestors 'none'";

const TURNSTILE = "https://challenges.cloudflare.com";
// Cloudflare Web Analytics: the beacon script and where it reports to.
const INSIGHTS_SCRIPT = "https://static.cloudflareinsights.com";
const INSIGHTS_REPORT = "https://cloudflareinsights.com";

// Inline scripts that run code (not JSON-LD data blocks), in page order.
const INLINE_SCRIPT_RE = /<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>([\s\S]*?)<\/script>/gi;

const hashCache = new Map(); // script text → 'sha256-…' (per Worker instance)
async function sha256(text) {
  if (hashCache.has(text)) return hashCache.get(text);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const value = `'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'`;
  if (hashCache.size < 50) hashCache.set(text, value);
  return value;
}

export async function pageCsp(html) {
  const hashes = [];
  for (const m of html.matchAll(INLINE_SCRIPT_RE)) {
    // Browsers hash the script text after the HTML parser has turned CRLF / CR
    // line endings into LF (a Windows checkout of index.html has CRLF).
    if (m[1].trim()) hashes.push(await sha256(m[1].replace(/\r\n?/g, "\n")));
  }
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-eval' ${TURNSTILE} ${INSIGHTS_SCRIPT} ${hashes.join(" ")}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${INSIGHTS_REPORT}`,
    `frame-src ${TURNSTILE}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

// Adds the basic set to a Headers object, without replacing a header a route
// already chose (e.g. /api/media's own sandbox policy). Responses that are not
// pages and set no policy of their own get API_CSP.
export function addBaseHeaders(headers) {
  for (const [name, value] of Object.entries(BASE_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  const isHtml = (headers.get("Content-Type") || "").includes("text/html");
  if (!isHtml && !headers.has("Content-Security-Policy")) headers.set("Content-Security-Policy", API_CSP);
  return headers;
}
