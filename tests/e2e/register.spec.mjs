// The sign-up page (owner request, 6 Dec 2026: "too much text"). It keeps one
// heading (no "join" pill, no second "join" line) and a short age checkbox,
// and the form must work exactly as before: the age box is still required
// and a full sign-up still reaches the "check your inbox" screen.
import { test, expect, ka } from "./helpers.mjs";
import { TEST_INVITE } from "../../scripts/test-site-data.mjs";

const SHORT_AGE_KA = "ვარ 16 წლის ან უფროსი (16–17 წლის — მშობლის ან მეურვის ნებართვით).";

// Sign-up opens only through an invite link.
async function openSignUp(page) {
  await page.goto(`/invite/${TEST_INVITE}`);
  await page.waitForURL(/\/register/);
  await expect(page.getByTestId("input-register-username")).toBeVisible();
}

test("sign-up page: one heading, short age text, everything needed still there", async ({ page }) => {
  await openSignUp(page);
  await expect(page.getByRole("heading", { name: ka.authTitle })).toBeVisible();
  // The removed "join" pill and second line (their texts were deleted too).
  await expect(page.getByText("შემოუერთდი Cosmeo-ს", { exact: true })).toHaveCount(0);
  await expect(page.getByText("შემოუერთდი ქართულ ქოსფლეის საზოგადოებას", { exact: true })).toHaveCount(0);
  // The age box: short text, same meaning; the full rule stays in the Terms.
  expect(ka.ageConfirmCheckbox).toBe(SHORT_AGE_KA);
  await expect(page.getByRole("checkbox", { name: SHORT_AGE_KA })).toBeVisible();
  // Kept on purpose (owner): labels, hints, the safety link, the consent line, sign in.
  for (const id of ["reg-username", "reg-email", "reg-password"]) await expect(page.locator(`label[for="${id}"]`)).toBeVisible();
  await expect(page.getByPlaceholder(ka.usernamePlaceholder)).toBeVisible();
  await expect(page.getByRole("link", { name: ka.readSafetyGuide })).toHaveAttribute("href", "/terms");
  await expect(page.getByRole("link", { name: ka.termsNoticeLinkText })).toHaveAttribute("href", "/terms");
  await expect(page.getByRole("link", { name: ka.signInLink })).toHaveAttribute("href", "/login");
});

test("sign-up form: the age box is required, then a full sign-up reaches the inbox screen", async ({ page }, testInfo) => {
  await openSignUp(page);
  const id = `e2e${testInfo.project.name[0]}${Date.now() % 1e7}`; // 2–15 letters/numbers
  await page.getByTestId("input-register-username").fill(id);
  await page.getByTestId("input-register-email").fill(`${id}@test.local`);
  await page.getByTestId("input-register-password").fill("a-long-test-password");

  await page.getByTestId("btn-register-submit").click();
  await expect(page.getByText(ka.ageConfirmRequired)).toBeVisible();

  await page.getByRole("checkbox", { name: ka.ageConfirmCheckbox }).check();
  await page.getByTestId("btn-register-submit").click();
  await expect(page.getByText(ka.checkInbox)).toBeVisible();
  await expect(page.getByText(`${id}@test.local`)).toBeVisible();
});
