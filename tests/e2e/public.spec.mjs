// Pages a visitor sees without signing in.
import { test, expect, ka, allowConsoleErrors } from "./helpers.mjs";

test("landing page shows the waitlist in Georgian", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(ka.waitlistHeadline)).toBeVisible();
  await expect(page.getByPlaceholder(ka.waitlistEmailPlaceholder)).toBeVisible();
  await expect(page).toHaveTitle(/Cosmeo/);
});

test("members-only pages send a visitor back to the landing page", async ({ page }) => {
  // KNOWN OPEN ISSUE K1 (docs/REGRESSION_CHECKLIST.md): /home and /item/1
  // show for a moment and ask the API once (refused with 401, correctly)
  // before the redirect. Waiting for the owner's decision on the fix, so
  // those 401s are allowed here. Nothing is shown to the visitor.
  allowConsoleErrors(page, /status of 401/);
  for (const p of ["/home", "/messages", "/profile", "/item/1"]) {
    await page.goto(p);
    await expect(page, `${p} → /`).toHaveURL(/\/$/);
  }
});

test("sign-in page and terms page are open to visitors", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByTestId("input-login-email")).toBeVisible();
  await expect(page.getByTestId("input-login-password")).toBeVisible();
  await page.goto("/terms");
  await expect(page).toHaveTitle(`${ka.tos_pageTitle} — Cosmeo`);
});
