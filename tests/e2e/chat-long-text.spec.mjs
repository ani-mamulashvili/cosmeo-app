// N4 (docs/BUG_LIST_2026-12-06.md): a message with a long link (or any very
// long word) ran off the screen: the start of the message was cut off and the
// conversation scrolled sideways. Messages must wrap inside their bubble on
// the chat page, in the item page's quick chat, and in the inbox preview.
import { test, expect, ka, signInAs } from "./helpers.mjs";

const LINK = "https://www.instagram.com/p/C9xYz_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/?utm_source=ig_web_copy_link&igsh=MzRlODBiNWFlZA==";
const WORD = "x".repeat(300);

// The element is fully inside the window, left to right.
async function expectInside(page, locator, what) {
  await expect(locator, what).toBeVisible();
  const box = await locator.boundingBox();
  const width = page.viewportSize().width;
  expect.soft(Math.round(box.x), `${what}: left edge on screen`).toBeGreaterThanOrEqual(0);
  expect.soft(Math.round(box.x + box.width), `${what}: right edge on screen`).toBeLessThanOrEqual(width);
}

// Nothing on the page can be scrolled sideways (apart from the filter-chip rows).
async function expectNoSidewaysScroll(page, where) {
  const wide = await page.evaluate(() => [...document.querySelectorAll("*")]
    .filter((el) => {
      const s = getComputedStyle(el);
      const scrolls = el === document.scrollingElement || /auto|scroll/.test(s.overflowX);
      return scrolls && el.scrollWidth > el.clientWidth + 1 && !el.classList.contains("no-scrollbar");
    })
    .map((el) => `${el.tagName.toLowerCase()} ${el.clientWidth}→${el.scrollWidth}`));
  expect.soft(wide, `${where}: no sideways scrolling`).toEqual([]);
}

test.beforeEach(async ({ page }) => { await signInAs(page, "bob"); });

test("chat page and inbox: a long link and a very long word stay inside the screen (N4)", async ({ page }, testInfo) => {
  const tag = `${testInfo.project.name}${Date.now() % 1e6}`;
  const link = `${LINK}&n=${tag}`;
  const word = `${WORD}${tag}`;
  await page.goto("/messages");
  await page.getByText("alice", { exact: true }).first().click();
  await expect(page).toHaveURL(/\/chat\/\d+$/);
  for (const text of [link, word]) {
    await page.getByPlaceholder(ka.typeMessage).fill(text);
    await page.getByRole("button", { name: ka.a11y_send }).click();
    // The bubble in the chat (on computers the sidebar shows the same text, P27).
    await expectInside(page, page.getByTestId("chat-messages").getByText(text, { exact: true }), `chat bubble (${text.slice(0, 12)}…)`);
  }
  await expectNoSidewaysScroll(page, "chat page");

  // The inbox shows the long word as the last message.
  await page.goto("/messages");
  const preview = page.getByText(word, { exact: true });
  await expectInside(page, preview, "inbox preview");
  await expectNoSidewaysScroll(page, "inbox");
});

test("quick chat on the item page: a long link stays inside the screen (N4)", async ({ page }, testInfo) => {
  const link = `${LINK}&q=${testInfo.project.name}${Date.now() % 1e6}`;
  await page.goto("/item/1");
  await page.getByRole("button", { name: ka.messageSeller }).click();
  await page.getByPlaceholder(ka.id_message_placeholder).fill(link);
  await page.getByRole("button", { name: ka.a11y_send }).click();
  await expectInside(page, page.getByText(link, { exact: true }), "quick chat bubble");
  await expectNoSidewaysScroll(page, "quick chat");
  await page.getByRole("button", { name: ka.dismiss }).click();
});
