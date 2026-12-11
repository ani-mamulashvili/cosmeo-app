// Site-wide bug sweep (1 Dec 2026): regression tests for the bugs found while
// testing every page locally. No network, no database: the pure helpers the
// pages use, plus checks on the translation files and source.
//   S1  quick chat on an item page continues the buyer's existing conversation
//   S2  a chat never shows the same message twice (send + refresh racing)
//   S3  deleted members are shown by a translated label, not "Deleted User"
//   S4  Georgian wording rules (რეპორტი, ფესტივალი, ქოსფლეი, no Matsuri)
//   S5  browser-tab titles: Messages is not called "Notifications" in Georgian,
//       Wishlist uses the same word as its page heading
//   S6  new on-screen texts exist in both languages
// Usage: node tests/worker/site-sweep.test.mjs  (or npm run test:worker)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const REPO = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
const read = (p) => fs.readFileSync(path.join(REPO, p), "utf8");
const load = async (p) => {
  try { return await import(pathToFileURL(path.join(REPO, p)).href); }
  catch (e) { return { loadError: e }; }
};
const en = JSON.parse(read("src/locales/en/translation.json"));
const ka = JSON.parse(read("src/locales/ka/translation.json"));
const chat = await load("src/lib/chatMessages.js");
const names = await load("src/lib/memberName.js");
const { translateServerMessage } = await import(pathToFileURL(path.join(REPO, "src/lib/serverMessages.js")).href);

const results = [];
function test(id, name, fn) {
  try { fn(); results.push(true); console.log(`PASS ${id} ${name}`); }
  catch (e) { results.push(false); console.log(`FAIL ${id} ${name}\n     ${String(e.message || e).split("\n").slice(0, 12).join("\n     ")}`); }
}
const need = (mod, fn) => { if (mod.loadError) throw mod.loadError; assert.equal(typeof mod[fn], "function", `${fn} is exported`); return mod[fn]; };

test("S1", "quick chat finds the buyer's existing conversation about the listing", () => {
  const find = need(chat, "findBuyerConversation");
  const listing = { id: 7, seller_id: 3 };
  const convs = [
    { id: 1, listing_id: 9, other_user_id: 3 },   // same seller, other listing
    { id: 2, listing_id: 7, other_user_id: 5 },   // same listing, but I'm the seller talking to a buyer
    { id: 4, listing_id: "7", other_user_id: "3" }, // the one (ids may arrive as text)
  ];
  assert.equal(find(convs, listing)?.id, 4);
  assert.equal(find([], listing), null);
  assert.equal(find(null, listing), null);
  assert.equal(find(convs, null), null);
  assert.equal(find([{ id: 1, listing_id: 8, other_user_id: 3 }], listing), null);
});

test("S2", "adding messages to a chat skips ones already shown", () => {
  const add = need(chat, "appendNewMessages");
  const shown = [{ id: 1, body: "a" }, { id: 2, body: "b" }];
  // The send's answer arrives after the refresh already brought the same message.
  const afterPoll = add(shown, [{ id: 3, body: "c" }]);
  const afterSend = add(afterPoll, [{ id: 3, body: "c" }]);
  assert.deepEqual(afterSend.map((m) => m.id), [1, 2, 3]);
  // Nothing new: the very same array comes back (no needless re-render).
  assert.equal(add(shown, [{ id: 2 }]), shown);
  assert.equal(add(shown, []), shown);
  assert.equal(add(shown, null), shown);
  assert.deepEqual(add([], [{ id: 5 }, { id: 5 }]).map((m) => m.id), [5]);
});

test("S3", "deleted members get a translated label, never the server's English text", () => {
  const memberName = need(names, "memberName");
  const isDeleted = need(names, "isDeletedMember");
  const t = (k) => `T:${k}`;
  assert.equal(memberName("Deleted User", t), "T:deleted_member");
  assert.equal(memberName("ani", t), "ani");
  assert.equal(memberName(null, t), "T:seller");
  assert.equal(memberName("", t, "member"), "T:member");
  assert.equal(isDeleted("Deleted User"), true);
  assert.equal(isDeleted("deleted user"), false);
  assert.equal(isDeleted("ani"), false);
  // The server's label (worker routes) must stay the one the helper expects.
  for (const f of ["worker/routes/messages.js", "worker/routes/reviews.js"]) {
    assert.match(read(f), /'Deleted User'/, `${f} still labels deleted members "Deleted User"`);
  }
  assert.ok(ka.deleted_member && en.deleted_member, "deleted_member exists in ka and en");
  // Pages that show other members' names go through the helper.
  // (The inbox rows live in ConversationList.jsx since P27: phone inbox and computer sidebar.)
  for (const f of ["src/pages/messages/ConversationList.jsx", "src/pages/messages/Chat.jsx", "src/pages/marketplace/SellerPage.jsx"]) {
    assert.match(read(f), /memberName\(/, `${f} uses memberName()`);
  }
});

test("S4", "Georgian wording rules hold in every Georgian text (translations, server messages, admin panel, all code)", () => {
  // Every .js/.jsx file of the website, the server and shared code: this
  // includes the admin panel's own Georgian texts (bug B6, 1 Dec 2026), which
  // live in the pages and adminText.js rather than the translation files.
  const walk = (dir) => fs.readdirSync(path.join(REPO, dir), { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(path.join(dir, d.name)) : /\.(jsx?|mjs)$/.test(d.name) ? [path.join(dir, d.name)] : []);
  const georgian = [
    ...Object.values(ka),
    ...["Report not found", "This report has no conversation attached."].map((m) => translateServerMessage(m, "ka")),
    ...["src", "worker", "shared"].flatMap(walk).map(read),
  ].join("\n");
  const banned = [
    [/საჩივ/u, "report = რეპორტი, never საჩივარი"],
    [/მოხსენებ/u, "report = რეპორტი, never მოხსენება"],
    [/კონვენცი/u, "festival = ფესტივალი, never კონვენცია"],
    [/მაცური|matsuri/iu, "never mention Matsuri"],
    [/კოსფლეი|კოსპლეი/u, "cosplay = ქოსფლეი"],
  ];
  const broken = banned.filter(([re]) => re.test(georgian)).map(([, rule]) => rule);
  assert.deepEqual(broken, []);
});

test("S5", "tab titles: Messages ≠ Notifications in Georgian; Wishlist matches its heading", () => {
  const src = read("src/App.jsx");
  const block = src.match(/const PAGE_TITLE_KEYS = \[([\s\S]*?)\];/);
  assert.ok(block, "PAGE_TITLE_KEYS found in App.jsx");
  const keys = Object.fromEntries([...block[1].matchAll(/\["([^"]+)",\s*"([^"]+)"\]/g)].map((m) => [m[1], m[2]]));
  for (const p of ["/messages", "/chat"]) {
    assert.ok(keys[p] && ka[keys[p]], `${p} has a title key`);
    assert.notEqual(ka[keys[p]], ka.notifications, `${p} title is not the Notifications word`);
  }
  assert.equal(keys["/wishlist"], "wl_title", "Wishlist tab title = its page heading (wl_title)");
});

test("S6", "new texts exist in both languages", () => {
  for (const k of ["deleted_member", "chat_not_found_title", "chat_not_found_body", "gallery_photo_n"]) {
    assert.ok(typeof en[k] === "string" && en[k].trim(), `en.${k}`);
    assert.ok(typeof ka[k] === "string" && ka[k].trim(), `ka.${k}`);
  }
  assert.match(en.gallery_photo_n, /\{\{n\}\}/);
  assert.match(ka.gallery_photo_n, /\{\{n\}\}/);
});

test("S7", "the website code has no debug logging (console.log / console.debug) (B10)", () => {
  // Debug lines reach every visitor's browser console; B10 found the sell
  // form printing upload addresses. Real problems use console.error/warn.
  const walk = (dir) => fs.readdirSync(path.join(REPO, dir), { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(path.join(dir, d.name)) : /\.(jsx?)$/.test(d.name) ? [path.join(dir, d.name)] : []);
  const found = walk("src").flatMap((f) => read(f).split(/\r?\n/)
    .map((line, i) => (/\bconsole\.(log|debug)\s*\(/.test(line) ? `${f}:${i + 1}` : null)).filter(Boolean));
  assert.deepEqual(found, []);
});

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} of ${results.length} site-sweep checks passed.`);
process.exit(failed ? 1 : 0);
