// Complete user journeys, clicked through the real pages (no API shortcuts
// for the steps being tested; the API is only used to read results and to put
// the test data back afterwards, also when a step fails).
//   J1  bob lists an item with a photo through the 3-step sell form → it is in
//       the catalog → carol, who follows bob, is notified → bob edits it,
//       marks it sold and back on sale, then deletes it.
//   J2  carol follows alice on her member page and unfollows again.
//   J3  carol reports bob → the admin finds the report in Reports and
//       resolves it.
// Desktop only: the steps are the same on a phone, and every run adds a
// sign-in-free but slow photo upload. Phone layouts of these pages are
// covered by the other specs.
import sharp from "sharp";
import { test, expect, ka, signInAs, token } from "./helpers.mjs";

const auth = (who) => ({ headers: { Authorization: `Bearer ${token(who)}` } });
const me = async (request, who) => (await (await request.get("/api/auth/me", auth(who))).json());

test.beforeEach(async ({ browserName: _browserName }, testInfo) => {
  test.skip(testInfo.project.name === "phone", "journeys run once, on desktop");
});

// Safety net: if a journey stops half-way (even by a timeout, when its own
// request context is already gone), put the shared test data back so the
// other specs (which count listings, reports, follows) still pass.
test.afterAll(async ({ playwright }, testInfo) => {
  const request = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL });
  try {
    const mine = await (await request.get("/api/listings/me", auth("bob"))).json().catch(() => []);
    for (const l of Array.isArray(mine) ? mine : []) if (String(l.title).startsWith("Journey test cape")) await request.delete(`/api/listings/${l.id}`, auth("bob"));
    for (const who of ["alice", "bob"]) {
      const u = await me(request, who);
      await request.delete(`/api/follows/${u.id}`, auth("carol"));
    }
    const reports = await (await request.get("/api/admin/reports?status=open", auth("owner"))).json().catch(() => []);
    for (const r of Array.isArray(reports) ? reports : reports.reports || []) if (String(r.detail).startsWith("journey report")) await request.patch(`/api/admin/reports/${r.id}`, { ...auth("owner"), data: { status: "dismissed" } });
  } finally {
    await request.dispose();
  }
});

test("J1 sell journey: publish with a photo, catalog, follower told, edit, sold, back on sale, delete", async ({ page, request }) => {
  test.setTimeout(120_000);
  const title = `Journey test cape ${Date.now()}`;
  const bob = await me(request, "bob");
  let listingId = null;
  // carol follows bob first (J2 tests the follow button itself).
  expect((await request.post(`/api/follows/${bob.id}`, auth("carol"))).ok()).toBeTruthy();
  try {
    await signInAs(page, "bob");
    await page.goto("/sell");
    const draftDiscard = page.getByTestId("draft-discard");
    if (await draftDiscard.isVisible().catch(() => false)) await draftDiscard.click();

    // Step 1: category and a photo.
    await page.getByTestId("cat-outfit").click();
    const png = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#5b8def" } }).png().toBuffer();
    await page.locator('input[type="file"]').setInputFiles({ name: "cape.png", mimeType: "image/png", buffer: png });
    await expect(page.getByText("1/5")).toBeVisible();
    // Next stays disabled until the photo is stored on the server.
    const next = page.getByRole("button", { name: ka.nextDetails });
    await expect(next).toBeEnabled({ timeout: 30_000 });
    await next.click();

    // Step 2: details.
    await page.getByPlaceholder(ka.sl_ph_title).fill(title);
    await page.getByPlaceholder(ka.sl_ph_desc).fill("A long blue cape, worn once at a convention. Clean.");
    await page.getByRole("button", { name: ka.nextSetPrice }).click();

    // Step 3: price and handover, publish.
    await expect(page.getByRole("heading", { name: ka.setYourPrice })).toBeVisible();
    // A new listing starts as "for sale" (useSellForm.js), not for rent.
    await expect(page.getByRole("switch", { name: ka.forSale })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("switch", { name: ka.forRent })).toHaveAttribute("aria-checked", "false");
    await page.locator('input[type="number"]').first().fill("75");
    await page.getByTestId("handover-pickup").click();
    await page.getByRole("button", { name: ka.publishListing }).click();
    await expect(page.getByRole("heading", { name: ka.listed })).toBeVisible();
    await page.waitForURL(/\/item\/\d+$/);
    listingId = Number(page.url().split("/").pop());
    await expect(page.getByRole("heading", { name: title })).toBeVisible();

    // In the catalog for another member.
    const mine = await (await request.get("/api/listings/me", auth("bob"))).json();
    expect(mine.map((l) => l.id)).toContain(listingId);
    const browse = await (await request.get(`/api/listings?search=${encodeURIComponent(title)}`, auth("carol"))).json();
    expect(JSON.stringify(browse)).toContain(title);

    // The follower got an in-app notification that links to the listing.
    const notes = await (await request.get("/api/notifications", auth("carol"))).json();
    const list = Array.isArray(notes) ? notes : notes.notifications || [];
    expect(list.some((n) => n.link === `/item/${listingId}`), "carol is told about bob's new listing").toBeTruthy();

    // Edit the title.
    await page.getByRole("button", { name: ka.sl_edit_btn }).click();
    await page.waitForURL(`**/sell/${listingId}`);
    await page.getByRole("button", { name: ka.nextDetails }).click();
    const titleBox = page.getByPlaceholder(ka.sl_ph_title);
    await expect(titleBox).toHaveValue(title);
    await titleBox.fill(`${title} (edited)`);
    await page.getByRole("button", { name: ka.nextSetPrice }).click();
    await page.getByRole("button", { name: ka.sl_save_changes }).click();
    await page.waitForURL(`**/item/${listingId}`);
    await expect(page.getByRole("heading", { name: `${title} (edited)` })).toBeVisible();

    // Sold, then back on sale.
    await page.getByRole("button", { name: ka.markAsSold }).click();
    await expect(page.getByRole("button", { name: ka.markAsAvailable })).toBeVisible();
    expect((await (await request.get(`/api/listings/${listingId}`, auth("bob"))).json()).status).toBe("sold");
    await page.getByRole("button", { name: ka.markAsAvailable }).click();
    await expect(page.getByRole("button", { name: ka.markAsSold })).toBeVisible();
    expect((await (await request.get(`/api/listings/${listingId}`, auth("bob"))).json()).status).toBe("active");

    // Delete through the confirmation dialog.
    await page.getByRole("button", { name: ka.deleteListing }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: ka.deleteListing }).click();
    await page.waitForURL("**/profile");
    expect((await request.get(`/api/listings/${listingId}`, auth("carol"))).status()).toBe(404);
    listingId = null;
  } finally {
    // Put the test data back, whatever happened above.
    if (listingId) await request.delete(`/api/listings/${listingId}`, auth("bob"));
    else {
      const mine = await (await request.get("/api/listings/me", auth("bob"))).json().catch(() => []);
      for (const l of Array.isArray(mine) ? mine : []) if (String(l.title).startsWith("Journey test cape")) await request.delete(`/api/listings/${l.id}`, auth("bob"));
    }
    await request.delete(`/api/follows/${bob.id}`, auth("carol"));
  }
});

test("J2 follow a member from their page, the count changes and stays after a reload; unfollow", async ({ page, request }) => {
  const alice = await me(request, "alice");
  await request.delete(`/api/follows/${alice.id}`, auth("carol")); // start from "not following"
  try {
    await signInAs(page, "carol");
    await page.goto("/u/alice");
    const count = page.getByTestId("followers-count");
    const button = page.getByTestId("follow-btn");
    await expect(button).toHaveText(ka.follow_btn);
    const before = await count.textContent();
    await button.click();
    await expect(button).toHaveText(ka.following_btn);
    await expect(count).not.toHaveText(before);
    await page.reload();
    await expect(page.getByTestId("follow-btn")).toHaveText(ka.following_btn);
    const list = await (await request.get("/api/follows", auth("carol"))).json();
    expect(JSON.stringify(list)).toContain("alice");
    await page.getByTestId("follow-btn").click();
    await expect(page.getByTestId("follow-btn")).toHaveText(ka.follow_btn);
    await expect(page.getByTestId("followers-count")).toHaveText(before);
  } finally {
    await request.delete(`/api/follows/${alice.id}`, auth("carol"));
  }
});

test("J3 report a member, the admin finds the report and resolves it", async ({ page, browser, request }) => {
  const detail = `journey report ${Date.now()}`;
  let reportId = null;
  try {
    await signInAs(page, "carol");
    await page.goto("/u/bob");
    await page.getByRole("button", { name: ka.member_menu }).click();
    await page.getByTestId("menu-report").click();
    await page.getByRole("button", { name: ka.report_reason_scam }).click();
    await page.getByPlaceholder(ka.report_detail_placeholder).fill(detail);
    await page.getByRole("button", { name: ka.report_submit_btn }).click();
    await expect(page.getByRole("heading", { name: ka.report_done_title })).toBeVisible();

    const reports = await (await request.get("/api/admin/reports", auth("owner"))).json();
    const report = (Array.isArray(reports) ? reports : reports.reports || []).find((r) => r.detail === detail);
    expect(report, "the report reached the admin API").toBeTruthy();
    reportId = report.id;
    expect(report.status).toBe("open");

    // The admin, in a separate browser session.
    const admin = await browser.newPage();
    try {
      await signInAs(admin, "owner");
      await admin.goto("/admin");
      await admin.getByTestId("admin-tab-reports").click();
      await admin.getByTestId(`button-expand-report-${reportId}`).click();
      await admin.getByTestId(`button-resolve-${reportId}`).click();
      await expect.poll(async () => {
        const all = await (await request.get("/api/admin/reports", auth("owner"))).json();
        return (Array.isArray(all) ? all : all.reports || []).find((r) => r.id === reportId)?.status;
      }).toBe("resolved");
    } finally {
      await admin.close();
    }
    reportId = null;
  } finally {
    // An open report would block the next run ("already reported").
    if (reportId) await request.patch(`/api/admin/reports/${reportId}`, { ...auth("owner"), data: { status: "dismissed" } });
  }
});
