// N3 (docs/BUG_LIST_2026-12-06.md): on phones in Georgian the item page's
// action buttons ran off the right edge (the main "მიწერე გამყიდველს" on a
// listing for sale AND for rent; the owner's "delete"). Every version of the
// action area must fit, with its text not clipped, in both languages, on a
// phone (360 px), a small phone (320 px) and a desktop.
import { test, expect, ka, en, signInAs } from "./helpers.mjs";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Test data (scripts/test-site-data.mjs): 1 = alice's costume (sale only),
// 3 = bob's cloak (rent only), 4 = bob's sword (sale and rent).
const CASES = [
  { name: "sale only (buyer)", who: "bob", id: 1, buttons: ["messageSeller"] },
  // P6: every listing a buyer can contact has the same one "message the seller"
  // button (rent-only listings used to show only a box repeating the price).
  { name: "rent only (buyer)", who: "alice", id: 3, buttons: ["messageSeller"], only: true },
  { name: "sale and rent (buyer)", who: "alice", id: 4, buttons: ["messageSeller"], only: true },
  { name: "own listing", who: "alice", id: 1, buttons: ["sl_edit_btn", "markAsSold", "deleteListing"] },
  { name: "own sold listing", who: "alice", id: 1, sold: true, buttons: ["markAsAvailable", "deleteListing"] },
];

for (const [lang, T] of [["ka", ka], ["en", en]]) {
  for (const c of CASES) {
    test(`item page buttons fit: ${c.name}, ${lang} (N3)`, async ({ page }, testInfo) => {
      await signInAs(page, c.who);
      await page.addInitScript((l) => localStorage.setItem("kosmeo_lang", l), lang);
      if (c.sold) {
        // Show the listing as sold without changing the test data.
        await page.route(new RegExp(`/api/listings/${c.id}$`), async (route) => {
          const res = await route.fetch();
          const body = await res.json();
          await route.fulfill({ response: res, json: { ...body, status: "sold", is_active: false } });
        });
      }
      const widths = testInfo.project.name === "phone" ? [360, 320] : [page.viewportSize().width];
      for (const width of widths) {
        await page.setViewportSize({ width, height: page.viewportSize().height });
        await page.goto(`/item/${c.id}`);
        for (const key of c.buttons) {
                    const name = T[key];
          const button = page.getByRole("button", { name }).first();
          await expect(button, `${key} at ${width}px`).toBeVisible();
          // No scrolling into view: that can slide a clipped row sideways and
          // hide the problem. The left/right position doesn't need it.
          const box = await button.boundingBox();
          expect.soft(Math.round(box.x), `${key} at ${width}px: left edge on screen`).toBeGreaterThanOrEqual(0);
          expect.soft(Math.round(box.x + box.width), `${key} at ${width}px: right edge on screen`).toBeLessThanOrEqual(width);
          // ...and inside its card (the white panel around the buttons), not
          // sticking out past the card's edge.
          const card = await button.evaluate((el) => {
            // The nearest box around the button row with its own background
            // and rounded corners.
            for (let p = el.parentElement; p; p = p.parentElement) {
              const s = getComputedStyle(p);
              if (s.backgroundColor !== "rgba(0, 0, 0, 0)" && parseFloat(s.borderTopLeftRadius) >= 16) {
                const r = p.getBoundingClientRect();
                return { left: r.left, right: r.right };
              }
            }
            return { left: 0, right: window.innerWidth };
          });
          expect.soft(Math.round(box.x + box.width), `${key} at ${width}px: inside its card`).toBeLessThanOrEqual(Math.round(card.right));
          // Its text is not cut off inside the button.
          const clipped = await button.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
          expect.soft(clipped, `${key} at ${width}px: text fits inside the button`).toBe(false);
        }
        if (c.only) {
          // ...and no second button that only repeats the rent price (P6).
          await expect(page.getByRole("button", { name: new RegExp("^" + escape(T.rentDay)) }), `no rent-price button at ${width}px`).toHaveCount(0);
        }
      }
    });
  }
}

// P6: on a rent-only listing the button opens the chat with the seller.
test("rent-only listing: message the seller opens the chat (P6)", async ({ page }) => {
  await signInAs(page, "alice");
  await page.goto("/item/3");
  await page.getByRole("button", { name: ka.messageSeller }).click();
  await expect(page.getByPlaceholder(ka.id_message_placeholder)).toBeVisible();
});
