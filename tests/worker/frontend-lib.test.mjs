// Frontend logic unit tests (Phase 2, P2.3): the src/lib modules that run in
// plain Node, imported directly so their line coverage is measured
// (tests/worker/coverage/frontend-scope.json). No browser, no new dependency.
//   L1 access rules        L2 event dates      L3 site dates and times
//   L4 server-message translation              L5 in-app back navigation
//   L6 device id           L7 chat helpers (edge cases beyond site-sweep)
//   L8 main menu list and categories (consistency sweep C4, C11)
//   L9 lari amounts (P17)
// Usage: node tests/worker/frontend-lib.test.mjs  (or npm run test:worker)
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import assert from "node:assert/strict";

const REPO = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
const imp = (p) => import(pathToFileURL(path.join(REPO, p)).href);
const results = [];
async function test(name, fn) {
  try { await fn(); results.push(true); console.log("PASS " + name); }
  catch (e) { results.push(false); console.log("FAIL " + name + "\n     " + String(e.message || e).split("\n").slice(0, 8).join("\n     ")); }
}

const { hasFullAccess } = await imp("src/lib/access.js");
await test("L1 marketplace access: only VIP/ADMIN while the waitlist is on; everyone once it is off; nothing for odd values", () => {
  for (const s of ["VIP", "ADMIN"]) assert.equal(hasFullAccess({ access_status: s }, true), true, s);
  for (const u of [{ access_status: "WAITLIST" }, { access_status: "vip" }, { access_status: "admin" }, { access_status: "" }, {}, null, undefined, { access_status: ["VIP"] }]) {
    assert.equal(hasFullAccess(u, true), false, JSON.stringify(u));
  }
  for (const u of [{ access_status: "WAITLIST" }, null]) assert.equal(hasFullAccess(u, false), true, "public launch opens the marketplace");
});

const { formatEventDates, dateBadge, EVENT_KINDS } = await imp("src/lib/events.js");
await test("L2 event dates: one day, same-month and cross-month ranges in both languages; broken dates show nothing", () => {
  assert.equal(formatEventDates("2026-12-12", null, "ka"), "12 დეკემბერი");
  assert.equal(formatEventDates("2026-12-12", "2026-12-12", "en"), "12 Dec");
  assert.equal(formatEventDates("2026-12-12", "2026-12-14", "ka"), "12–14 დეკემბერი");
  assert.equal(formatEventDates("2026-11-30", "2026-12-02", "ka"), "30 ნოემბერი – 2 დეკემბერი");
  assert.equal(formatEventDates("2026-12-31", "2027-01-01", "en"), "31 Dec – 1 Jan");
  assert.equal(formatEventDates("2026-12-12", "2026-12-14", "fr"), "12–14 დეკემბერი", "unknown languages fall back to Georgian");
  for (const bad of ["", null, undefined, "nonsense", "2026"]) assert.equal(formatEventDates(bad, null, "ka"), "", String(bad));
  assert.deepEqual(dateBadge("2026-02-07", "ka"), { day: "7", month: "თებ" });
  assert.deepEqual(dateBadge("2026-02-07", "en"), { day: "7", month: "Feb" });
  assert.deepEqual(dateBadge("", "ka"), { day: "", month: "" });
  assert.deepEqual(EVENT_KINDS, ["convention", "meetup", "photoshoot"], "must match the server's event kinds (migration 0012)");
});

const dates = await imp("src/lib/dates.js");
await test("L3 dates and times: Georgian/English names, 24-hour clock, chat dividers, inbox times, 'ago' thresholds; invalid input shows nothing", () => {
  const d = new Date(2026, 10, 27, 9, 5); // 27 Nov 2026, 09:05 local time (a Friday)
  assert.equal(dates.formatDay(d, "ka"), "27 ნოე 2026");
  assert.equal(dates.formatDay(d, "en"), "27 Nov 2026");
  assert.equal(dates.formatDay(d, "en-US", { year: false }), "27 Nov", "any English variant is English");
  assert.equal(dates.formatDay(d, "ka", { long: true }), "27 ნოემბერი 2026");
  assert.equal(dates.formatMonthYear(d, "ka"), "ნოემბერი 2026");
  assert.equal(dates.formatClock(d), "09:05", "zero-padded 24-hour clock");
  assert.equal(dates.formatClock(new Date(2026, 0, 1, 23, 59)), "23:59");
  assert.equal(dates.formatChatDay(d, "ka"), "პარ, 27 ნოე");
  assert.equal(dates.formatChatDay(d, "en"), "Fri, 27 Nov");
  assert.equal(dates.formatDayAndTime(d, "en"), "27 Nov 2026, 09:05");
  assert.equal(dates.formatDay(d.toISOString(), "en"), "27 Nov 2026", "ISO strings from the server work");
  const now = new Date();
  assert.match(dates.formatInboxTime(now, "ka"), /^\d\d:\d\d$/, "today: the time");
  assert.equal(dates.formatInboxTime(new Date(2020, 4, 3), "en"), "3 May", "earlier days: the day");
  const t = (k, o) => (o ? `${k}:${o.n}` : k);
  const ago = (ms) => dates.formatAgo(new Date(Date.now() - ms), t);
  assert.equal(ago(10_000), "time_now");
  assert.equal(ago(59 * 60_000), "time_minutes:59");
  assert.equal(ago(60 * 60_000), "time_hours:1");
  assert.equal(ago(23 * 3600_000 + 59 * 60_000), "time_hours:23");
  assert.equal(ago(49 * 3600_000), "time_days:2");
  for (const bad of [null, undefined, "", "not a date", NaN]) {
    for (const fn of ["formatDay", "formatMonthYear", "formatClock", "formatChatDay", "formatInboxTime", "formatDayAndTime"]) assert.equal(dates[fn](bad, "ka"), "", `${fn}(${String(bad)})`);
    assert.equal(dates.formatAgo(bad, t), "", `formatAgo(${String(bad)})`);
  }
});

const { translateServerMessage } = await imp("src/lib/serverMessages.js");
await test("L4 server messages: Georgian for known messages, codes readable in both languages, numbers kept, unknown messages never hidden", () => {
  assert.equal(translateServerMessage("Invalid email or password", "ka"), "ელ-ფოსტა ან პაროლი არასწორია");
  assert.equal(translateServerMessage("Invalid email or password", "en"), "Invalid email or password", "English stays English");
  assert.equal(translateServerMessage("account_suspended", "en"), "This account has been suspended.");
  assert.equal(translateServerMessage("account_suspended", "ka"), "ეს ანგარიში შეჩერებულია.");
  assert.equal(translateServerMessage("waitlist_pending", "ka"), "მოლოდინის სიაში ხარ. სრული წვდომა მოწვევით გაიხსნება.");
  assert.equal(translateServerMessage("Message is too long (maximum 2000 characters).", "ka"), "შეტყობინება ძალიან გრძელია (მაქსიმუმ 2000 სიმბოლო).");
  assert.equal(translateServerMessage("Too many images. Maximum 5 per listing.", "ka"), "ძალიან ბევრი ფოტო. მაქსიმუმ 5 ერთ განცხადებაზე.");
  assert.equal(translateServerMessage("Some brand-new server message", "ka"), "Some brand-new server message", "an untranslated error is still shown");
  assert.equal(translateServerMessage("listing_limit_reached", "ka"), "listing_limit_reached", "codes the pages handle themselves are left alone");
  for (const v of [undefined, null, 42]) assert.equal(translateServerMessage(v, "ka"), v);
  // Every Georgian translation is real Georgian text, never the English message again.
  const src = fs.readFileSync(path.join(REPO, "src/lib/serverMessages.js"), "utf8");
  const keys = [...src.matchAll(/^\s+"([^"]+)":\s*"/gm)].map((m) => m[1]);
  assert.ok(keys.length > 80, `only ${keys.length} messages found`);
  for (const k of keys) {
    const ka = translateServerMessage(k, "ka");
    assert.notEqual(ka, k, `"${k}" has no Georgian version`);
    assert.match(ka, /[\u10A0-\u10FF]/, `"${k}" → "${ka}" is not Georgian`);
  }
});

const nav = await imp("src/lib/navHistory.js");
await test("L5 back buttons: no in-app page to go back to on the first page; there is after moving on", () => {
  assert.equal(nav.canGoBackInApp(), false, "opened from a shared link");
  nav.notePageView();
  assert.equal(nav.canGoBackInApp(), false, "still the first page");
  nav.notePageView();
  assert.equal(nav.canGoBackInApp(), true);
});

await test("L6 device id: made once and kept; a tampered value is replaced; blocked storage sends nothing", async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  const { getDeviceId } = await imp("src/lib/device.js");
  const first = getDeviceId();
  assert.match(first, /^[0-9a-f-]{36}$/);
  assert.equal(getDeviceId(), first, "the same browser keeps its id");
  store.set("kosmeo_device", "<script>alert(1)</script>");
  const fresh = getDeviceId();
  assert.notEqual(fresh, "<script>alert(1)</script>");
  assert.match(fresh, /^[0-9a-f-]{36}$/, "a tampered value is never sent");
  globalThis.localStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(getDeviceId(), undefined);
  delete globalThis.localStorage;
});

const { findBuyerConversation, appendNewMessages } = await imp("src/lib/chatMessages.js");
await test("L7 chat helpers: odd input never crashes or duplicates; ids compared as numbers", () => {
  assert.equal(findBuyerConversation(null, { id: 1, seller_id: 2 }), null);
  assert.equal(findBuyerConversation([{ listing_id: 1, other_user_id: 2 }], null), null);
  assert.deepEqual(findBuyerConversation([{ listing_id: "1", other_user_id: "2", id: 9 }], { id: 1, seller_id: 2 }), { listing_id: "1", other_user_id: "2", id: 9 }, "string ids from the server match");
  assert.equal(findBuyerConversation([{ listing_id: 1, other_user_id: 3 }], { id: 1, seller_id: 2 }), null, "another seller's conversation is not mine");
  const list = [{ id: 1 }, { id: 2 }];
  assert.equal(appendNewMessages(list, []), list);
  assert.equal(appendNewMessages(list, null), list);
  assert.equal(appendNewMessages(list, [{ id: 2 }, null]), list, "nothing new: same array (no re-render)");
  assert.deepEqual(appendNewMessages(list, [{ id: 3 }, { id: 3 }, { id: 1 }]).map((m) => m.id), [1, 2, 3], "a message arriving twice in one batch is shown once");
});

const { MAIN_NAV, isNavActive } = await imp("src/lib/mainNav.js");
const { CATEGORIES } = await imp("src/lib/categories.js");
await test("L8 main menu and categories: one list each; a menu entry is active on its own page and sub-pages only", () => {
  // C4: the phone tab bar and the PC menu both come from MAIN_NAV.
  assert.deepEqual(MAIN_NAV.map((n) => n.href), ["/home", "/browse", "/sell", "/events", "/messages"]);
  assert.equal(new Set(MAIN_NAV.map((n) => n.testId)).size, MAIN_NAV.length, "test ids are unique");
  for (const n of MAIN_NAV) assert.ok(n.icon && n.labelKey, n.href + " has an icon and a label");
  assert.deepEqual(MAIN_NAV.filter((n) => n.unread).map((n) => n.href), ["/messages"], "only Messages shows the unread count");
  assert.equal(isNavActive("/sell", "/sell"), true);
  assert.equal(isNavActive("/sell", "/sell/12"), true, "editing a listing is still Sell");
  assert.equal(isNavActive("/home", "/homework"), false, "a longer word is not a sub-page");
  assert.equal(isNavActive("/events", "/"), false);
  // C11: seven categories, each with an icon and its one name key.
  assert.deepEqual(CATEGORIES.map((c) => c.id), ["outfit", "wig", "shoes", "prop", "crafting", "accessories", "collectibles"]);
  for (const c of CATEGORIES) assert.ok(c.icon && c.labelKey === "cat_" + c.id, c.id);
});

const { lariAmount, hasTooManyDecimals } = await imp("shared/price.js");
await test("L9 lari amounts: whole lari without decimals, anything else with two; more than two decimals is refused (P17)", () => {
  assert.equal(lariAmount(13), "13");
  assert.equal(lariAmount(12.5), "12.50", "12.5 was shown as 13 (N5)");
  assert.equal(lariAmount(0.4), "0.40", "0.4 was shown as 0 (N5)");
  assert.equal(lariAmount(1000000), "1000000");
  for (const ok of [13, 12.5, 12.55, 0.01, 0.1 + 0.2, 999999.99]) assert.equal(hasTooManyDecimals(ok), false, String(ok));
  for (const bad of [12.555, 0.001, 7.125]) assert.equal(hasTooManyDecimals(bad), true, String(bad));
  // The site (Price.jsx) and the link preview (sharePreview.js) use this one rule.
  assert.match(fs.readFileSync(path.join(REPO, "src/components/Price.jsx"), "utf8"), /shared\/price\.js/);
  assert.match(fs.readFileSync(path.join(REPO, "worker/lib/sharePreview.js"), "utf8"), /shared\/price\.js/);
});

const { PHONE_NAV } = await imp("src/lib/mainNav.js");
await test("L10 phone tab bar: the same entries as the PC menu, with Messages before Events (P22)", () => {
  assert.deepEqual(PHONE_NAV.map((n) => n.href), ["/home", "/browse", "/sell", "/messages", "/events"]);
  // The same entry objects (icon, label, test id, unread) as MAIN_NAV, none added or lost.
  assert.equal(PHONE_NAV.length, MAIN_NAV.length);
  for (const n of PHONE_NAV) assert.ok(MAIN_NAV.includes(n), n?.href + " comes from MAIN_NAV");
  assert.equal(PHONE_NAV[2].highlight, true, "Sell stays the middle button");
});

const { mergeMessages, refreshAfterId } = await imp("src/lib/chatMessages.js");
await test("L11 chat refresh: asks again from my oldest unread message, so 'Read' appears; merging updates read state and never duplicates (P26)", () => {
  const me = 7;
  const list = [
    { id: 1, sender_id: 9, is_read: true }, { id: 2, sender_id: me, is_read: true },
    { id: 3, sender_id: me, is_read: false }, { id: 4, sender_id: me, is_read: false }, { id: 5, sender_id: 9, is_read: false },
  ];
  assert.equal(refreshAfterId(list, me), 2, "from just before my oldest unread message (3)");
  assert.equal(refreshAfterId(list.map((m) => ({ ...m, is_read: true })), me), 5, "all mine read: only newer messages");
  assert.equal(refreshAfterId([{ id: 4, sender_id: 9, is_read: false }], me), 4, "the other person's unread messages don't count");
  assert.equal(refreshAfterId([], me), 0);

  const read = mergeMessages(list, [{ id: 3, sender_id: me, is_read: true }, { id: 4, sender_id: me, is_read: true }, { id: 6, sender_id: 9, is_read: false }]);
  assert.deepEqual(read.map((m) => m.id), [1, 2, 3, 4, 5, 6], "new message added once, order kept");
  assert.equal(read.find((m) => m.id === 3).is_read, true, "my message 3 is now read");
  assert.equal(read.find((m) => m.id === 4).is_read, true);
  assert.equal(mergeMessages(read, [{ id: 3, sender_id: me, is_read: true }]), read, "nothing changed: the same array");
  assert.equal(mergeMessages(read, []), read);
  assert.equal(mergeMessages(read, null), read);
  const again = mergeMessages(read, [{ id: 6, sender_id: 9, is_read: false }]);
  assert.equal(again.filter((m) => m.id === 6).length, 1, "never shown twice");
});

await test("L12 an open chat counts as Messages in the menu (/chat/12 underlines Messages), and only Messages (P28)", () => {
  const messages = MAIN_NAV.find((n) => n.href === "/messages");
  assert.deepEqual(messages.alsoActiveOn, ["/chat"]);
  for (const n of MAIN_NAV.filter((x) => x !== messages)) assert.equal(n.alsoActiveOn, undefined, n.href);
  assert.equal(isNavActive("/messages", "/chat/12", messages.alsoActiveOn), true, "an open chat");
  assert.equal(isNavActive("/messages", "/messages", messages.alsoActiveOn), true);
  assert.equal(isNavActive("/messages", "/chatroom", messages.alsoActiveOn), false, "a longer word is not a chat");
  assert.equal(isNavActive("/messages", "/home", messages.alsoActiveOn), false);
  assert.equal(isNavActive("/events", "/chat/12"), false, "other entries are unchanged");
});

const passed = results.filter(Boolean).length;
console.log(`\nFrontend logic tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
