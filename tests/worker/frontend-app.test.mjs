// Frontend tests for modules that need Vite (the "@/..." imports,
// import.meta.env): loaded through Vite's own SSR module loader with the
// project's vite.config.js, exactly as the app resolves them. Components are
// rendered to HTML with react-dom/server (no browser, no new dependency).
// Interactive behaviour (clicks, state) is covered by the browser tests.
//   V1 API client: sign-in token header, JSON body, device id
//   V2 API client: errors (translated message, status, code), offline, bad JSON
//   V3 API client: catalog query string (empty filters dropped, Georgian encoded)
//   V4 payment redirect guard: only https bank pages (security fix, 2026-12-09)
//   V5 photo helpers: real file type from the first bytes; thumbnail address
//   V6 <Price>: amount and unit in Georgian and English; nothing when empty
// Usage: node tests/worker/frontend-app.test.mjs  (or npm run test:worker)
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";

const REPO = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
const req = createRequire(path.join(REPO, "package.json"));
const results = [];
async function test(name, fn) {
  try { await fn(); results.push(true); console.log("PASS " + name); }
  catch (e) { results.push(false); console.log("FAIL " + name + "\n     " + String(e.message || e).split("\n").slice(0, 8).join("\n     ")); }
}

// Vite's ES module entry (the CommonJS one is deprecated), from the project.
const { createServer } = await import(pathToFileURL(path.join(path.dirname(req.resolve("vite/package.json")), "dist/node/index.js")).href);
const vite = await createServer({ root: REPO, configFile: path.join(REPO, "vite.config.js"), appType: "custom", logLevel: "silent", server: { middlewareMode: true, hmr: false, watch: null } });

// The few browser globals these modules touch at load time (set after Vite
// itself has loaded, so Vite doesn't mistake Node for a browser).
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.document = { documentElement: {} };
const assigned = [];
globalThis.window = { location: { assign: (u) => assigned.push(u) } };
const load = (p) => vite.ssrLoadModule(p);
try {
  const i18n = (await load("/src/i18n.js")).default;
  const { api } = await load("/src/lib/api.js");

  // fetch stand-in: records every call and answers with the next queued reply.
  const calls = [];
  let reply = () => new Response("{}", { status: 200 });
  globalThis.fetch = async (url, opts = {}) => { calls.push({ url, opts }); return reply(url, opts); };
  const json = (status, body) => () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  await test("V1 API client: the sign-in token goes in the Authorization header only when there is one; login sends JSON and this browser's device id", async () => {
    store.delete("kosmeo_token");
    reply = json(200, { id: 1 });
    await api.auth.me();
    assert.equal(calls.at(-1).url, "/api/auth/me");
    assert.equal(calls.at(-1).opts.headers.Authorization, undefined, "no token, no header");
    store.set("kosmeo_token", "tok-123");
    await api.auth.me();
    assert.equal(calls.at(-1).opts.headers.Authorization, "Bearer tok-123");
    assert.equal(calls.at(-1).opts.headers["Content-Type"], "application/json");
    await api.auth.login({ email: "a@b.ge", password: "x" });
    const sent = JSON.parse(calls.at(-1).opts.body);
    assert.equal(calls.at(-1).opts.method, "POST");
    assert.deepEqual({ email: sent.email, password: sent.password }, { email: "a@b.ge", password: "x" });
    assert.match(sent.deviceId, /^[0-9a-f-]{36}$/, "device id is sent with the login");
  });

  await test("V2 API client: errors carry a translated message, the HTTP status and the code; offline and broken answers give readable messages", async () => {
    await i18n.changeLanguage("ka");
    reply = json(401, { error: "Invalid email or password" });
    let err = await api.auth.me().catch((e) => e);
    assert.equal(err.message, "ელ-ფოსტა ან პაროლი არასწორია");
    assert.equal(err.status, 401, "callers tell 'signed out' (401) from other problems by this");
    await i18n.changeLanguage("en");
    err = await api.auth.me().catch((e) => e);
    assert.equal(err.message, "Invalid email or password");
    // A machine code plus a readable message: the readable one is shown, the code kept.
    reply = json(403, { error: "account_suspended", message: "Suspended until Friday.", ban_reason: "spam" });
    err = await api.auth.me().catch((e) => e);
    assert.equal(err.message, "Suspended until Friday.");
    assert.equal(err.code, "account_suspended");
    assert.equal(err.data.ban_reason, "spam", "pages can show why");
    reply = () => new Response("<html>oops</html>", { status: 502 });
    err = await api.auth.me().catch((e) => e);
    assert.equal(err.message, "Request failed: 502", "a non-JSON error page doesn't crash the app");
    reply = () => { throw new TypeError("Failed to fetch"); };
    err = await api.auth.me().catch((e) => e);
    assert.equal(err.message, i18n.t("networkError"), "offline: the site's own message, not 'Failed to fetch'");
    assert.notEqual(err.message, "networkError", "the text exists in the translations");
    await i18n.changeLanguage("ka");
  });

  await test("V3 API client: the catalog query drops empty filters and encodes Georgian search text", async () => {
    reply = json(200, { listings: [] });
    await api.listings.list({ search: "ჯენშინის კოსტიუმი", city: "", size: null, brand: undefined, page: 2 });
    const url = new URL(calls.at(-1).url, "http://x");
    assert.equal(url.pathname, "/api/listings");
    assert.deepEqual([...url.searchParams.keys()].sort(), ["page", "search"]);
    assert.equal(url.searchParams.get("search"), "ჯენშინის კოსტიუმი");
    await api.listings.list();
    assert.equal(calls.at(-1).url, "/api/listings", "no filters, no '?'");
  });

  await test("V4 payment redirect: only https pages of the bank (bog.ge and its sub-domains) are opened; look-alike domains are refused", async () => {
    const { payNow } = await load("/src/lib/payNow.js");
    const tryUrl = async (url) => { reply = json(200, { redirect_url: url, payment_id: 1 }); assigned.length = 0; const e = await payNow("boost", 1).catch((x) => x); return { opened: assigned[0], error: e?.message }; };
    for (const ok of ["https://payment.bog.ge/?order_id=1", "https://bog.ge/pay", "https://PAYMENT.BOG.GE/x"]) {
      assert.equal((await tryUrl(ok)).opened, ok, `${ok} is the bank`);
    }
    for (const bad of ["https://evilbog.ge/", "https://notbog.ge/pay", "https://bog.ge.evil.com/", "http://payment.bog.ge/", "https://payment.bog.ge@evil.com/", "javascript:alert(1)//bog.ge/", "", undefined]) {
      const r = await tryUrl(bad);
      assert.equal(r.opened, undefined, `${bad} must not be opened`);
      assert.equal(r.error, "Unexpected payment address", String(bad));
    }
  });

  await test("V5 photo helpers: the real type comes from the file's first bytes (not its name); thumbnail address", async () => {
    const { sniffImageType, getThumbUrl } = await load("/src/lib/imageUtils.js");
    const file = (bytes) => new Blob([new Uint8Array([...bytes, ...new Array(32).fill(0)])]);
    const asc = (s) => [...s].map((c) => c.charCodeAt(0));
    assert.equal(await sniffImageType(file([0xff, 0xd8, 0xff, 0xe0])), "jpeg");
    assert.equal(await sniffImageType(file([0x89, ...asc("PNG")])), "png");
    assert.equal(await sniffImageType(file(asc("RIFF\0\0\0\0WEBP"))), "webp");
    assert.equal(await sniffImageType(file([0, 0, 0, 0x18, ...asc("ftypheic")])), "heic", "iPhone photos");
    assert.equal(await sniffImageType(file([0, 0, 0, 0x18, ...asc("ftypavif")])), "avif");
    assert.equal(await sniffImageType(file(asc("%PDF-1.7"))), null, "a renamed PDF is not a photo");
    assert.equal(await sniffImageType(file(asc("<svg xmlns"))), null, "SVG (can carry scripts) is not accepted");
    assert.equal(getThumbUrl("/api/media/uploads/7/a.webp"), "/api/media/uploads/7/thumb-a.webp");
    assert.equal(getThumbUrl(""), "");
    assert.equal(getThumbUrl(null), null);
  });

  await test("V6 <Price>: amount with the Georgian or English unit; empty values render nothing", async () => {
    const React = req("react");
    const { renderToStaticMarkup } = req("react-dom/server");
    const Price = (await load("/src/components/Price.jsx")).default;
    const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, "");
    await i18n.changeLanguage("ka");
    assert.equal(text(React.createElement(Price, { value: 45 })), "45ლ");
    assert.equal(text(React.createElement(Price, { value: "120" })), "120ლ", "prices arrive as text too");
    assert.equal(text(React.createElement(Price, { value: 0 })), "0ლ", "a free item shows 0, not nothing");
    assert.equal(text(React.createElement(Price, { value: 7.5, decimals: 2 })), "7.50ლ");
    await i18n.changeLanguage("en");
    assert.equal(text(React.createElement(Price, { value: 45 })), "45GEL");
    for (const v of [null, undefined, ""]) assert.equal(renderToStaticMarkup(React.createElement(Price, { value: v })), "", String(v));
    assert.match(renderToStaticMarkup(React.createElement(Price, { value: 45 })), /whitespace-nowrap/, "amount and unit never split over two lines");
    await i18n.changeLanguage("ka");
  });
} finally {
  await vite.close();
}

const passed = results.filter(Boolean).length;
console.log(`\nFrontend app tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
