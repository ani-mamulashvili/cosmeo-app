// Notifications bell and blocking a member (Phase 2, P2.2 items 7 and 8),
// clicked through the real pages, on desktop AND on a 360 px phone.
//   J8  notifications bell (erin, the spare account): the unread badge counts,
//       a notification opens what it links to and becomes read, a link to a
//       listing that is gone says so instead, dismissing removes it for good,
//       "mark all read" clears the badge; the open list fits on the screen.
//   J9  block a member: carol blocks alice from alice's page → alice's
//       listings are hidden from carol → alice's message to carol is refused
//       with the Georgian message → carol unblocks alice in Settings → alice's
//       listings are back.
// Notifications are added with local SQL (what creates them is covered by the
// Worker suites and journeys J1, J5); the test only changes erin's own data
// and carol's block, and puts both back.
import { test, expect, ka, signInAs, token, localSql, allowConsoleErrors } from "./helpers.mjs";
import { translateServerMessage } from "../../src/lib/serverMessages.js";

const auth = (who) => ({ headers: { Authorization: `Bearer ${token(who)}` } });
const visible = (page, testId) => page.locator(`[data-testid="${testId}"]:visible`);
const cards = (page) => page.locator('[data-testid^="listing-card-"]');

test.afterAll(async ({ playwright }, testInfo) => {
  const request = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL });
  try {
    const alice = await (await request.get("/api/auth/me", auth("alice"))).json();
    await request.delete(`/api/blocks/${alice.id}`, auth("carol"));
    localSql("DELETE FROM notifications WHERE user_id = (SELECT id FROM users WHERE username = 'erin')");
  } finally {
    await request.dispose();
  }
});

test("J8 notifications bell: unread badge, open a linked notification, gone link, dismiss, mark all read", async ({ page, request }, testInfo) => {
  test.setTimeout(90_000); // four local SQL calls, each starts wrangler
  const tag = `${testInfo.project.name}-${Date.now()}`;
  const erin = "(SELECT id FROM users WHERE username = 'erin')";
  localSql(`DELETE FROM notifications WHERE user_id = ${erin}`);
  const add = (type, text, link) => localSql(
    `INSERT INTO notifications (user_id, type, message_en, message_ka, link, created_at) VALUES (${erin}, '${type}', '${text} en', '${text}', ${link ? `'${link}'` : "NULL"}, strftime('%Y-%m-%dT%H:%M:%fZ','now')) RETURNING id`)[0].id;
  const linked = add("new_listing", `ახალი განცხადება ${tag}`, "/item/1");
  const plain = add("warning", `გაფრთხილება ${tag}`, null);
  const gone = add("new_listing", `წაშლილი ${tag}`, "/item/999999");
  const notes = async () => (await (await request.get("/api/notifications", auth("erin"))).json());

  await signInAs(page, "erin");
  await page.goto("/events");
  await expect(visible(page, "badge-unread-count")).toHaveText("3");
  await visible(page, "button-notification-bell").click();
  const list = visible(page, "dropdown-notifications");
  await expect(list).toBeVisible();
  for (const id of [linked, plain, gone]) await expect(list.getByTestId(`notification-item-${id}`)).toBeVisible();

  // Measure only once the opening animation has settled (it starts at 97 %
  // size, which would make the list look narrower than it is).
  await expect.poll(async () => {
    const [b, w] = [await list.boundingBox(), await list.evaluate((el) => el.offsetWidth)];
    return Math.abs(b.width - w) < 0.5;
  }, { message: "the list finishes opening" }).toBe(true);

  // It unfolds from its top-right corner, like the member menu (bug N20: the
  // on-screen shift's style replaced the animation's, so it opened from its
  // centre, without perspective).
  const [originText, listWidth] = await list.evaluate((el) => [getComputedStyle(el).transformOrigin, el.getBoundingClientRect().width]);
  const [ox, oy] = originText.split(" ").map(parseFloat);
  expect(Math.abs(ox - listWidth) < 1 && Math.abs(oy) < 1, `the list unfolds from its top-right corner (transform-origin ${originText}, width ${listWidth})`).toBe(true);

  // The open list is fully on the screen (phones are 360 px wide).
  const box = await list.boundingBox();
  const width = page.viewportSize().width;
  expect(box.x, "the list starts on the screen").toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, "the list ends on the screen").toBeLessThanOrEqual(width + 0.5);

  // Each row's time ("ახლა", "5 წთ წინ") is not covered by its dismiss button
  // (bug N16: the × always covered it on phones, and on hover on computers).
  // Found by its test id, so a slow run where a row is already a minute old
  // ("1 წთ წინ") still checks the same thing.
  for (const id of [linked, plain, gone]) {
    const row = list.getByTestId(`notification-item-${id}`);
    const time = await row.getByTestId("notification-time").boundingBox();
    const x = await row.getByRole("button", { name: ka.dismiss_notification }).boundingBox();
    const overlaps = time.x < x.x + x.width && x.x < time.x + time.width && time.y < x.y + x.height && x.y < time.y + time.height;
    expect(overlaps, `notification ${id}: the time is not under the × button`).toBe(false);
  }

  // A link to a listing that is gone says so.
  await expect(list.getByTestId(`notification-item-${gone}`)).toContainText(ka.notif_link_gone);

  // Opening a linked notification goes there and marks it read.
  await list.getByTestId(`notification-item-${linked}`).getByText(`ახალი განცხადება ${tag}`).click();
  await expect(page).toHaveURL(/\/item\/1$/);
  await expect.poll(async () => (await notes()).find((n) => n.id === linked)?.is_read).toBe(true);
  await page.goto("/events");
  await expect(visible(page, "badge-unread-count")).toHaveText("2");

  // Dismissing removes it, also after a reload.
  await visible(page, "button-notification-bell").click();
  await visible(page, "dropdown-notifications").getByTestId(`notification-item-${plain}`).getByRole("button", { name: ka.dismiss_notification }).click();
  await expect(visible(page, "dropdown-notifications").getByTestId(`notification-item-${plain}`)).toHaveCount(0);
  await expect.poll(async () => (await notes()).some((n) => n.id === plain)).toBe(false);
  await page.reload();
  await expect(visible(page, "badge-unread-count")).toHaveText("1");

  // Mark all read: the badge goes away and stays away.
  await visible(page, "button-notification-bell").click();
  await visible(page, "btn-mark-all-read").click();
  await expect(visible(page, "badge-unread-count")).toHaveCount(0);
  await expect.poll(async () => (await notes()).every((n) => n.is_read)).toBe(true);
  await page.reload();
  await expect(visible(page, "button-notification-bell")).toBeVisible();
  await expect(visible(page, "badge-unread-count")).toHaveCount(0);
});

test("J9 block a member: their listings are hidden, they can't message you; unblock in Settings", async ({ page, browser, request }) => {
  test.setTimeout(90_000);
  const alice = await (await request.get("/api/auth/me", auth("alice"))).json();
  await request.delete(`/api/blocks/${alice.id}`, auth("carol")); // start unblocked
  const other = await browser.newPage({ viewport: page.viewportSize() });
  try {
    // carol blocks alice from alice's member page.
    await signInAs(page, "carol");
    await page.goto("/u/alice");
    await expect(cards(page).first()).toBeVisible();
    await page.getByRole("button", { name: ka.member_menu }).click();
    await page.getByTestId("menu-block").click();
    await page.getByRole("alertdialog").getByRole("button", { name: ka.block_btn_label }).click();
    await expect(page.getByTestId("seller-blocked")).toBeVisible();
    await expect(cards(page), "a blocked member's listings are hidden on their page").toHaveCount(0);

    // alice's listings are hidden from carol in the catalog too.
    await page.goto("/browse");
    await page.getByTestId("input-browse-search").fill("wig");
    await expect(cards(page)).toHaveCount(0);

    // alice can't message carol: refused, with the Georgian message.
    allowConsoleErrors(other, /status of 403/);
    await signInAs(other, "alice");
    await other.goto("/item/5");
    await other.getByRole("button", { name: ka.messageSeller }).click();
    const text = `blocked hello ${Date.now()}`;
    await other.getByPlaceholder(ka.id_message_placeholder).fill(text);
    await other.getByRole("button", { name: ka.a11y_send }).click();
    await expect(other.getByText(translateServerMessage("You can't message this member.", "ka")).first()).toBeVisible();
    const inbox = await (await request.get("/api/messages/conversations", auth("carol"))).json();
    expect(JSON.stringify(inbox), "nothing reached carol").not.toContain(text);

    // carol unblocks alice in Settings. With nobody left blocked the whole
    // section goes away (by design: BlockedMembers.jsx shows nothing then).
    await page.goto("/settings");
    const blocked = page.getByTestId("blocked-members");
    await expect(blocked).toContainText("alice");
    await blocked.getByRole("button", { name: ka.unblock }).click();
    await expect(page.getByText(ka.unblock_done.replace("{{name}}", "alice"))).toBeVisible();
    await expect(blocked).toHaveCount(0);
    await page.goto("/browse");
    await page.getByTestId("input-browse-search").fill("wig");
    await expect(cards(page)).toHaveCount(1);
  } finally {
    await other.close();
    await request.delete(`/api/blocks/${alice.id}`, auth("carol"));
  }
});
