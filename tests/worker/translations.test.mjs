// Translation completeness (no network, no database):
//   - every t("key") used in src/ exists in BOTH en and ka,
//   - en and ka have exactly the same keys, with no empty values,
//   - every message the server (worker/) can send has a Georgian version in
//     src/lib/serverMessages.js (or is a machine code the pages handle).
// Usage: node tests/worker/translations.test.mjs  (or npm run test:worker)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const REPO = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
const read = (p) => fs.readFileSync(path.join(REPO, p), "utf8");
const walk = (dir, ext) => fs.readdirSync(path.join(REPO, dir), { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? walk(path.join(dir, d.name), ext) : ext.test(d.name) ? [path.join(dir, d.name)] : []);
const en = JSON.parse(read("src/locales/en/translation.json"));
const ka = JSON.parse(read("src/locales/ka/translation.json"));
const { translateServerMessage } = await import(pathToFileURL(path.join(REPO, "src/lib/serverMessages.js")).href);

const results = [];
function test(id, name, fn) {
  try { fn(); results.push(true); console.log(`PASS ${id} ${name}`); }
  catch (e) { results.push(false); console.log(`FAIL ${id} ${name}\n     ${String(e.message || e).split("\n").slice(0, 12).join("\n     ")}`); }
}
// i18next plural keys: t("x", { count }) resolves x_one / x_other.
const has = (dict, key) => dict[key] !== undefined || (dict[`${key}_one`] !== undefined && dict[`${key}_other`] !== undefined);

test("T1", "en and ka have the same keys and no empty values", () => {
  const onlyEn = Object.keys(en).filter((k) => !(k in ka));
  const onlyKa = Object.keys(ka).filter((k) => !(k in en));
  assert.deepEqual({ onlyEn, onlyKa }, { onlyEn: [], onlyKa: [] });
  const empty = [...Object.entries(en), ...Object.entries(ka)].filter(([, v]) => typeof v !== "string" || !v.trim()).map(([k]) => k);
  assert.deepEqual(empty, []);
});

test("T2", "every t(\"key\") used in src/ exists in en and ka", () => {
  const missing = [];
  for (const f of walk("src", /\.(jsx?|tsx?)$/)) {
    for (const m of read(f).matchAll(/\bt\(\s*["']([A-Za-z0-9_]+)["']/g)) {
      for (const [lang, dict] of [["en", en], ["ka", ka]]) if (!has(dict, m[1])) missing.push(`${lang}: ${m[1]} (${f})`);
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});

test("T3", "every server message has a Georgian version (src/lib/serverMessages.js)", () => {
  // Machine codes that pages compare against: must stay untranslated.
  const PAGE_CODES = new Set(["listing_limit_reached", "username_taken", "email_taken", "admin_confirmation_required"]);
  const msgs = new Set();
  for (const f of walk("worker", /\.js$/)) {
    const src = read(f);
    for (const m of src.matchAll(/(?:error|message):\s*"([^"\n]+)"/g)) msgs.add(m[1]);
    for (const m of src.matchAll(/(?:const|export const)\s+[A-Z_]+\s*=\s*\n?\s*"([A-Z][^"]{8,})"/g)) msgs.add(m[1]);
    for (const m of src.matchAll(/(?:error|message):\s*`([^`\n]+)`/g)) msgs.add(m[1].replace(/\$\{[^}]+\}/g, "5"));
    // Helper functions that return the message text itself (e.g. listing photo checks).
    for (const m of src.matchAll(/return\s+"([A-Z][^"\n]{8,})"/g)) msgs.add(m[1]);
  }
  msgs.add(read("shared/titleValidation.js").match(/LISTING_TITLE_ERROR = "([^"]+)"/)[1]);
  const untranslated = [...msgs].filter((m) => !PAGE_CODES.has(m) && translateServerMessage(m, "ka") === m);
  assert.deepEqual(untranslated, []);
  for (const c of PAGE_CODES) assert.equal(translateServerMessage(c, "ka"), c, `${c} must stay a code`);
});

test("T4", "admin panel: every A(\"…\") text has an English version, and no Georgian is left outside A()", () => {
  const dictSrc = read("src/pages/admin/adminText.js");
  const dict = new Set([...dictSrc.matchAll(/^ {2}("(?:[^"\\]|\\.)*"): /gm)].map((m) => JSON.parse(m[1])));
  const KEY = /\bA\("((?:[^"\\]|\\.)*)"/g;
  const missing = [], leftover = [];
  for (const f of walk("src/pages/admin", /\.jsx$/)) {
    if (f.endsWith("AdminLogin.jsx")) continue; // uses t() like the rest of the site
    const src = read(f);
    for (const m of src.matchAll(KEY)) { const k = m[1].replace(/\\"/g, '"'); if (!dict.has(k)) missing.push(`${f}: ${k}`); }
    src.split(/\r?\n/).forEach((line, i) => {
      if (/^\s*(\/\/|\{\/\*|\*|\/\*)/.test(line) || line.includes("*/")) return; // comments
      // Label lists keep plain Georgian strings and pass them through A() where
      // they render, so a quoted string counts when it has an English entry.
      const rest = line.replace(KEY, "").replace(/"([^"]*)"/g, (s, inner) => (dict.has(inner) ? '""' : s));
      if (/[ა-ჿ]/.test(rest)) leftover.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(missing, [], "A() texts without an English entry in adminText.js");
  assert.deepEqual(leftover, [], "Georgian text not wrapped in A()");
});

// C10–C16, C25 (phone vs desktop consistency sweep, 10 Dec 2026): one thing,
// one wording, on every page and in both languages.
test("T5", "one wording per thing: no duplicate keys, same words for the same meaning, one spelling", () => {
  // A key written twice: JSON keeps the last one, the first is silently dead (C25).
  for (const lang of ["en", "ka"]) {
    const keys = [...read(`src/locales/${lang}/translation.json`).matchAll(/^\s*"([^"]+)":/gm)].map((m) => m[1]);
    assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), [], `${lang}: keys written twice`);
  }
  // Keys that name the same thing must say the same words.
  const SAME = [
    ["for sale (C10)", ["typeBuy", "forSale", "saleBadge", "event_for_sale"]],
    ["for rent (C10)", ["typeRent", "rentals", "rentBadge", "rentLabel", "forRent"]],
    ["saved items (C12)", ["wishlistLabel", "wl_title"]],
    ["messages: page title and menu (C14)", ["msg_inbox", "nav_messages_short"]],
    ["catalog: page title and menu (C14)", ["discover", "browse"]],
    ["edit profile: button and page title (C14)", ["editProfileSettings", "editProfile"]],
  ];
  const differ = [];
  for (const [what, keys] of SAME) {
    for (const [lang, dict] of [["en", en], ["ka", ka]]) {
      const values = [...new Set(keys.map((k) => dict[k]))];
      if (values.length !== 1) differ.push(`${lang} ${what}: ${keys.map((k) => `${k}="${dict[k]}"`).join(", ")}`);
    }
  }
  assert.deepEqual(differ, []);
  // One Georgian spelling (in the pages, the admin panel, server messages and emails).
  const SPELLING = [
    [/ელ\.ფოსტ|ელ\. ფოსტ|ელფოსტ|(?<![ა-ჰ])e?მეილ|ემეილ/, "write ელ-ფოსტა (C16)"],
    [/ლინკ/, "write ბმული (polish list #16)"],
    [/დაგავიწყდათ/, "informal 'you' everywhere: დაგავიწყდა (C15)"],
    [/დღ(?![ა-ჰ])/, "write დღე in full (polish list #4)"],
  ];
  const files = ["src/locales/ka/translation.json", "src/lib/serverMessages.js", ...walk("src/pages/admin", /\.(jsx?|js)$/), ...walk("worker", /\.js$/)];
  const bad = [];
  for (const f of files) {
    read(f).split(/\r?\n/).forEach((line, i) => {
      for (const [re, rule] of SPELLING) if (re.test(line)) bad.push(`${f}:${i + 1} ${rule}`);
    });
  }
  assert.deepEqual(bad, []);
});

// C11: the Sell form offered 5 categories while Home showed 7 (two were
// always empty), and each page named them differently.
test("T6", "every category the server accepts can be chosen when selling and has one name", () => {
  const server = read("worker/routes/listings.js").match(/const CATEGORIES = \[([^\]]+)\]/)[1].match(/"([a-z]+)"/g).map((s) => s.slice(1, -1));
  const shared = read("src/lib/categories.js").match(/export const CATEGORIES = \[([\s\S]*?)\]/)[1];
  const ids = [...shared.matchAll(/id: "([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, server, "src/lib/categories.js lists exactly the server's categories, in its order");
  for (const id of server) {
    assert.ok(en[`cat_${id}`] && ka[`cat_${id}`], `cat_${id} in en and ka`);
  }
  // Home, the Sell form and the item page all use that one list / those names.
  assert.match(read("src/pages/marketplace/Home.jsx"), /from "@\/lib\/categories"/);
  assert.match(read("src/pages/marketplace/sell/sellOptions.js"), /from "@\/lib\/categories"/);
  assert.match(read("src/pages/marketplace/item/ListingDetails.jsx"), /t\(`cat_\$\{listing\.category\}`/);
  // The catalog's category chips use the same names.
  const browse = read("src/pages/marketplace/Browse.jsx");
  assert.ok(!/t\("(costumes|props)"\)/.test(browse), "catalog chips use cat_* names");
});

// P13: the Safety page and the Terms promised Bronze/Silver/Gold "trust
// tier" medals that the site never had. Only ratings, review counts and
// sale counts exist, so no text may promise medals or tiers.
test("T7", "no text promises trust-tier medals (the site has ratings only)", () => {
  const bad = [];
  for (const [lang, dict, re] of [["en", en, /\btiers?\b|medal|bronze/i], ["ka", ka, /სანდოობის დონ|მედალ|ბრინჯაო/]]) {
    for (const [k, v] of Object.entries(dict)) if (re.test(v)) bad.push(`${lang}.${k}: ${v.slice(0, 60)}`);
  }
  assert.deepEqual(bad, [], "texts mentioning medals or trust tiers");
  assert.ok(!/tos_safety_trust_/.test(read("src/pages/info/TermsAndSafety.jsx")), "the Trust Tiers box is gone");
});

// P3 (owner's decision): no "new seller" label. A seller without reviews
// shows no star row, the same as on listing cards; "New member" stays.
test("T8", "no \"new seller\" label anywhere", () => {
  assert.equal(en.newSeller, undefined, "en.newSeller removed");
  assert.equal(ka.newSeller, undefined, "ka.newSeller removed");
  const found = walk("src", /\.jsx$/).filter((f) => /newSeller|ახალი გამყიდველი/.test(read(f)));
  assert.deepEqual(found, [], "pages still using the new-seller label");
});

// English used Title Case on about 100 short labels ("Message Seller",
// "Mark as Sold") and sentence case on the rest ("Message the seller").
// One rule now: sentence case. Only the first word of each sentence (also
// after "?", "!", "." or ":") and names keep a capital. Exceptions (by key):
// example names in hints, a place name, a button named inside a sentence,
// and "New / Never worn" (two choices in one label).
test("T9", "English labels use sentence case (one capital, except names)", () => {
  const NAMES = new Set(["Cosmeo", "I", "Tbilisi", "Batumi", "Kutaisi", "Georgia", "Georgian", "Georgia's", "English", "Expo", "PayPal", "Instagram", "Facebook", "TikTok", "Google", "Apple", "Discord", "Telegram", "WhatsApp", "Viber", "Visa", "Mastercard"]);
  const EXCEPT = new Set(["sl_ph_title", "sl_ph_fandom", "sl_ph_measure", "sl_ph_size", "tos_hub_batumi", "newPhotoSelected", "sl_cond_new"]);
  const bad = [];
  for (const [k, v] of Object.entries(en)) {
    if (typeof v !== "string" || k.startsWith("brand_") || EXCEPT.has(k)) continue;
    const text = v.replace(/\{\{[^}]+\}\}/g, "");
    if (text.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).length > 8) continue; // long texts are prose
    for (const sentence of text.split(/[.?!:]\s+/)) {
      const words = sentence.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w));
      const caps = words.slice(1).filter((w) => /^[A-Z][a-z]/.test(w) && !NAMES.has(w.replace(/[^A-Za-z'&]/g, "")));
      if (caps.length) { bad.push(`${k}: ${v}`); break; }
    }
  }
  assert.deepEqual(bad, [], "English labels in Title Case");
});

const passed = results.filter(Boolean).length;
console.log(`\nTranslation tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
