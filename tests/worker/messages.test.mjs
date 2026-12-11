// Messages / chat (Phase 4): the REAL Worker app against a REAL local D1 (all
// migrations) and local R2 via getPlatformProxy. Nothing is sent to Cloudflare.
// Usage: node tests/worker/messages.test.mjs  (or npm run test:worker)
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";

const REPO = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), "cosmeo-test-"));
process.on("exit", () => { try { fs.rmSync(STATE, { recursive: true, force: true }); } catch { /* best effort */ } });
const wenv = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" };
const mig = spawnSync(process.execPath, [path.join(REPO, "node_modules/wrangler/bin/wrangler.js"), "d1", "migrations", "apply", "DB", "--local", "--persist-to", STATE], { cwd: REPO, env: wenv, encoding: "utf8" });
if (mig.status !== 0) { console.log(mig.stdout + mig.stderr); process.exit(1); }

const req = createRequire(path.join(REPO, "package.json"));
const imp = (p) => import(pathToFileURL(path.join(REPO, p)).href);
const { getPlatformProxy } = await import(pathToFileURL(req.resolve("wrangler")).href);
const sharp = (await import(pathToFileURL(req.resolve("sharp")).href)).default;
const proxy = await getPlatformProxy({ configPath: path.join(REPO, "wrangler.jsonc"), remoteBindings: false, persist: { path: path.join(STATE, "v3") } });
const { DB, MEDIA } = proxy.env;
const { createApp } = await imp("worker/app.js");
const { hashPassword } = await imp("worker/lib/passwords.js");
const { MAX_MESSAGE_LENGTH } = await imp("worker/routes/messages.js");

const app = createApp();
const SECRET = "test-only-jwt-secret-0123456789abcdef-xyz";
let envExtra = {}; // per-test additions (e.g. an email key)
const baseEnv = () => ({ DB, MEDIA, JWT_SECRET: SECRET, CLIENT_URL: "https://www.cosmeo.shop", PUBLIC_LAUNCH: "false", ...envExtra });
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p), passThroughOnException() {} };
let ipN = 1;
async function call(method, p, body, token) {
  const headers = { "CF-Connecting-IP": `10.5.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}` };
  let reqBody;
  if (body instanceof FormData) reqBody = body;
  else if (body !== undefined) { headers["Content-Type"] = "application/json"; reqBody = JSON.stringify(body); }
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await app.fetch(new Request("http://localhost" + p, { method, headers, body: reqBody }), baseEnv(), ctx);
  await Promise.allSettled(pending.splice(0));
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, body: json, text, headers: res.headers };
}
const one = (sql, ...b) => DB.prepare(sql).bind(...b).first();
const exec = (sql, ...b) => DB.prepare(sql).bind(...b).run();
const count = async (table) => (await one(`SELECT count(*) AS n FROM ${table}`)).n;
async function resetDb() {
  for (const t of ["admin_action_log", "admin_auth_log", "message_attachments", "messages", "reports", "reviews", "favorites", "listing_images", "conversations", "listings", "notifications", "auth_tokens", "account_deletion_log", "waitlist", "invite_codes", "app_settings", "rate_limits", "blocks", "message_emails", "users"]) await exec(`DELETE FROM ${t}`);
  let cursor;
  do { const l = await MEDIA.list({ cursor }); await Promise.all(l.objects.map((o) => MEDIA.delete(o.key))); cursor = l.truncated ? l.cursor : undefined; } while (cursor);
}
async function userWithToken(username, fields = {}) {
  const pw = "password-" + username;
  const f = { username, email: `${username}@example.com`, password_hash: await hashPassword(pw), email_verified: 1, access_status: "VIP", avatar_url: `/api/media/avatar-${username}.webp`, ...fields };
  const cols = Object.keys(f);
  const u = await one(`INSERT INTO users (${cols.join(",")}) VALUES (${cols.map((_, i) => "?" + (i + 1)).join(",")}) RETURNING *`, ...Object.values(f));
  const t = (await call("POST", "/api/auth/login", { email: `${username}@example.com`, password: pw })).body.token;
  return { ...u, token: t };
}
async function listingOf(seller, title = "Raiden Shogun cosplay", fields = {}) {
  return one(
    "INSERT INTO listings (seller_id, title, description, is_for_sale, price, status, is_active) VALUES (?1, ?2, 'desc', 1, 50, ?3, ?4) RETURNING *",
    seller.id, title, fields.status || "active", fields.is_active ?? 1
  );
}
const img = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 30, g: 120, b: 200 } } }).webp().toBuffer();
async function chatPhoto(token, route = "/api/upload/chat-image") {
  const f = new FormData();
  f.append("image", new Blob([await img(640, 480)], { type: "image/webp" }), "p");
  f.append("thumb", new Blob([await img(300, 225)], { type: "image/webp" }), "t");
  const r = await call("POST", route, f, token);
  assert.equal(r.status, 200, r.text);
  return r.body; // { url, thumbUrl }
}
const start = (token, listing_id, body, image) =>
  call("POST", "/api/messages/conversations", { listing_id, body, ...(image ? { image_url: image.url, thumb_url: image.thumbUrl } : {}) }, token);
const reply = (token, convId, body, image) =>
  call("POST", `/api/messages/conversations/${convId}`, { body, ...(image ? { image_url: image.url, thumb_url: image.thumbUrl } : {}) }, token);

const results = [];
async function test(id, name, fn) {
  try { await fn(); results.push(true); console.log(`PASS ${id} ${name}`); }
  catch (e) { results.push(false); console.log(`FAIL ${id} ${name}\n     ${String(e.message || e).split("\n").slice(0, 6).join("\n     ")}`); }
}

// ═══ Starting a conversation ═════════════════════════════════════════════════
await test("M1", "start: buyer → 201 {conversation_id, message}; text trimmed; same listing again reuses the conversation", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer");
  const l = await listingOf(seller);
  const r = await start(buyer.token, l.id, "  Hi, is this still available?  ");
  assert.equal(r.status, 201, r.text);
  assert.equal(typeof r.body.conversation_id, "number");
  const m = r.body.message;
  assert.equal(m.body, "Hi, is this still available?");
  assert.equal(m.sender_id, buyer.id); assert.equal(m.recipient_id, seller.id);
  assert.equal(m.conversation_id, r.body.conversation_id);
  assert.equal(m.is_read, false); assert.deepEqual(m.attachments, []);
  const again = await start(buyer.token, l.id, "Second question");
  assert.equal(again.status, 201, again.text);
  assert.equal(again.body.conversation_id, r.body.conversation_id, "same conversation");
  assert.equal(await count("conversations"), 1); assert.equal(await count("messages"), 2);
  const conv = await one("SELECT * FROM conversations");
  assert.equal(conv.buyer_id, buyer.id); assert.equal(conv.seller_id, seller.id); assert.equal(conv.listing_id, l.id);
});

await test("M1b", "sold / hidden / flagged listing: no NEW chat (409); a buyer who already chats about it can carry on", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer"); const late = await userWithToken("late");
  const l = await listingOf(seller);
  assert.equal((await start(buyer.token, l.id, "Hi")).status, 201);
  for (const sql of ["UPDATE listings SET status = 'sold', is_active = 0 WHERE id = ?1", "UPDATE listings SET status = 'active', is_active = 0 WHERE id = ?1", "UPDATE listings SET is_active = 1, is_flagged = 1 WHERE id = ?1"]) {
    await exec(sql, l.id);
    const r = await start(late.token, l.id, "Still for sale?");
    assert.equal(r.status, 409, sql); assert.equal(r.body.error, "This item is no longer available.");
    assert.equal((await start(buyer.token, l.id, "Thanks!")).status, 201, "existing chat carries on");
  }
  assert.equal(await count("conversations"), 1);
});

await test("M2", "start refusals: no login 401; WAITLIST 403; banned sender 401 (sessions revoked); bad/missing listing_id 400; own listing 400; unknown, deleted listing or banned/deleted seller 404; empty, non-text, too long → 400; nothing written", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer");
  const waiter = await userWithToken("waiter", { access_status: "WAITLIST" });
  const l = await listingOf(seller);
  assert.equal((await start(undefined, l.id, "hi")).status, 401);
  assert.equal((await start(waiter.token, l.id, "hi")).status, 403);
  for (const bad of [undefined, null, "abc", -1, 0, 1.5]) assert.equal((await start(buyer.token, bad, "hi")).status, 400, String(bad));
  assert.equal((await start(seller.token, l.id, "hi")).status, 400, "own listing");
  assert.equal((await start(buyer.token, 999999, "hi")).status, 404);
  const gone = await listingOf(seller, "gone", { status: "deleted", is_active: 0 });
  assert.equal((await start(buyer.token, gone.id, "hi")).status, 404, "deleted listing");
  const banned = await userWithToken("banned"); const bl = await listingOf(banned);
  await exec("UPDATE users SET is_banned = 1 WHERE id = ?1", banned.id);
  assert.equal((await start(buyer.token, bl.id, "hi")).status, 404, "banned seller");
  const left = await userWithToken("left"); const ll = await listingOf(left);
  await exec("UPDATE users SET deleted_at = '2026-01-01T00:00:00.000Z' WHERE id = ?1", left.id);
  assert.equal((await start(buyer.token, ll.id, "hi")).status, 404, "deleted seller");
  for (const body of [undefined, "", "   ", 42, ["x"], { a: 1 }]) assert.equal((await start(buyer.token, l.id, body)).status, 400, JSON.stringify(body));
  assert.equal((await start(buyer.token, l.id, "x".repeat(MAX_MESSAGE_LENGTH + 1))).status, 400, "too long");
  assert.equal((await start(buyer.token, l.id, "x".repeat(MAX_MESSAGE_LENGTH))).status, 201, "exactly the maximum is fine");
  await exec("DELETE FROM messages"); await exec("DELETE FROM conversations");
  const bannedBuyer = await userWithToken("badbuyer");
  await exec("UPDATE users SET is_banned = 1 WHERE id = ?1", bannedBuyer.id);
  assert.equal((await start(bannedBuyer.token, l.id, "hi")).status, 401, "banning revokes the sender's sessions");
  assert.equal(await count("conversations"), 0); assert.equal(await count("messages"), 0);
});

// ═══ Inbox ═══════════════════════════════════════════════════════════════════
await test("M3", "inbox: both sides see it with the expected fields; unread_count is a number; sorted by latest message; deleted user shown as 'Deleted User'", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer"); const other = await userWithToken("other");
  const l1 = await listingOf(seller, "Cape"); const l2 = await listingOf(seller, "Wig");
  const c1 = (await start(buyer.token, l1.id, "about the cape")).body.conversation_id;
  const c2 = (await start(other.token, l2.id, "about the wig")).body.conversation_id;
  await start(buyer.token, l1.id, "still there?");
  const inbox = await call("GET", "/api/messages/conversations", undefined, seller.token);
  assert.equal(inbox.status, 200, inbox.text);
  assert.deepEqual(inbox.body.map((x) => x.id), [c1, c2], "newest activity first");
  const first = inbox.body[0];
  assert.deepEqual(Object.keys(first).sort(), ["blocked_by_me", "created_at", "i_am_seller", "id", "last_message", "last_message_at", "last_message_is_photo", "last_message_mine", "listing_id", "listing_image", "listing_is_for_rent", "listing_is_for_sale", "listing_price", "listing_rent_price", "listing_state", "listing_title", "other_avatar", "other_created_at", "other_sales", "other_user_id", "other_username", "unread_count"]);
  assert.equal(first.listing_title, "Cape"); assert.equal(first.other_user_id, buyer.id); assert.equal(first.other_username, "buyer");
  assert.equal(first.other_avatar, "/api/media/avatar-buyer.webp");
  assert.equal(first.last_message, "still there?"); assert.equal(first.unread_count, 2);
  const buyerView = (await call("GET", "/api/messages/conversations", undefined, buyer.token)).body;
  assert.equal(buyerView.length, 1); assert.equal(buyerView[0].other_user_id, seller.id); assert.equal(buyerView[0].unread_count, 0);
  assert.deepEqual((await call("GET", "/api/messages/conversations", undefined, (await userWithToken("stranger")).token)).body, []);
  await exec("UPDATE users SET deleted_at = '2026-01-01T00:00:00.000Z', avatar_url = '/api/media/x.webp' WHERE id = ?1", other.id);
  const after = (await call("GET", "/api/messages/conversations", undefined, seller.token)).body.find((x) => x.id === c2);
  assert.equal(after.other_username, "Deleted User"); assert.equal(after.other_avatar, null);
});

// P23: the inbox showed your own last message like the other person's, so
// "Yes, it is!" looked as if they had said it. The answer now says whose it is.
await test("M3b", "inbox: last_message_mine is true only for the person who sent the last message, and follows each reply", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer");
  const l = await listingOf(seller);
  const cid = (await start(buyer.token, l.id, "is it free?")).body.conversation_id;
  const mine = async (who) => (await call("GET", "/api/messages/conversations", undefined, who.token)).body.find((x) => x.id === cid).last_message_mine;
  assert.equal(await mine(buyer), true, "the buyer wrote last");
  assert.equal(await mine(seller), false, "the seller did not");
  await reply(seller.token, cid, "yes");
  assert.equal(await mine(seller), true, "after the reply the seller wrote last");
  assert.equal(await mine(buyer), false);
});

// P24/P25: the inbox and the chat show which item a chat is about (photo,
// price, sold or not), like a marketplace inbox. Hidden listings follow the
// item page's rule: people other than the seller get no photo or price.
await test("M3c", "inbox: the item's photo, price and state per viewer; sold stays visible; switched-off, admin-hidden and deleted listings show no photo or price to the buyer", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer");
  const l = await listingOf(seller, "Cape");
  await exec("UPDATE listings SET is_for_rent = 1, rent_price = 12.5 WHERE id = ?1", l.id);
  await exec("INSERT INTO listing_images (listing_id, image_url, sort_order) VALUES (?1, '/api/media/second.webp', 1), (?1, '/api/media/first.webp', 0)", l.id);
  const cid = (await start(buyer.token, l.id, "is it free?")).body.conversation_id;
  const row = async (who) => (await call("GET", "/api/messages/conversations", undefined, who.token)).body.find((x) => x.id === cid);

  let b = await row(buyer), s = await row(seller);
  assert.equal(b.i_am_seller, false); assert.equal(s.i_am_seller, true);
  assert.equal(b.listing_state, "available");
  assert.equal(b.listing_image, "/api/media/first.webp", "the first photo by sort order");
  assert.equal(b.listing_price, 50); assert.equal(b.listing_rent_price, 12.5);
  assert.equal(b.listing_is_for_sale, true); assert.equal(b.listing_is_for_rent, true);

  await exec("UPDATE listings SET status = 'sold', is_active = 0 WHERE id = ?1", l.id);
  b = await row(buyer);
  assert.equal(b.listing_state, "sold", "a sold item stays visible, as on the item page");
  assert.equal(b.listing_image, "/api/media/first.webp");

  for (const [what, sql] of [
    ["switched off by its seller", "UPDATE listings SET status = 'active', is_active = 0, is_flagged = 0 WHERE id = ?1"],
    ["hidden by an admin", "UPDATE listings SET status = 'active', is_active = 1, is_flagged = 1 WHERE id = ?1"],
    ["waiting for payment", "UPDATE listings SET status = 'active', is_active = 1, is_flagged = 0, awaiting_payment = 1 WHERE id = ?1"],
  ]) {
    await exec(sql, l.id);
    b = await row(buyer); s = await row(seller);
    assert.equal(b.listing_state, "unavailable", what);
    assert.equal(b.listing_image, null, `${what}: no photo for the buyer`);
    assert.equal(b.listing_price, null, `${what}: no price for the buyer`);
    assert.equal(b.listing_rent_price, null, `${what}: no rent price for the buyer`);
    assert.equal(s.listing_state, "unavailable", `${what}: the seller sees it is not visible`);
    assert.equal(s.listing_image, "/api/media/first.webp", `${what}: the seller still sees their own photo`);
  }

  await exec("UPDATE listings SET status = 'deleted', is_active = 0, is_flagged = 0, awaiting_payment = 0 WHERE id = ?1", l.id);
  for (const who of [buyer, seller]) {
    const r = await row(who);
    assert.equal(r.listing_state, "unavailable", "deleted");
    assert.equal(r.listing_image, null, "deleted: no photo for anyone");
  }
});

// ═══ Reading a conversation ══════════════════════════════════════════════════
await test("M4", "read: participants get messages oldest → newest with username/avatar/attachments; strangers and bad ids 404; reading marks only the reader's incoming messages read", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer"); const stranger = await userWithToken("stranger");
  const l = await listingOf(seller);
  const cid = (await start(buyer.token, l.id, "one")).body.conversation_id;
  await reply(seller.token, cid, "two");
  await reply(buyer.token, cid, "three");
  const r = await call("GET", `/api/messages/conversations/${cid}`, undefined, seller.token);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.map((m) => m.body), ["one", "two", "three"]);
  assert.deepEqual(r.body.map((m) => m.username), ["buyer", "seller", "buyer"]);
  assert.equal(r.body[0].avatar_url, "/api/media/avatar-buyer.webp");
  assert.ok(r.body.every((m) => Array.isArray(m.attachments) && m.attachments.length === 0 && typeof m.is_read === "boolean"));
  assert.equal(r.body[0].is_read, false, "shown unread once, as before");
  assert.equal((await one("SELECT count(*) AS n FROM messages WHERE recipient_id = ?1 AND is_read = 0", seller.id)).n, 0, "seller's incoming now read");
  assert.equal((await one("SELECT count(*) AS n FROM messages WHERE recipient_id = ?1 AND is_read = 0", buyer.id)).n, 1, "buyer's incoming untouched");
  assert.equal((await call("GET", `/api/messages/conversations/${cid}`, undefined, stranger.token)).status, 404);
  for (const bad of ["abc", "0", "-1", "999999"]) assert.equal((await call("GET", `/api/messages/conversations/${bad}`, undefined, buyer.token)).status, 404, bad);
  assert.equal((await call("GET", `/api/messages/conversations/${cid}`)).status, 401);
});

// ═══ Replying ════════════════════════════════════════════════════════════════
await test("M5", "reply: both participants can reply (recipient is the other side); stranger 404; banned or deleted other side 403; nothing written on refusal", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer"); const stranger = await userWithToken("stranger");
  const l = await listingOf(seller);
  const cid = (await start(buyer.token, l.id, "hello")).body.conversation_id;
  const s = await reply(seller.token, cid, "hi back");
  assert.equal(s.status, 201, s.text);
  assert.equal(s.body.sender_id, seller.id); assert.equal(s.body.recipient_id, buyer.id); assert.equal(s.body.is_read, false); assert.deepEqual(s.body.attachments, []);
  const b = await reply(buyer.token, cid, "thanks");
  assert.equal(b.body.recipient_id, seller.id);
  assert.equal((await reply(stranger.token, cid, "let me in")).status, 404);
  assert.equal((await reply(buyer.token, cid, "")).status, 400);
  await exec("UPDATE users SET is_banned = 1 WHERE id = ?1", seller.id);
  assert.equal((await reply(buyer.token, cid, "are you there?")).status, 403, "banned recipient");
  await exec("UPDATE users SET is_banned = 0, deleted_at = '2026-01-01T00:00:00.000Z' WHERE id = ?1", seller.id);
  assert.equal((await reply(buyer.token, cid, "are you there?")).status, 403, "deleted recipient");
  assert.equal(await count("messages"), 3);
});

// ═══ Chat photos ═════════════════════════════════════════════════════════════
await test("M6", "photos: own chat upload accepted (with or without text, thumb derived); inbox shows '📷 Photo'; attachments returned and stored with the right message", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer");
  const l = await listingOf(seller);
  const p1 = await chatPhoto(buyer.token);
  const r = await start(buyer.token, l.id, "look at this", p1);
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.message.attachments.length, 1);
  assert.deepEqual({ url: r.body.message.attachments[0].url, thumbUrl: r.body.message.attachments[0].thumbUrl }, p1);
  const cid = r.body.conversation_id;
  await reply(seller.token, cid, "text only");
  const p2 = await chatPhoto(buyer.token);
  const photoOnly = await call("POST", `/api/messages/conversations/${cid}`, { image_url: p2.url }, buyer.token);
  assert.equal(photoOnly.status, 201, photoOnly.text);
  assert.equal(photoOnly.body.body, null); assert.equal(photoOnly.body.attachments[0].thumbUrl, p2.thumbUrl, "thumb derived on the server");
  const att = await one("SELECT message_id FROM message_attachments WHERE image_url = ?1", p2.url);
  assert.equal(att.message_id, photoOnly.body.id, "attachment belongs to the right message");
  const inbox = (await call("GET", "/api/messages/conversations", undefined, seller.token)).body;
  assert.equal(inbox[0].last_message, "📷 Photo"); assert.equal(inbox[0].last_message_is_photo, true);
  const msgs = (await call("GET", `/api/messages/conversations/${cid}`, undefined, seller.token)).body;
  assert.deepEqual(msgs.map((m) => m.attachments.length), [1, 0, 1]);
  assert.deepEqual(Object.keys(msgs[2].attachments[0]).sort(), ["id", "thumbUrl", "url"]);
});

await test("M7", "photo refusals: someone else's chat photo, a listing photo, an outside URL, a bad key, a wrong thumb, a photo already sent → 400; nothing written", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer"); const other = await userWithToken("other");
  const l = await listingOf(seller);
  const cid = (await start(buyer.token, l.id, "hello")).body.conversation_id;
  const others = await chatPhoto(other.token);
  const lf = new FormData();
  lf.append("images", new Blob([await img(640, 480)], { type: "image/webp" }), "p");
  lf.append("thumbs", new Blob([await img(300, 225)], { type: "image/webp" }), "t");
  const listingPhoto = (await call("POST", "/api/upload/multiple", lf, buyer.token)).body.urls[0];
  const mine = await chatPhoto(buyer.token);
  const cases = [
    ["someone else's chat photo", { image_url: others.url }],
    ["a listing photo of mine", { image_url: listingPhoto }],
    ["outside URL", { image_url: "https://evil.example.com/a.webp" }],
    ["legacy /uploads path", { image_url: "/uploads/a.webp" }],
    ["bad key", { image_url: "/api/media/../../secret" }],
    ["missing object", { image_url: "/api/media/1700000000000-0123456789abcdef01234567.webp" }],
    ["wrong thumb", { image_url: mine.url, thumb_url: others.thumbUrl }],
    ["non-string image", { image_url: 123 }],
  ];
  for (const [label, body] of cases) {
    const r = await call("POST", `/api/messages/conversations/${cid}`, { body: "x", ...body }, buyer.token);
    assert.equal(r.status, 400, `${label}: ${r.text}`);
  }
  assert.equal((await start(buyer.token, l.id, "x", { url: others.url, thumbUrl: others.thumbUrl })).status, 400, "start with someone else's photo");
  assert.equal(await count("messages"), 1); assert.equal(await count("message_attachments"), 0);
  assert.equal((await reply(buyer.token, cid, "", mine)).status, 201);
  assert.equal((await reply(buyer.token, cid, "again", mine)).status, 400, "photo already sent");
  assert.equal(await count("message_attachments"), 1);
});

// ═══ Rate limits ═════════════════════════════════════════════════════════════
await test("M8", "rate limits: message and new-conversation limits per account → 429 with Retry-After; other accounts unaffected", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer"); const other = await userWithToken("other");
  const l = await listingOf(seller);
  const cid = (await start(buyer.token, l.id, "hello")).body.conversation_id;
  await exec("UPDATE rate_limits SET count = 120 WHERE key = ?1", `msg-send:${buyer.id}`);
  const r = await reply(buyer.token, cid, "one too many");
  assert.equal(r.status, 429, r.text); assert.ok(Number(r.headers.get("Retry-After")) > 0);
  assert.equal((await reply(seller.token, cid, "seller still fine")).status, 201);
  await exec("INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 20)", `msg-new-conv:${other.id}`, Date.now());
  assert.equal((await start(other.token, l.id, "hi")).status, 429);
  assert.equal(await count("conversations"), 1);
});

// ═══ Blocking (migration 0007, worker/routes/blocks.js) ═══════════════════════
await test("M9", "blocking: no messages either way, inbox marks it, blocker stops seeing the listings, unblock restores everything", async () => {
  await resetDb();
  const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer"); const other = await userWithToken("other");
  const l = await listingOf(seller);
  const cid = (await start(buyer.token, l.id, "hello")).body.conversation_id;
  // odd input: self, unknown, nonsense ids
  assert.equal((await call("POST", `/api/blocks/${buyer.id}`, undefined, buyer.token)).status, 400);
  assert.equal((await call("POST", "/api/blocks/999999", undefined, buyer.token)).status, 404);
  assert.equal((await call("POST", "/api/blocks/abc", undefined, buyer.token)).status, 404);
  // buyer blocks seller (twice is fine)
  for (let i = 0; i < 2; i++) assert.deepEqual((await call("POST", `/api/blocks/${seller.id}`, undefined, buyer.token)).body, { blocked: true });
  assert.deepEqual((await call("GET", "/api/blocks", undefined, buyer.token)).body.map((u) => u.username), ["seller"]);
  assert.deepEqual((await call("GET", "/api/blocks", undefined, seller.token)).body, [], "the blocked member's own list is empty");
  // no messages in either direction; the blocker gets the clearer message
  const mine = await reply(buyer.token, cid, "still there?");
  assert.equal(mine.status, 403); assert.match(mine.body.error, /You blocked this member/);
  const theirs = await reply(seller.token, cid, "hi again");
  assert.equal(theirs.status, 403); assert.equal(theirs.body.error, "You can't message this member.");
  assert.equal((await start(buyer.token, l.id, "new try")).status, 403);
  assert.equal(await count("messages"), 1, "nothing was sent");
  // inbox marks the person I blocked (only for me)
  assert.equal((await call("GET", "/api/messages/conversations", undefined, buyer.token)).body[0].blocked_by_me, true);
  assert.equal((await call("GET", "/api/messages/conversations", undefined, seller.token)).body[0].blocked_by_me, false);
  // the blocker no longer sees the seller's listings; others still do
  assert.deepEqual((await call("GET", "/api/listings", undefined, buyer.token)).body.map((x) => x.id), []);
  assert.deepEqual((await call("GET", "/api/listings", undefined, other.token)).body.map((x) => x.id), [l.id]);
  // unblock (twice is fine) → everything works again
  for (let i = 0; i < 2; i++) assert.deepEqual((await call("DELETE", `/api/blocks/${seller.id}`, undefined, buyer.token)).body, { blocked: false });
  assert.equal((await reply(seller.token, cid, "hi again")).status, 201);
  assert.equal((await reply(buyer.token, cid, "yes!")).status, 201);
  assert.deepEqual((await call("GET", "/api/listings", undefined, buyer.token)).body.map((x) => x.id), [l.id]);
  // blocking needs a login
  assert.equal((await call("POST", `/api/blocks/${seller.id}`)).status, 401);
});

// ═══ "You have a new message" emails ═════════════════════════════════════════
await test("M10", "message emails: first unread message → one email (no message text in it); more before reading → none; 3-hour gap per chat; both directions; off switch; unverified / daily limit → none; email failure never blocks the chat", async () => {
  await resetDb();
  const realFetch = globalThis.fetch; const sent = []; let failMail = false;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://api.resend.com/")) {
      if (failMail) return new Response(JSON.stringify({ name: "daily_quota_exceeded", message: "quota" }), { status: 429 });
      sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: "re_" + sent.length }), { status: 200 });
    }
    return realFetch(url, init);
  };
  envExtra = { RESEND_API_KEY: "re_test_not_a_real_key" };
  try {
    const seller = await userWithToken("seller"); const buyer = await userWithToken("buyer");
    const l = await listingOf(seller, 'Nezuko <kimono> & "obi"');
    const cid = (await start(buyer.token, l.id, "hello, my secret phone is 555")).body.conversation_id;
    assert.equal(sent.length, 1, "first message → one email");
    const m = sent[0];
    assert.deepEqual(m.to, "seller@example.com");
    assert.equal(m.subject, "ახალი შეტყობინება Cosmeo-ზე · New message on Cosmeo");
    assert.ok(m.html.includes(`https://www.cosmeo.shop/chat/${cid}`) && m.text.includes(`https://www.cosmeo.shop/chat/${cid}`));
    assert.ok(m.html.includes("@buyer") && m.html.includes("Nezuko &lt;kimono&gt; &amp; &quot;obi&quot;"), "listing title escaped");
    assert.ok(!m.html.includes("555") && !m.text.includes("555"), "the message itself is never emailed");
    assert.ok(m.html.includes("https://www.cosmeo.shop/settings"), "how to turn them off");
    await reply(buyer.token, cid, "are you there?");
    assert.equal(sent.length, 1, "still unread → no second email");
    await call("GET", `/api/messages/conversations/${cid}`, undefined, seller.token); // seller reads
    await reply(buyer.token, cid, "one more");
    assert.equal(sent.length, 1, "within 3 hours of the last email → none");
    await reply(seller.token, cid, "yes, available");
    assert.equal(sent.length, 2, "the other direction has its own email"); assert.equal(sent[1].to, "buyer@example.com");
    // 4 hours later the seller gets one again
    await exec("UPDATE message_emails SET sent_at = ?1", new Date(Date.now() - 4 * 3600e3).toISOString());
    await call("GET", `/api/messages/conversations/${cid}`, undefined, seller.token);
    await reply(buyer.token, cid, "can we meet?");
    assert.equal(sent.length, 3); assert.equal(sent[2].to, "seller@example.com");
    // the off switch
    const off = await call("PATCH", "/api/auth/me", { message_emails: false }, seller.token);
    assert.equal(off.status, 200); assert.equal(off.body.message_emails, false);
    assert.equal((await call("PATCH", "/api/auth/me", { message_emails: "no" }, seller.token)).status, 400);
    assert.equal((await call("GET", "/api/auth/me", undefined, seller.token)).body.message_emails, false, "the app sees the setting");
    await exec("UPDATE message_emails SET sent_at = ?1", new Date(Date.now() - 4 * 3600e3).toISOString());
    await call("GET", `/api/messages/conversations/${cid}`, undefined, seller.token);
    await reply(buyer.token, cid, "hello?");
    assert.equal(sent.length, 3, "switched off → none");
    await call("PATCH", "/api/auth/me", { message_emails: true }, seller.token);
    // unverified email → none
    const shady = await userWithToken("shady", { email_verified: 0 });
    const l2 = await listingOf(shady, "Wig");
    assert.equal((await start(buyer.token, l2.id, "hi")).status, 201);
    assert.equal(sent.length, 3, "unverified address → none");
    // daily limit reached → none, and the message still goes through
    const seller3 = await userWithToken("seller3"); const l3 = await listingOf(seller3, "Sword");
    await exec("INSERT OR REPLACE INTO rate_limits (key, window_start, count) VALUES ('message-emails:day', ?1, 60)", Date.now());
    assert.equal((await start(buyer.token, l3.id, "hi")).status, 201);
    assert.equal(sent.length, 3, "daily limit → none");
    await exec("DELETE FROM rate_limits WHERE key = 'message-emails:day'");
    // the email service refusing never breaks the chat
    failMail = true;
    const seller4 = await userWithToken("seller4"); const l4 = await listingOf(seller4, "Prop");
    assert.equal((await start(buyer.token, l4.id, "hi")).status, 201);
  } finally { globalThis.fetch = realFetch; envExtra = {}; }
});

await proxy.dispose();
const passed = results.filter(Boolean).length;
console.log(`\nMessages tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
