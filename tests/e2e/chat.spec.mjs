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
  await expect(page.getByText(TEST_CHAT[1], { exact: true })).toBeVisible();

  const text = `page ${testInfo.project.name} ${Date.now()}`;
  await page.getByPlaceholder(ka.typeMessage).fill(text);
  await page.getByRole("button", { name: ka.a11y_send }).click();
  await expect(page.getByText(text, { exact: true })).toHaveCount(1);
  // Wait past the 5-second refresh: still exactly once.
  await page.waitForTimeout(6000);
  await expect(page.getByText(text, { exact: true })).toHaveCount(1);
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
