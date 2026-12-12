// Buttons that show only an icon must still have a name for screen readers
// (B7, docs/BUG_LIST_2026-12-01.md). Before the fix these six said only
// "button": the phone bar's + (Sell), the catalog filter button, the back
// buttons on Terms and Settings, the photo × in the sell form, and the
// for sale / for rent switches (which also had no on/off state).
import { test, expect, ka, signInAs, isPhone } from "./helpers.mjs";

test.beforeEach(async ({ page }) => { await signInAs(page, "alice"); });

test("phone bar Sell, catalog filter and back buttons have names (B7)", async ({ page }, testInfo) => {
  if (isPhone(testInfo)) {
    // The bottom bar exists only on phones.
    await page.goto("/home");
    await expect(page.getByTestId("nav-sell")).toHaveAccessibleName(ka.sell);
  }
  await page.goto("/browse");
  const filter = page.getByTestId("btn-filters");
  await expect(filter).toHaveAccessibleName(ka.filterTitle);
  await expect(filter).toHaveAttribute("aria-expanded", "false");

  await page.goto("/terms");
  await expect(page.getByRole("button", { name: ka.goBack, exact: true })).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: ka.goBack, exact: true })).toBeVisible();
});

test("sell form: photo remove buttons and the sale/rent switches have names and state (B7)", async ({ page }) => {
  // Editing alice's listing 1 (nothing is saved: the test never publishes).
  await page.goto("/sell/1");
  await expect(page.getByRole("button", { name: ka.removeImageAttachment }).first()).toBeVisible();

  await page.getByRole("button", { name: ka.nextDetails }).click();
  await page.getByRole("button", { name: ka.nextSetPrice }).click();
  const sale = page.getByRole("switch", { name: ka.forSale });
  const rent = page.getByRole("switch", { name: ka.forRent });
  await expect(sale).toHaveAttribute("aria-checked", "true"); // listing 1 is for sale
  await expect(rent).toHaveAttribute("aria-checked", "false");
  await rent.click();
  await expect(rent).toHaveAttribute("aria-checked", "true");
});
