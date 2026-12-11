// Item page layout (owner's polish list, 11 Dec 2026).
//   P7  phones: the photo filled the first screen, so the "message the seller"
//       button sat about 110 px below it. Now the photo is shorter and the
//       price and button come right after the title, before the seller box.
//   P8  computers: a big empty area under the price card while the details sat
//       below everything. Now the details follow the card in the right column.
//   P18 computers: the photo was taller than the screen. Now it is square and
//       capped so photo and thumbnails fit on the first screen.
//   P17 prices show "12.50 ლ" for 12.5 (they were rounded to "13 ლ").
import { test, expect, ka, signInAs, isPhone } from "./helpers.mjs";

// Test data (scripts/test-site-data.mjs): 1 = alice's costume (sale only),
// 3 = bob's cloak (rent only), 4 = bob's sword (sale and rent).
const BUYER_VIEWS = [["bob", 1], ["alice", 3], ["alice", 4]];

for (const [who, id] of BUYER_VIEWS) {
  test(`phone: title, price and the message button fit on the first screen, before the seller box (P7), item ${id}`, async ({ page }, testInfo) => {
    test.skip(!isPhone(testInfo), "phone layout");
    await signInAs(page, who);
    await page.goto(`/item/${id}`);
    const button = page.getByRole("button", { name: ka.messageSeller });
    await expect(button).toBeVisible();
    const height = page.viewportSize().height;
    expect(await page.evaluate(() => window.scrollY), "nothing scrolled").toBe(0);
    for (const [what, locator] of [["title", page.locator("h1")], ["price", page.getByTestId("item-price")], ["button", button]]) {
      const box = await locator.boundingBox();
      expect(box, what).not.toBeNull();
      expect(Math.round(box.y + box.height), `${what}: bottom edge on the first screen`).toBeLessThanOrEqual(height);
    }
    // Price and button come before the seller box.
    const buttonBox = await button.boundingBox();
    const sellerBox = await page.getByTestId("seller-link").boundingBox();
    expect(buttonBox.y, "button above the seller box").toBeLessThan(sellerBox.y);
  });
}

test("computer: the details follow the price card in the right column (P8)", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "desktop layout");
  await signInAs(page, "bob");
  await page.goto("/item/1");
  const card = page.getByTestId("item-card");
  const details = page.getByTestId("listing-details");
  await expect(details).toBeVisible();
  const c = await card.boundingBox();
  const d = await details.boundingBox();
  const photo = await page.getByTestId("item-gallery").boundingBox();
  expect(Math.abs(d.x - c.x), "details start where the card starts").toBeLessThanOrEqual(2);
  expect(d.x, "details are right of the photo").toBeGreaterThan(photo.x + photo.width);
  const gap = d.y - (c.y + c.height);
  expect(gap, "details right under the card").toBeGreaterThanOrEqual(0);
  expect(gap, "details right under the card").toBeLessThanOrEqual(40);
});

// P18: on a 1280x800 screen the 4:5 photo was 593x741 px and, with its
// thumbnails, ended at 969 px, so it never fitted on the screen. Now it is
// square and capped by the screen height: photo and thumbnails fit on the
// first screen, also on a short laptop window. The layout depends only on the
// window size, so both projects run it at computer sizes (no skip needed).
test("computer-size windows: the photo and its thumbnails fit on the first screen (P18)", async ({ page }) => {
  await signInAs(page, "alice");
  for (const [width, height] of [[1280, 800], [1366, 650]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/item/4"); // bob's sword: several photos, so thumbnails show
    await expect(page.getByTestId("item-photo")).toBeVisible();
    expect(await page.evaluate(() => window.scrollY), `${width}x${height}: nothing scrolled`).toBe(0);
    const g = await page.getByTestId("item-gallery").boundingBox();
    expect(Math.round(g.y + g.height), `${width}x${height}: gallery bottom on the first screen`).toBeLessThanOrEqual(height);
    const p = await page.getByTestId("item-photo").boundingBox();
    expect(p.height, `${width}x${height}: photo is not taller than it is wide`).toBeLessThanOrEqual(p.width + 1);
    expect(p.height, `${width}x${height}: photo is still a real size`).toBeGreaterThanOrEqual(300);
  }
});

// P20: the main photo was cropped to fill its frame (4:3 on phones, square
// on computers), so a tall costume photo lost the head or the shoes. Now the
// whole photo shows, on a soft blurred copy of itself that fills the frame.
test("item page: the main photo shows whole, on a blurred fill (P20)", async ({ page }) => {
  await signInAs(page, "alice");
  await page.goto("/item/4");
  const frame = page.getByTestId("item-photo");
  await expect(frame).toBeVisible();
  const photo = frame.getByTestId("item-photo-main");
  await expect(photo).toBeVisible();
  expect(await photo.evaluate((el) => getComputedStyle(el).objectFit), "whole photo, not cropped").toBe("contain");
  const fill = frame.getByTestId("item-photo-fill");
  await expect(fill).toHaveAttribute("aria-hidden", "true");
  expect(await fill.evaluate((el) => getComputedStyle(el).filter), "the fill is blurred").toContain("blur");
});

test("a price of 12.5 lari shows as 12.50, not rounded to 13 (P17)", async ({ page }) => {
  await signInAs(page, "bob");
  // Show listing 1 with a decimal price without changing the test data.
  await page.route(/\/api\/listings\/1$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({ response: res, json: { ...body, price: 12.5 } });
  });
  await page.goto("/item/1");
  await expect(page.getByTestId("item-price")).toContainText("12.50");
  await expect(page.getByTestId("item-price")).not.toContainText("13");
});

test("sell form: a price with 3 decimals is refused with a clear message (P17)", async ({ page }) => {
  await signInAs(page, "alice");
  let saved = false;
  await page.route(/\/api\/listings\/1$/, async (route) => {
    if (route.request().method() === "PATCH") saved = true;
    await route.continue();
  });
  await page.goto("/sell/1");
  await page.getByRole("button", { name: ka.nextDetails }).click();
  await page.getByRole("button", { name: ka.nextSetPrice }).click();
  await expect(page.getByRole("heading", { name: ka.setYourPrice })).toBeVisible();
  await page.locator('input[type="number"]').first().fill("12.555");
  await page.getByRole("button", { name: ka.sl_save_changes }).click();
  await expect(page.getByText(ka.sl_err_price_decimals).first()).toBeVisible();
  expect(saved, "nothing sent to the server").toBe(false);
});
