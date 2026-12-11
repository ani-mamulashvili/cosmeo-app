// More complete journeys (Phase 2, P2.2), clicked through the real pages.
// The API and local SQL are used only to set up what no page can create, to
// read results, and to put the shared test data back (also when a step fails).
//   J4  events and rentals: the admin adds an event in the admin Events tab →
//       a member finds it on /events → a rental tagged for it is listed on the
//       event page → the rental's item page shows price per day, deposit and
//       rental length → the admin deletes the event → it is gone everywhere
//       and the rental is no longer tagged.
//   J5  admin listing moderation: the admin hides a listing in the Listings
//       tab → members no longer find it and the seller is told why → the
//       admin shows it again → it is back in the catalog.
//   J6  payment result pages: a paid, a failed and a pending payment show the
//       right result to their owner; another member never sees the result of
//       someone else's payment.
//   J7  account lifecycle: a new account confirms its email from the link in
//       the email → asks for a password reset → sets a new password from the
//       email link → signs in with it → deletes the account in Settings →
//       can no longer sign in, and its member page is gone.
// J4 to J6 run on desktop AND the 360 px phone. J7 runs on desktop only: each
// run spends 2 real sign-ins and 1 sign-up of the site's limits (10 sign-ins
// per 15 minutes, 5 sign-ups per hour from one address), and a phone copy would
// bring a full run to the sign-in limit (flaky). Its pages are the same forms
// whose phone layout register.spec.mjs and public.spec.mjs already check.
import { test, expect, ka, signInAs, token, emailLink, localSql, signInWithToken, allowConsoleErrors } from "./helpers.mjs";
import { TEST_EVENT_TITLE, TEST_INVITE, TEST_PASSWORD } from "../../scripts/test-site-data.mjs";

const auth = (who) => ({ headers: { Authorization: `Bearer ${token(who)}` } });
const RENTAL_ID = 3; // bob's "Naruto Hokage cloak for rent" (TEST_LISTINGS)
const WIG_ID = 2; // alice's "Silver long wig, heat resistant"
const cards = (page) => page.locator('[data-testid^="listing-card-"]');

// Safety net: put the shared data back even after a timeout.
test.afterAll(async ({ playwright }, testInfo) => {
  const request = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL });
  try {
    const events = await (await request.get("/api/admin/events", auth("owner"))).json().catch(() => []);
    for (const e of Array.isArray(events) ? events : events.events || []) if (String(e.title).startsWith("Journey fest")) await request.delete(`/api/admin/events/${e.id}`, auth("owner"));
    await request.post(`/api/admin/listings/${WIG_ID}/approve`, auth("owner"));
    localSql(`UPDATE listings SET event_id = NULL WHERE id = ${RENTAL_ID} AND event_id NOT IN (SELECT id FROM events WHERE title = '${TEST_EVENT_TITLE}')`);
    localSql("DELETE FROM payments WHERE bank_order_id LIKE 'journey-%'");
  } finally {
    await request.dispose();
  }
});

test("J4 events and rentals: admin adds an event, a tagged rental shows on it with its rental terms, the admin deletes it", async ({ page, browser, request }) => {
  test.setTimeout(90_000);
  const title = `Journey fest ${Date.now()}`;
  const startsOn = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
  const admin = await browser.newPage();
  try {
    await signInAs(admin, "owner");
    await admin.goto("/admin");
    await admin.getByTestId("admin-tab-events").click();
    await admin.getByTestId("event-add").click();
    await admin.getByTestId("event-title").fill(title);
    await admin.getByTestId("event-starts").fill(startsOn);
    await admin.getByTestId("event-place").fill("Batumi, journey hall");
    await admin.getByTestId("event-description").fill("An event made by the browser journey J4.");
    await admin.getByTestId("event-save").click();
    const row = admin.locator('[data-testid^="admin-event-"]', { hasText: title });
    await expect(row).toBeVisible();
    const eventId = Number((await row.getAttribute("data-testid")).replace("admin-event-", ""));
    expect(eventId).toBeGreaterThan(0);

    // bob's rental is tagged for the event (the sell form's event picker is
    // covered by J1's form; here only the result matters).
    localSql(`UPDATE listings SET event_id = ${eventId} WHERE id = ${RENTAL_ID}`);

    await signInAs(page, "carol");
    await page.goto("/events");
    const card = page.getByTestId("events-list").getByText(title);
    await expect(card).toBeVisible();
    await expect(page.getByTestId("events-list")).toContainText(TEST_EVENT_TITLE);
    await card.click();
    await expect(page.getByTestId("event-detail")).toContainText("Batumi, journey hall");
    await expect(page.getByTestId("event-detail").getByText(ka.event_rentals)).toBeVisible();
    await page.getByTestId("event-detail").locator(`[data-testid="listing-card-${RENTAL_ID}"]`).click();

    // The rental's item page: price per day, deposit, rental length.
    await expect(page).toHaveURL(new RegExp(`/item/${RENTAL_ID}$`));
    await expect(page.getByText(ka.rentDay).first()).toBeVisible();
    await expect(page.getByText(ka.perDay).first()).toBeVisible();
    await expect(page.getByText(ka.depositLabel)).toBeVisible();
    await expect(page.getByText(ka.rentalDuration_3_days)).toBeVisible();

    // The admin deletes the event.
    await admin.getByTestId(`event-delete-${eventId}`).click();
    await admin.getByRole("alertdialog").getByRole("button", { name: "წაშლა" }).click();
    await expect(row).toHaveCount(0);
    await page.goto("/events");
    await expect(page.getByTestId("events-list")).toContainText(TEST_EVENT_TITLE);
    await expect(page.getByTestId("events-list")).not.toContainText(title);
    const rental = await (await request.get(`/api/listings/${RENTAL_ID}`, auth("carol"))).json();
    expect(rental.event_id, "the rental is no longer tagged for the deleted event").toBeNull();
  } finally {
    await admin.close();
  }
});

test("J5 admin moderation: hide a listing, members can't find it and the seller is told; show it again", async ({ page, browser, request }) => {
  test.setTimeout(90_000);
  const admin = await browser.newPage();
  try {
    await signInAs(admin, "owner");
    await admin.goto("/admin");
    await admin.getByTestId("admin-tab-listings").click();
    await admin.getByTestId(`button-hide-listing-${WIG_ID}`).click();
    await expect(admin.getByTestId(`button-approve-listing-${WIG_ID}`)).toBeVisible();

    // A member no longer finds it, in the catalog or by its address.
    await signInAs(page, "carol");
    await page.goto("/browse");
    await page.getByTestId("input-browse-search").fill("wig");
    await expect(cards(page)).toHaveCount(0);
    expect((await request.get(`/api/listings/${WIG_ID}`, auth("carol"))).status(), "the hidden listing is closed to other members").toBe(404);

    // The seller is told, with a link to the listing.
    const notes = await (await request.get("/api/notifications", auth("alice"))).json();
    const list = Array.isArray(notes) ? notes : notes.notifications || [];
    expect(list.some((n) => n.type === "listing_hidden" && n.link === `/item/${WIG_ID}`), "alice was told her listing is hidden").toBe(true);

    // The admin shows it again: it is back in the catalog.
    await admin.getByTestId(`button-approve-listing-${WIG_ID}`).click();
    await expect(admin.getByTestId(`button-hide-listing-${WIG_ID}`)).toBeVisible();
    await page.reload();
    await page.getByTestId("input-browse-search").fill("wig");
    await expect(cards(page)).toHaveCount(1);
    await expect(cards(page).first()).toContainText("Silver long wig");
  } finally {
    await admin.close();
  }
});

test("J6 payment result pages: paid, failed and pending for the owner; nothing for another member", async ({ page, browser }) => {
  test.setTimeout(60_000);
  // Payments can't be made on the local site (no bank), so the rows are added
  // the way the bank's signed message would leave them.
  const bobId = localSql("SELECT id FROM users WHERE username = 'bob'")[0].id;
  const stamp = Date.now();
  const add = (product, status) => localSql(
    `INSERT INTO payments (user_id, listing_id, product, amount, status, bank_order_id, updated_at) VALUES (${bobId}, 4, '${product}', 5, '${status}', 'journey-${status}-${stamp}', strftime('%Y-%m-%dT%H:%M:%fZ','now')) RETURNING id`)[0].id;
  const paid = add("boost", "paid");
  const failed = add("extra_listing", "failed");
  const pending = add("boost", "pending");

  await signInAs(page, "bob");
  await page.goto(`/payment/${paid}`);
  await expect(page.getByRole("heading", { name: ka.pay_done })).toBeVisible();
  await expect(page.getByText(ka.pay_done_boost)).toBeVisible();
  await expect(page.getByRole("link", { name: ka.pay_to_listing })).toHaveAttribute("href", "/item/4");

  await page.goto(`/payment/${failed}`);
  await expect(page.getByRole("heading", { name: ka.pay_failed }), "a failed payment shows the failed page").toBeVisible();
  await expect(page.getByText(ka.pay_failed_hint)).toBeVisible();

  await page.goto(`/payment/${pending}`);
  await expect(page.getByRole("heading", { name: ka.pay_checking })).toBeVisible();

  // Another member opening bob's paid payment never learns its result.
  const other = await browser.newPage();
  try {
    allowConsoleErrors(other, /status of 404/);
    await signInAs(other, "carol");
    await other.goto(`/payment/${paid}`);
    await expect(other.getByRole("heading", { name: ka.pay_checking })).toBeVisible();
    await other.waitForTimeout(3000); // more than one check (every 2.5 s)
    await expect(other.getByRole("heading", { name: ka.pay_checking })).toBeVisible();
    await expect(other.getByText(ka.pay_done)).toHaveCount(0);
  } finally {
    await other.close();
  }
});

test("J7 account lifecycle: confirm the email, reset the password from the email link, sign in, delete the account", async ({ page, browser, request }) => {
  test.skip(test.info().project.name === "phone", "sign-in and sign-up limits: desktop only (see the top of this file)");
  test.setTimeout(120_000);
  const username = `life${String(Date.now()).slice(-7)}`;
  const email = `${username}@test.local`;
  const firstPassword = `${TEST_PASSWORD}-first`; // the test site's documented test password, varied
  const newPassword = `${TEST_PASSWORD}-new`;

  // Sign-up itself is clicked through in register.spec.mjs; here it only
  // creates the account whose life is being followed.
  const reg = await request.post("/api/auth/register", { data: { username, email, password: firstPassword, inviteCode: TEST_INVITE } });
  expect(reg.status(), await reg.text()).toBe(201);
  const { token: firstToken, user } = await reg.json();
  expect(user.email_verified).toBeFalsy();

  // 1. Confirm the email from the link in the email.
  await signInWithToken(page, firstToken);
  const verifyLink = new URL(await emailLink(email, "/verify-email"));
  await page.goto(verifyLink.pathname + verifyLink.search);
  await expect(page.getByText(ka.ve_success_title)).toBeVisible();
  const me = await (await request.get("/api/auth/me", { headers: { Authorization: `Bearer ${firstToken}` } })).json();
  expect(me.email_verified, "the account is confirmed").toBe(true);
  // This tab now leaves the session (as signing out would): the password
  // reset below ends that session by design, and a still-signed-in tab's
  // background checks would then get 401s (seen in a slow full run,
  // 2026-12-10). The sign-in script only runs once per tab, so it won't
  // put the token back.
  await page.evaluate(() => localStorage.removeItem("kosmeo_token"));
  await page.goto("/");

  // 2. Forgot the password: ask for a reset link (signed out, another browser).
  const out = await browser.newPage();
  try {
    await out.goto("/forgot-password");
    await out.getByPlaceholder(ka.emailPlaceholder).fill(email);
    await out.getByRole("button", { name: ka.resetLinkBtn }).click();
    await expect(out.getByText(ka.successResetEmail)).toBeVisible();

    // 3. Set a new password from the email link.
    const link = new URL(await emailLink(email, "/reset-password"));
    await out.goto(link.pathname + link.search);
    await out.getByPlaceholder(ka.newPasswordPlaceholder).fill(newPassword);
    await out.getByPlaceholder(ka.confirmPasswordPlaceholder).fill(newPassword);
    await out.getByRole("button", { name: ka.updatePasswordBtn }).click();
    await expect(out.getByText(ka.passwordSuccessTitle)).toBeVisible();

    // 4. Sign in with the new password through the form. The reset itself
    //    signs the member in, and a signed-in member who opens /login goes on
    //    to Home (P15), so leave that session first, as signing out would.
    await out.evaluate(() => localStorage.removeItem("kosmeo_token"));
    await out.goto("/login");
    await out.getByTestId("input-login-email").fill(email);
    await out.getByTestId("input-login-password").fill(newPassword);
    await out.getByTestId("btn-login-submit").click();
    await expect(out).toHaveURL(/\/home$/);

    // 5. Delete the account in Settings.
    await out.goto("/settings");
    await out.getByTestId("button-delete-account").click();
    await out.getByTestId("button-continue-delete").click();
    await out.getByTestId("input-confirm-delete-text").fill("DELETE");
    await out.getByTestId("button-confirm-delete").click();
    await expect(out.getByText(ka.accountDeletedTitle)).toBeVisible();
  } finally {
    await out.close();
  }

  // 6. Gone: the old sign-in no longer works, nor does the new password, and
  //    the member page is closed.
  expect((await request.get("/api/auth/me", { headers: { Authorization: `Bearer ${firstToken}` } })).status()).toBe(401);
  const again = await request.post("/api/auth/login", { data: { email, password: newPassword } });
  expect(again.status(), "a deleted account can't sign in").toBe(401);
  expect((await request.get(`/api/users/${username}`, auth("carol"))).status(), "its member page is gone").toBe(404);
});
