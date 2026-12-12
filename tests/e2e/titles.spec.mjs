// Browser-tab titles (B8, docs/BUG_LIST_2026-12-01.md): every page has a title
// in the chosen language. Before the fix, 11 pages kept the Georgian home
// title in English mode, and editing a listing was titled "List an Item".
import fs from "node:fs";
import path from "node:path";
import { test, expect, ka, en, signInAs, allowConsoleErrors } from "./helpers.mjs";
import { REPO } from "./paths.mjs";

// The Georgian home title must stay exactly the one in index.html: search
// engines read it (the site always starts in Georgian).
const INDEX_TITLE = fs.readFileSync(path.join(REPO, "index.html"), "utf8").match(/<title>([^<]*)<\/title>/)[1];
const EN_HOME_TITLE = "Cosmeo — cosplay costumes, wigs and rentals";

// "Text — Cosmeo"; a missing text gives "(missing key) — Cosmeo", so the
// check fails and names the key instead of stopping the whole test.
function titleOf(texts, key) {
  return `${texts[key] ?? `(missing ${key})`} — Cosmeo`;
}

// Checks every address and reports all wrong titles at once (soft checks).
async function expectTitles(page, cases) {
  for (const [address, title] of cases) {
    await page.goto(address);
    await expect.soft(page, address).toHaveTitle(title);
  }
}

function inEnglish(page) {
  return page.addInitScript(() => { localStorage.setItem("kosmeo_lang", "en"); });
}

test.describe("visitor", () => {
  test("pages open to visitors have an English title in English mode (B8)", async ({ page }) => {
    await inEnglish(page);
    allowConsoleErrors(page, /status of 40[014]/);
    const cases = [
      ["/", EN_HOME_TITLE],
      ["/forgot-password", titleOf(en, "passwordResetBadge")],
      ["/reset-password", titleOf(en, "passwordResetBadge")],
      ["/verify-email", titleOf(en, "ve_loading_badge")],
      ["/secret-admin-gate", titleOf(en, "al_badge")],
    ];
    await expectTitles(page, cases);
    // While the waitlist is on, a visitor on an unknown address is sent to
    // the landing page (WaitlistGate), so the home title is right there.
    await page.goto("/no-such-page");
    await expect(page).toHaveURL(/\/$/);
    await expect(page).toHaveTitle(EN_HOME_TITLE);
  });

  test("Georgian: the home title is exactly the one in index.html (B8)", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(INDEX_TITLE);
  });
});

test.describe("member (alice)", () => {
  test.beforeEach(async ({ page }) => { await signInAs(page, "alice"); });

  test("edit and not-found pages have their own English title (B8)", async ({ page }) => {
    await inEnglish(page);
    allowConsoleErrors(page, /status of 404/);
    const cases = [
      ["/sell/1", titleOf(en, "sl_edit_title")],
      ["/item/999999", titleOf(en, "itemNotFound")],
      ["/u/nobodyhere", titleOf(en, "sp_not_found_title")],
      ["/events/999999", titleOf(en, "event_not_found_title")],
      ["/onboarding", titleOf(en, "getStarted")],
      ["/no-such-page", titleOf(en, "nf_page_title")],
    ];
    await expectTitles(page, cases);
  });

  test("Georgian: an unknown address says not found (B8)", async ({ page }) => {
    allowConsoleErrors(page, /status of 404/); // the unknown address itself answers 404
    await page.goto("/no-such-page");
    await expect(page).toHaveTitle(titleOf(ka, "nf_page_title"));
  });

  test("a new listing is still titled List an Item, and switching language updates the title (B8)", async ({ page }) => {
    await page.goto("/sell");
    await expect(page).toHaveTitle(titleOf(ka, "listAnItem"));
    await inEnglish(page);
    await page.goto("/sell");
    await expect(page).toHaveTitle(titleOf(en, "listAnItem"));
  });
});
