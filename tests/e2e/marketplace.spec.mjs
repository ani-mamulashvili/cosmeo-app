// Catalog, item page and wishlist (signed in as carol, who only reads here).
import { test, expect, ka, signInAs } from "./helpers.mjs";
import { TEST_LISTINGS } from "../../scripts/test-site-data.mjs";

test.beforeEach(async ({ page }) => { await signInAs(page, "carol"); });

test("home banner: tagline and search, the big title only for screen readers (owner decision)", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "phone", "the banner is shown on computers only");
  await page.goto("/home");
  await expect(page.getByText(ka.heroTagline)).toBeVisible();
  // Kept as the page's main heading for screen readers, but takes no room.
  const title = page.getByRole("heading", { level: 1, name: ka.heroHeadline });
  await expect(title).toHaveCount(1);
  const box = await title.boundingBox();
  expect(box.height, "the big title is not shown").toBeLessThanOrEqual(1);
});

test("catalog lists every test listing; filters and search work", async ({ page }) => {
  await page.goto("/browse");
  const cards = page.locator('[data-testid^="listing-card-"]');
  await expect(cards).toHaveCount(TEST_LISTINGS.length);

  await page.getByTestId("filter-rentals").click();
  const rentals = TEST_LISTINGS.filter((l) => l[4] != null).length;
  await expect(cards).toHaveCount(rentals);

  await page.getByTestId("filter-all").click();
  await page.getByTestId("input-browse-search").fill("wig");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Silver long wig");
});

test("item page: title, seller, Georgian photo labels (SW9)", async ({ page }) => {
  const [, title] = TEST_LISTINGS[1];
  await page.goto("/item/2");
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page).toHaveTitle(`${title} — Cosmeo`);
  await expect(page.getByTestId("seller-link")).toContainText("alice");
  const label = ka.gallery_photo_n.replace("{{title}}", title).replace("{{n}}", "1");
  await expect(page.getByRole("button", { name: label })).toHaveAttribute("aria-pressed", "true");
});

test("heart an item: it appears in the wishlist; the toast stays on screen (SW2)", async ({ page }) => {
  await page.goto("/item/1");
  const heart = page.getByTestId("btn-like-item");
  await expect(heart).toHaveAttribute("aria-pressed", /true|false/);
  // Start from "not saved" even if an earlier failed run left it saved.
  if ((await heart.getAttribute("aria-pressed")) === "true") {
    await heart.click();
    await expect(heart).toHaveAttribute("aria-pressed", "false");
    await page.reload();
  }
  await heart.click();
  await expect(heart).toHaveAttribute("aria-pressed", "true");

  // The toast card is fully inside the screen, also on a phone.
  const toast = page.getByText(ka.id_saved, { exact: true }).locator("..");
  await expect(toast).toBeVisible();
  const box = await toast.boundingBox();
  const width = page.viewportSize().width;
  expect(box.x, "toast starts inside the screen").toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, "toast ends inside the screen").toBeLessThanOrEqual(width);

  await page.goto("/wishlist");
  await expect(page).toHaveTitle(`${ka.wl_title} — Cosmeo`); // SW6
  await expect(page.getByText(TEST_LISTINGS[0][1])).toBeVisible();

  // Put things back so the test can run again.
  await page.goto("/item/1");
  await page.getByTestId("btn-like-item").click();
  await expect(page.getByTestId("btn-like-item")).toHaveAttribute("aria-pressed", "false");
  await page.goto("/wishlist");
  await expect(page.getByText(ka.wl_empty_title)).toBeVisible();
});
