// Profile, settings and the admin panel.
import { test, expect, ka, signInAs, allowConsoleErrors } from "./helpers.mjs";
import { TEST_ACCOUNTS, TEST_LISTINGS, ADMIN_GATE_PATH } from "../../scripts/test-site-data.mjs";
import { translateServerMessage } from "../../src/lib/serverMessages.js";
import fs from "node:fs";
import { TOKENS_FILE } from "./paths.mjs";

test.describe("profile (alice)", () => {
  test.beforeEach(async ({ page }) => { await signInAs(page, "alice"); });

  test("My listings opens from its row; + New goes to Sell; no button inside a button (SW5)", async ({ page }) => {
    await page.goto("/profile");
    await expect(page.getByRole("heading", { name: /@alice/ })).toBeVisible();
    expect(await page.locator("button button").count(), "no nested buttons").toBe(0);

    const toggle = page.getByRole("button", { name: ka.myListings });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText(TEST_LISTINGS[0][1]).first()).toBeVisible();

    await page.getByRole("button", { name: ka.pr_new_listing }).click();
    await expect(page).toHaveURL(/\/sell$/);
  });

  test("settings shows the account's email", async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByText(TEST_ACCOUNTS.alice.email)).toBeVisible();
  });

  test("settings: the profile Save button still saves (bio)", async ({ page }, testInfo) => {
    const bio = `Bio saved from ${testInfo.project.name} ${Date.now()}`;
    await page.goto("/settings");
    await page.locator("textarea").first().fill(bio);
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/auth/me") && r.request().method() === "PATCH");
    await page.getByRole("button", { name: ka.saveChanges }).click();
    expect((await saved).status()).toBe(200);
    await page.goto("/profile");
    await expect(page.getByText(bio)).toBeVisible();
  });

  test("the admin panel is closed to members", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(new RegExp(`${ADMIN_GATE_PATH}$`));
  });
});

// B1 (bug list 1 Dec 2026): the password form sat inside the profile form, so
// "Save password" only reloaded the page. Desktop only: it changes erin's
// password, which ends her saved test sign-in.
test.describe("change password in Settings (erin)", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "changes the password once; not size-dependent");
    await signInAs(page, "erin");
  });

  test("a wrong current password shows an error; the right one changes it (B1)", async ({ page, request }) => {
    allowConsoleErrors(page, /status of 400/); // the wrong password is refused on purpose
    const pw = TEST_ACCOUNTS.erin.password;
    const next = `${pw}-changed`;
    await page.goto("/settings");
    await page.getByTestId("btn-change-password").click();
    const fields = page.locator('input[type="password"]');
    await fields.nth(0).fill("not-the-password");
    await fields.nth(1).fill(next);
    await fields.nth(2).fill(next);
    await page.getByRole("button", { name: ka.sec_save_pw }).click();
    // The server's Georgian answer is shown and the page did not reload.
    await expect(page.getByRole("alert")).toHaveText(translateServerMessage("Your current password is not right.", "ka"));
    await expect(page).toHaveURL(/\/settings$/);

    await fields.nth(0).fill(pw);
    const changed = page.waitForResponse((r) => r.url().endsWith("/api/auth/change-password"));
    await page.getByRole("button", { name: ka.sec_save_pw }).click();
    expect((await changed).status()).toBe(200);
    await expect(page.getByText(ka.sec_pw_changed)).toBeVisible();
    // This device keeps a working session…
    await page.goto("/profile");
    await expect(page.getByRole("heading", { name: /@erin/ })).toBeVisible();

    // …and the password really changed. Put it back with the new session.
    const fresh = await page.evaluate(() => localStorage.getItem("kosmeo_token"));
    const back = await request.post("/api/auth/change-password", {
      headers: { Authorization: `Bearer ${fresh}` },
      data: { current_password: next, new_password: pw },
    });
    expect(back.status(), "the new password is the current one").toBe(200);
    // Changing the password ended erin's saved test sign-in. Save the new
    // one, so later tests and repeat runs (--repeat-each, the weekly flaky
    // check) start signed in, as the first run did.
    const tokens = JSON.parse(fs.readFileSync(TOKENS_FILE, "utf8"));
    tokens.erin = (await back.json()).token;
    expect(tokens.erin, "change-password returns this device's new session").toBeTruthy();
    fs.writeFileSync(TOKENS_FILE, JSON.stringify(tokens));
  });
});

test.describe("admin (owner)", () => {
  test.beforeEach(async ({ page }) => { await signInAs(page, "owner"); });

  test("dashboard opens and the members tab lists the test members", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveTitle(`${ka.adminPanel} — Cosmeo`);
    await page.getByTestId("admin-tab-users").click();
    await expect(page.getByText("@alice").first()).toBeVisible();
    await expect(page.getByText("@bob").first()).toBeVisible();
  });
});
