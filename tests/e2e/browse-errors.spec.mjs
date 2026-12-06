// N2 (docs/BUG_LIST_2026-12-06.md): when the catalog couldn't load, the old
// listings and their count stayed on screen, so a failed search looked like
// a search that matched everything. Now the list empties, the count hides,
// and the page says so with a "try again" button.
import { test, expect, ka, signInAs, allowConsoleErrors } from "./helpers.mjs";

const cards = (page) => page.locator("a[href^='/item/']");
// The "5 შედეგი" line above the grid.
const COUNT_RE = new RegExp("^\\d+\\+? (" + ka.result + "|" + ka.results + ")$");
const resultCount = (page) => page.getByText(COUNT_RE);

test("catalog: a failed load says so (no stale listings, no count) and 'try again' recovers (N2)", async ({ page }) => {
  allowConsoleErrors(page, /status of 500/, /Failed to fetch listings/);
  await signInAs(page, "bob");
  await page.goto("/browse");
  await expect(cards(page).first()).toBeVisible();

  // The next catalog request fails once (as a server error would).
  let failNext = true;
  await page.route(/\/api\/listings\?/, (route) => {
    if (!failNext) return route.continue();
    failNext = false;
    return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Internal error" }) });
  });
  await page.getByTestId("input-browse-search").fill("wig");

  await expect(cards(page)).toHaveCount(0);
  await expect(resultCount(page)).toHaveCount(0);
  await expect(page.getByText(ka.browse_load_failed, { exact: true })).toBeVisible();
  await expect(page.getByText(ka.noResults)).toHaveCount(0);

  await page.getByRole("button", { name: ka.item_retry }).click();
  await expect(cards(page)).toHaveCount(1);
  await expect(page.getByText(ka.browse_load_failed, { exact: true })).toHaveCount(0);
  await expect(resultCount(page)).toBeVisible();
});

test("catalog: a search with no match still shows the normal 'nothing found' (unchanged)", async ({ page }) => {
  await signInAs(page, "bob");
  await page.goto("/browse");
  await expect(cards(page).first()).toBeVisible();
  await page.getByTestId("input-browse-search").fill("ბლაბლაბლა");
  await expect(cards(page)).toHaveCount(0);
  await expect(page.getByText(ka.noResults)).toBeVisible();
  await expect(resultCount(page)).toBeVisible();
});
