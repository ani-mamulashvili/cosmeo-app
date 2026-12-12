// Search engines (Google, Bing): what each page address tells them.
//
// The app is a single page: index.html is the same for every address. Without
// help, every address looked like the same page to a search engine, and
// addresses that don't exist still answered "200 OK". So for every page
// address the Worker now:
//   - answers 404 for addresses the app doesn't have, and for items / members
//     that don't exist or are hidden, so search engines drop them (the app
//     still loads and shows its own "not found" screen);
//   - gives the pages search engines may show their own title and description;
//   - adds a canonical link (the one official address of the page) to those
//     pages, and "noindex" to all others (sign-in, settings, chat, admin…);
//   - adds structured data to the home page (name, logo, contact, profiles);
//   - serves /sitemap.xml.
// Which pages search engines may show is the same list as public/robots.txt.
// Once the app runs it sets the browser-tab title itself (usePageTitle); the
// values here are what a search engine or link preview reads first.
import { CONTACT_EMAIL, INSTAGRAM_URL } from "../../src/lib/contact.js";
import { siteUrl, previewTags, applyPreview } from "./sharePreview.js";
import { pageCsp } from "./securityHeaders.js";

// Social profiles shown to search engines as "this is also Cosmeo". Add each
// new one (Facebook, TikTok…) here; the Instagram address lives in contact.js.
export const SOCIAL_PROFILES = [INSTAGRAM_URL];

// The words Georgian cosplayers search for, in the site's spelling (ქოსფლეი),
// plus "cosplay" in Latin letters. Used in the home page's structured data.
export const SEARCH_WORDS = ["ქოსფლეი", "ქოსფლეიერი", "ქოსფლეის კოსტიუმი", "პარიკი", "cosplay", "cosplay Georgia", "cosplay Tbilisi"];

// Every page address the app has (src/App.jsx <Route path=…>; a test checks the
// two lists agree). index: search engines may show the page. Pages with their
// own title / description set them here; /item and /u get theirs from the
// item or member (worker/lib/sharePreview.js).
export const PAGES = [
  { path: "/", index: true, home: true },
  {
    path: "/terms",
    index: true,
    title: "უსაფრთხოება და პირობები",
    description: "სად შეხვდე, როგორ შეამოწმო ქოსფლეის კოსტიუმი და როგორ იქირაო უსაფრთხოდ: Cosmeo-ს, ქოსფლეის მარკეტფლეისის წესები.",
  },
  { path: "/item/:id", index: true },
  { path: "/u/:username", index: true },
  // Members-only for now. At public launch (step 2 of the SEO plan) the catalog,
  // events and member pages open to visitors and move up to index: true.
  { path: "/home" },
  { path: "/browse" },
  { path: "/events" },
  { path: "/events/:id" },
  { path: "/login" },
  { path: "/register" },
  { path: "/secret-admin-gate" },
  { path: "/onboarding" },
  { path: "/forgot-password" },
  { path: "/reset-password" },
  { path: "/verify-email" },
  { path: "/settings" },
  { path: "/sell" },
  { path: "/sell/:id" },
  { path: "/messages" },
  { path: "/chat/:id" },
  { path: "/profile" },
  { path: "/payment/:id" },
  { path: "/wishlist" },
  { path: "/invite/:code" },
  { path: "/admin" },
];

// The page entry for an address, or null when the app has no such page.
// "/terms/" counts as "/terms"; ":x" matches one non-empty part of the address.
export function findPage(pathname) {
  const parts = String(pathname || "/").split("/").filter(Boolean);
  return PAGES.find((p) => {
    const want = p.path.split("/").filter(Boolean);
    return want.length === parts.length && want.every((w, i) => w.startsWith(":") || w === parts[i]);
  }) || null;
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ESCAPES[ch]);

// JSON inside <script>: "<" escaped so no text can close the tag early.
const jsonLd = (data) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

// Who Cosmeo is, for search engines (shown with the home page).
export function homeStructuredData(env) {
  const site = siteUrl(env);
  const organization = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Cosmeo",
    url: site + "/",
    logo: site + "/favicon-512.png",
    email: CONTACT_EMAIL,
    description: "ქოსფლეის მარკეტფლეისი ქოსფლეიერებისთვის საქართველოში: იყიდე, გაყიდე და იქირავე ქოსფლეის კოსტიუმები, პარიკები და პროპები. Cosplay marketplace in Georgia.",
    areaServed: { "@type": "Country", name: "Georgia" },
  };
  if (SOCIAL_PROFILES.length) organization.sameAs = SOCIAL_PROFILES;
  const website = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Cosmeo",
    alternateName: "cosmeo.shop",
    url: site + "/",
    inLanguage: ["ka", "en"],
    keywords: SEARCH_WORDS.join(", "),
  };
  return [jsonLd(organization), jsonLd(website)];
}

// The extra <head> lines for a page: canonical address and structured data for
// pages search engines may show, "noindex" for everything else.
export function headTags(env, { index, canonicalPath, home = false }) {
  if (!index) return [`<meta name="robots" content="noindex" />`];
  const tags = [`<link rel="canonical" href="${esc(siteUrl(env) + canonicalPath)}" />`];
  if (home) tags.push(...homeStructuredData(env));
  return tags;
}

// Put extra lines just before </head> (index.html always has one).
export function addToHead(html, tags) {
  if (!tags.length) return html;
  const at = html.indexOf("</head>");
  if (at < 0) return html;
  return html.slice(0, at) + "  " + tags.join("\n    ") + "\n  " + html.slice(at);
}

// index.html from the static assets, changed as asked, with the given status.
// preview: replaces the title / description / link-preview block.
export async function renderPage(c, { status = 200, preview = null, extra = [] }) {
  const env = c.env;
  if (!env?.ASSETS) return c.text("Not found", 404);
  const page = await env.ASSETS.fetch(new Request(new URL("/", c.req.url).toString()));
  if (!page.ok) return page;
  let html = await page.text();
  if (preview) html = applyPreview(html, previewTags(env, preview));
  html = addToHead(html, extra);
  const headers = new Headers(page.headers);
  for (const h of ["content-length", "etag", "last-modified"]) headers.delete(h);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-cache");
  headers.set("Content-Security-Policy", await pageCsp(html));
  return new Response(c.req.method === "HEAD" ? null : html, { status, headers });
}

// Every page address except /item and /u (those have their own handler).
export async function sitePage(c) {
  const pathname = new URL(c.req.url).pathname;
  const page = findPage(pathname);
  if (!page) return renderPage(c, { status: 404, extra: headTags(c.env, { index: false }) });
  const canonicalPath = page.path; // pages with ":" parts are handled elsewhere
  const preview = page.title ? { title: page.title, description: page.description, path: canonicalPath } : null;
  return renderPage(c, { preview, extra: headTags(c.env, { index: page.index, canonicalPath, home: page.home }) });
}

// /item/:id and /u/:username: the item's / member's own title, photo and price
// (worker/lib/sharePreview.js). One that doesn't exist or is hidden gets the
// general Cosmeo page with a 404 status. If the database can't be asked, the
// page still loads (200, general preview): a hiccup must never hide a real item.
export function previewPage(lookup, param) {
  return async (c) => {
    let preview;
    try {
      preview = await lookup(c.env, c.req.param(param));
    } catch (err) {
      console.error("[share-preview] lookup failed:", err?.message || String(err));
      return renderPage(c, {}); // unknown: general page, nothing said to search engines
    }
    if (!preview) return renderPage(c, { status: 404, extra: headTags(c.env, { index: false }) });
    return renderPage(c, { preview, extra: headTags(c.env, { index: true, canonicalPath: preview.path }) });
  };
}

// /sitemap.xml: the pages search engines may show today. At public launch,
// live items, member pages and events get added here (step 2 of the SEO plan).
export function sitemap(c) {
  const site = siteUrl(c.env);
  const urls = PAGES.filter((p) => p.index && !p.path.includes(":")).map((p) => site + p.path);
  const body = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    ...urls.map((u) => `  <url><loc>${esc(u)}</loc></url>`),
    `</urlset>`,
    "",
  ].join("\n");
  return new Response(c.req.method === "HEAD" ? null : body, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
