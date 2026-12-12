// Tap targets on a phone (B9, docs/BUG_LIST_2026-12-01.md): small controls
// must be at least 24×24 px to tap (WCAG 2.5.8). Before the fix the
// show-password eye was 16×16, the sign-up age checkbox 16×16, the catalog
// sort menu 20px tall and the Settings links 16–20px tall. The look stays
// the same: only the invisible tappable area grows.
import { test, expect, ka, signInAs, isPhone } from "./helpers.mjs";
import { TEST_INVITE } from "../../scripts/test-site-data.mjs";

const MIN = 24;

async function expectTappable(locator, what) {
  await expect(locator, what).toBeVisible();
  const box = await locator.boundingBox();
  expect.soft(Math.round(box.width), `${what}: width`).toBeGreaterThanOrEqual(MIN);
  expect.soft(Math.round(box.height), `${what}: height`).toBeGreaterThanOrEqual(MIN);
}

const phoneOnly = (testInfo) => test.skip(!isPhone(testInfo), "tap targets are a phone check");

test("visitor forms: show-password eye and age checkbox (B9)", async ({ page }, testInfo) => {
  phoneOnly(testInfo);
  await page.goto("/login");
  await expectTappable(page.locator("form button[aria-label]").first(), "sign-in eye");

  await page.goto("/secret-admin-gate");
  await expectTappable(page.locator("form button[aria-label]").first(), "admin sign-in eye");

  // Sign-up opens only through an invite link.
  await page.goto(`/invite/${TEST_INVITE}`);
  await page.waitForURL(/\/register/);
  await expectTappable(page.getByTestId("input-register-password").locator("xpath=..").locator("button[aria-label]"), "sign-up eye");
  await expectTappable(page.getByTestId("age-confirm-target"), "age checkbox");
  // The bigger area still ticks the box, and the box keeps its spoken name.
  await page.getByTestId("age-confirm-target").click();
  await expect(page.getByRole("checkbox", { name: ka.ageConfirmCheckbox })).toBeChecked();
});

test("member pages: catalog sort menu and Settings links (B9)", async ({ page }, testInfo) => {
  phoneOnly(testInfo);
  await signInAs(page, "alice");
  await page.goto("/browse");
  await expectTappable(page.getByTestId("browse-sort"), "catalog sort menu");

  await page.goto("/settings");
  await expectTappable(page.getByTestId("btn-change-password"), "change password");
  await expectTappable(page.getByTestId("btn-logout-all"), "sign out everywhere");
  await expectTappable(page.getByTestId("button-delete-account"), "delete account");
});
