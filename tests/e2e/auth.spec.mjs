// Signing in and out through the real form. Desktop only: every real sign-in
// counts toward the site's limit of 10 per 15 minutes.
import { test, expect, ka, allowConsoleErrors, isPhone } from "./helpers.mjs";
import { translateServerMessage } from "../../src/lib/serverMessages.js";
import { TEST_ACCOUNTS } from "../../scripts/test-site-data.mjs";

test.beforeEach(({ page: _page }, testInfo) => {
  test.skip(isPhone(testInfo), "sign-in limit: real sign-ins run on desktop only");
});

test("a wrong password is refused with a Georgian message", async ({ page }) => {
  allowConsoleErrors(page, /status of 401/);
  await page.goto("/login");
  await page.getByTestId("input-login-email").fill(TEST_ACCOUNTS.carol.email);
  await page.getByTestId("input-login-password").fill("not-the-password");
  await page.getByTestId("btn-login-submit").click();
  await expect(page.getByText(translateServerMessage("Invalid email or password", "ka"))).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("sign in, see the profile, sign out", async ({ page }) => {
  await page.goto("/login");
  await page.getByTestId("input-login-email").fill(TEST_ACCOUNTS.carol.email);
  await page.getByTestId("input-login-password").fill(TEST_ACCOUNTS.carol.password);
  await page.getByTestId("btn-login-submit").click();
  await expect(page).toHaveURL(/\/home$/);

  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: /@carol/ })).toBeVisible();
  await page.getByRole("button", { name: ka.logout }).click();
  await expect(page).toHaveURL(/\/login$/);

  // Signed out for real: members-only pages are closed again.
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/$/);
});
