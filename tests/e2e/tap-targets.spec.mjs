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

// N7 / polish #14b: in a chat, the safety notice's close button was 13×13 px
// and the button that removes an attached photo 20×20 px. Both now meet the
// 24 px minimum; the look stays the same. No skip: the window is set to a
// phone size here, so both projects check it.
test("chat: the safety notice's close button and the photo remove button can be tapped (N7)", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signInAs(page, "bob");
  await page.goto("/messages");
  await page.getByText("alice", { exact: true }).first().click();
  await expect(page).toHaveURL(/\/chat\/\d+$/);
  // Typing a link raises the notice (nothing is sent).
  await page.getByPlaceholder(ka.typeMessage).fill("https://example.com");
  await expect(page.getByText(ka.chatWarn_link)).toBeVisible();
  const close = page.getByRole("button", { name: ka.dismiss, exact: true });
  await expectTappable(close, "notice close button");
  await close.click();
  await expect(page.getByText(ka.chatWarn_link)).toBeHidden();
  await page.getByPlaceholder(ka.typeMessage).fill("");

  // Attach a photo (a 1×1 PNG) without sending it, then remove it.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.locator('input[type="file"]').first().setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: png });
  const remove = page.getByRole("button", { name: ka.removeImageAttachment, exact: true });
  await expectTappable(remove, "photo remove button");
  await remove.click();
  await expect(remove).toHaveCount(0);
});
