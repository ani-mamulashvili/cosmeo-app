// Chat: the item page's quick chat, the inbox and the chat page (bob, who
// already has a conversation with alice about listing 1).
import { test, expect, ka, signInAs, allowConsoleErrors } from "./helpers.mjs";
import { TEST_CHAT } from "../../scripts/test-site-data.mjs";

test.beforeEach(async ({ page }) => { await signInAs(page, "bob"); });

test("quick chat shows the earlier conversation and adds a new message once (SW1, SW4)", async ({ page }, testInfo) => {
  await page.goto("/item/1");
  await page.getByRole("button", { name: ka.messageSeller }).click();
  // The earlier messages are there instead of an empty "say hi" screen.
  await expect(page.getByText(TEST_CHAT[0], { exact: true })).toBeVisible();
  await expect(page.getByText(TEST_CHAT[1], { exact: true })).toBeVisible();

  const text = `quick ${testInfo.project.name} ${Date.now()}`;
  await page.getByPlaceholder(ka.id_message_placeholder).fill(text);
  await page.getByRole("button", { name: ka.a11y_send }).click();
  await expect(page.getByText(text, { exact: true })).toHaveCount(1);
  // ...and the history is still shown after sending.
  await expect(page.getByText(TEST_CHAT[0], { exact: true })).toBeVisible();
  await page.getByRole("button", { name: ka.dismiss }).click();
});

test("inbox and chat page: title, messages, no duplicates after a refresh (SW4, SW6)", async ({ page }, testInfo) => {
  await page.goto("/messages");
  await expect(page).toHaveTitle(`${ka.nav_messages_short} — Cosmeo`);
  await page.getByText("alice", { exact: true }).first().click();
  await expect(page).toHaveURL(/\/chat\/\d+$/);
  // In the chat itself: on computers the sidebar shows the last message too (P27).
  await expect(page.getByTestId("chat-messages").getByText(TEST_CHAT[1], { exact: true })).toBeVisible();

  const text = `page ${testInfo.project.name} ${Date.now()}`;
  await page.getByPlaceholder(ka.typeMessage).fill(text);
  await page.getByRole("button", { name: ka.a11y_send }).click();
  await expect(page.getByTestId("chat-messages").getByText(text, { exact: true })).toHaveCount(1);
  // Wait past the 5-second refresh: still exactly once.
  await page.waitForTimeout(6000);
  await expect(page.getByTestId("chat-messages").getByText(text, { exact: true })).toHaveCount(1);
});

test("a chat that isn't yours says so and stops asking the server (SW3)", async ({ page }) => {
  allowConsoleErrors(page, /status of 404/);
  let asked = 0;
  page.on("request", (r) => { if (r.url().includes("/api/messages/conversations/999999")) asked++; });
  await page.goto("/chat/999999");
  await expect(page.getByText(ka.chat_not_found_title)).toBeVisible();
  await expect(page.getByPlaceholder(ka.typeMessage)).toHaveCount(0);
  await page.waitForTimeout(6000);
  expect(asked, "asked the server once, no polling").toBe(1);
});

// P23: the inbox showed your own last message like the other person's, so
// your "Yes, it is!" read as if they had said it. Your own now starts with
// "შენ:" ("You:"); the other person sees the text without it.
test("inbox: your own last message starts with You:, the other person's does not (P23)", async ({ page, browser }, testInfo) => {
  const text = 'mine ' + testInfo.project.name + ' ' + Date.now();
  await page.goto("/messages");
  await page.getByText("alice", { exact: true }).first().click();
  await expect(page).toHaveURL(/\/chat\/\d+$/);
  await page.getByPlaceholder(ka.typeMessage).fill(text);
  await page.getByRole("button", { name: ka.a11y_send }).click();
  await expect(page.getByTestId("chat-messages").getByText(text, { exact: true })).toHaveCount(1);

  await page.goto("/messages");
  const mine = page.getByTestId("inbox-preview").filter({ hasText: text });
  await expect(mine).toHaveText('' + ka.msg_you_prefix + ' ' + text);

  // alice, the other side of the same chat, sees bob's words without the prefix.
  const other = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const alice = await other.newPage();
  await signInAs(alice, "alice");
  await alice.goto("/messages");
  const theirs = alice.getByTestId("inbox-preview").filter({ hasText: text });
  await expect(theirs).toHaveText(text);
  await other.close();
});

// P24/P25/P26: like a marketplace inbox. Each inbox row shows the item's
// photo and, when it is sold or gone, a status chip; the chat shows the item
// at the top (photo, title, price, status), which opens the item; the seller
// can mark it sold there; your last message says "Sent" or "Read".
// Test data: bob (buyer) and alice (seller) talk about listing 1 (sale only).
const withListingState = (state, extra = {}) => async (route) => {
  const res = await route.fetch();
  const list = await res.json();
  await route.fulfill({ response: res, json: list.map((c) => (c.listing_id === 1 ? { ...c, listing_state: state, ...extra } : c)) });
};

test("inbox: each chat shows its item's photo; a sold item gets a Sold chip (P24)", async ({ page }) => {
  await page.goto("/messages");
  const row = page.getByRole("link").filter({ hasText: "alice" }).first();
  await expect(row.getByTestId("inbox-item-photo")).toBeVisible();
  await expect(row.getByTestId("inbox-item-state")).toHaveCount(0);

  await page.route(/\/api\/messages\/conversations$/, withListingState("sold"));
  await page.reload();
  await expect(page.getByRole("link").filter({ hasText: "alice" }).first().getByTestId("inbox-item-state")).toHaveText(ka.soldLabel);
});

test("chat: the item is shown at the top and opens the item page; the buyer gets no seller buttons (P25)", async ({ page }) => {
  await page.goto("/messages");
  await page.getByText("alice", { exact: true }).first().click();
  await expect(page).toHaveURL(/\/chat\/\d+$/);
  const strip = page.getByTestId("chat-item-strip");
  await expect(strip).toBeVisible();
  await expect(strip.getByTestId("chat-item-photo")).toBeVisible();
  await expect(strip).toContainText("250");
  await expect(strip.getByRole("button", { name: ka.markAsSold })).toHaveCount(0);
  await strip.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/item\/1$/);
});

test("chat: an item that is gone shows no photo or price and no link (P25)", async ({ page }) => {
  await page.route(/\/api\/messages\/conversations$/, withListingState("unavailable", { listing_image: null, listing_price: null, listing_rent_price: null }));
  await page.goto("/messages");
  await page.getByText("alice", { exact: true }).first().click();
  const strip = page.getByTestId("chat-item-strip");
  await expect(strip.getByTestId("chat-item-state")).toHaveText(ka.listing_unavailable_short);
  await expect(strip.getByTestId("chat-item-photo")).toHaveCount(0);
  await expect(strip.getByRole("link")).toHaveCount(0);
});

test("chat: the seller can mark the item sold from the chat (P25)", async ({ browser }, testInfo) => {
  const ctx = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const alice = await ctx.newPage();
  await signInAs(alice, "alice");
  // Answer the sale without changing the shared test data.
  let marked = 0;
  await alice.route(/\/api\/listings\/1\/sold$/, (route) => { marked++; return route.fulfill({ json: { success: true, status: "sold" } }); });
  await alice.goto("/messages");
  await alice.getByText("bob", { exact: true }).first().click();
  const strip = alice.getByTestId("chat-item-strip");
  // The long Georgian button must not squeeze the item title to a few letters.
  await alice.setViewportSize({ width: 360, height: 780 });
  const title = await strip.locator("p").first().boundingBox();
  expect(title.width, "the item title keeps room next to the seller's button").toBeGreaterThanOrEqual(150);
  await strip.getByRole("button", { name: ka.markAsSold }).click();
  await expect(strip.getByTestId("chat-item-state")).toHaveText(ka.soldLabel);
  await expect(strip.getByRole("button", { name: ka.markAsSold })).toHaveCount(0);
  expect(marked, "asked the server once").toBe(1);
  await ctx.close();
});

test("chat: your last message says Sent, then Read once the other person opens the chat (P26)", async ({ page, browser }, testInfo) => {
  const text = "read " + testInfo.project.name + " " + Date.now();
  await page.goto("/messages");
  await page.getByText("alice", { exact: true }).first().click();
  await expect(page).toHaveURL(/\/chat\/\d+$/);
  const chatUrl = page.url();
  await page.getByPlaceholder(ka.typeMessage).fill(text);
  await page.getByRole("button", { name: ka.a11y_send }).click();
  const state = page.getByTestId("chat-read-state");
  await expect(state).toHaveCount(1);
  await expect(state).toContainText(ka.msg_sent);

  const ctx = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const alice = await ctx.newPage();
  await signInAs(alice, "alice");
  await alice.goto(new URL(chatUrl).pathname);
  await expect(alice.getByTestId("chat-messages").getByText(text, { exact: true })).toBeVisible();
  await ctx.close();

  // bob's open chat refreshes every few seconds.
  await expect(state).toContainText(ka.msg_read, { timeout: 15_000 });
});

// P27: on computers the inbox and the chat were separate pages in a narrow
// middle column, so switching chats meant going back each time. Now (1024 px
// and wider) the chats sit in a sidebar on the left and the open chat on the
// right, like a desktop messenger. /messages opens no chat by itself (opening
// one marks its messages read). Tablets and phones keep separate pages.
test("computer: chats in a sidebar on the left, the open chat on the right; switching keeps the sidebar (P27)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/messages");
  // A second chat (bob asks carol about listing 5), so there is one to switch to.
  const tok = await page.evaluate(() => localStorage.getItem("kosmeo_token"));
  const started = await page.request.post("/api/messages/conversations", {
    headers: { Authorization: `Bearer ${tok}` }, data: { listing_id: 5, body: "Are the boots still for sale?" },
  });
  expect(started.ok(), await started.text()).toBe(true);
  await page.reload();

  const sidebar = page.getByTestId("messenger-sidebar");
  await expect(sidebar).toBeVisible();
  await expect(page.getByTestId("messenger-empty"), "no chat opens by itself").toBeVisible();
  await expect(page).toHaveURL(/\/messages$/);

  await sidebar.getByRole("link").filter({ hasText: "alice" }).first().click();
  await expect(page).toHaveURL(/\/chat\/\d+$/);
  const chat = page.getByTestId("chat-messages");
  await expect(chat).toBeVisible();
  const s = await sidebar.boundingBox(), c = await chat.boundingBox();
  expect(s.x + s.width, "the sidebar is left of the chat").toBeLessThanOrEqual(c.x + 1);
  expect(c.width, "the chat uses the room next to the sidebar").toBeGreaterThan(600);
  await expect(sidebar.getByRole("link").filter({ hasText: "alice" }).first()).toHaveAttribute("aria-current", "page");

  // Switch: the sidebar stays (same element), the chat changes.
  await sidebar.evaluate((el) => { el.dataset.kept = "yes"; });
  await sidebar.getByRole("link").filter({ hasText: "carol" }).first().click();
  await expect(page.getByTestId("chat-item-strip")).toContainText("Sailor Moon boots");
  await expect(sidebar.getByRole("link").filter({ hasText: "carol" }).first()).toHaveAttribute("aria-current", "page");
  await expect(sidebar, "the sidebar was not rebuilt").toHaveAttribute("data-kept", "yes");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing scrolls sideways").toBe(true);
});

test("tablets and phones keep the inbox and the chat as separate pages (P27)", async ({ page }) => {
  for (const [width, height] of [[820, 1000], [360, 780]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/messages");
    await expect(page.getByTestId("inbox-preview").first()).toBeVisible();
    await expect(page.getByTestId("messenger-sidebar"), `${width} px: no sidebar`).toHaveCount(0);
    await page.goto("/chat/1");
    await expect(page.getByTestId("chat-item-strip")).toBeVisible();
    await expect(page.getByTestId("messenger-sidebar"), `${width} px: no sidebar in the chat`).toHaveCount(0);
  }
});
