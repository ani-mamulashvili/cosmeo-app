// Phone vs desktop consistency (C-items, docs/REGRESSION_CHECKLIST.md).
// Found 10 Dec 2026 by comparing every main page at 375 px and 1280 px.
import { test, expect, ka, signInAs, isPhone } from "./helpers.mjs";

// Is the element really the one a tap at its centre reaches (nothing on top)?
async function tapReaches(locator) {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return Boolean(hit && el.contains(hit));
  });
}

test("catalog filter sheet: Clear and Apply can be tapped, nothing covers them (C1)", async ({ page }) => {
  await signInAs(page, "alice");
  await page.goto("/browse");
  await page.getByTestId("btn-filters").click();
  const apply = page.getByRole("button", { name: ka.applyFilters, exact: true });
  for (const [key, button] of [["resetFilters", page.getByRole("button", { name: ka.resetFilters, exact: true })], ["applyFilters", apply]]) {
    await expect(button).toBeVisible();
    // Wait for the slide-in to finish before checking what is on top.
    await expect.poll(() => tapReaches(button), { message: `${key} is not covered` }).toBe(true);
  }
  // A real tap on Apply closes the sheet (a tap that lands on the tab bar would not).
  await apply.click();
  await expect(apply).toBeHidden();
});

test("editing a listing hides the phone tab bar, like a new listing (C2)", async ({ page }, testInfo) => {
  test.skip(!isPhone(testInfo), "the tab bar exists only on phones");
  await signInAs(page, "alice");
  for (const path of ["/sell", "/sell/1"]) {
    await page.goto(path);
    // The form has loaded (its "Next" button), so the page is complete.
    await expect(page.getByRole("button", { name: ka.nextDetails }).first()).toBeVisible();
    await expect(page.getByTestId("nav-home"), `tab bar on ${path}`).toHaveCount(0);
  }
});

// The same pages in the phone tab bar and the desktop menu. Profile is the
// avatar at the top right on both (C4: Events was desktop-only). Order: the
// desktop menu keeps Events before Messages; on phones Messages comes first
// (owner's choice, 11 Dec 2026, P22).
const MAIN_PAGES = ["/home", "/browse", "/sell", "/events", "/messages"];
const PHONE_PAGES = ["/home", "/browse", "/sell", "/messages", "/events"];

test("phone tab bar and desktop menu offer the same pages; phones put Messages before Events (C4, P22)", async ({ page }, testInfo) => {
  await signInAs(page, "alice");
  await page.goto("/home");
  const menu = isPhone(testInfo) ? page.getByTestId("bottom-nav") : page.getByTestId("desktop-nav");
  await expect(menu).toBeVisible();
  const hrefs = await menu.getByRole("link").evaluateAll((links) => links.map((a) => a.getAttribute("href")));
  expect(hrefs).toEqual(isPhone(testInfo) ? PHONE_PAGES : MAIN_PAGES);
  expect([...hrefs].sort(), "the same pages on both").toEqual([...MAIN_PAGES].sort());
});

test("the profile avatar is at the top of every main page (C4)", async ({ page }) => {
  await signInAs(page, "alice");
  for (const path of MAIN_PAGES.filter((p) => p !== "/sell")) {
    await page.goto(path);
    const avatars = page.locator('a[href="/profile"]').filter({ visible: true });
    await expect(avatars.first(), `profile link on ${path}`).toBeVisible();
  }
});

test("unread messages are counted next to Messages on phone and desktop (C5)", async ({ page }) => {
  await page.route("**/api/messages/unread-count", (route) => route.fulfill({ json: { unread: 3 } }));
  await signInAs(page, "alice");
  await page.goto("/home");
  await expect(page.getByTestId("nav-unread").filter({ visible: true })).toHaveText("3");
});

test("admin panel: reachable from the profile and has a way back, on phone and desktop (C3)", async ({ page }) => {
  await signInAs(page, "owner");
  await page.goto("/profile");
  await page.locator('a[href="/admin"]').filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/admin$/);
  // Phones: the back arrow. Computers: the top menu.
  await page.getByTestId("admin-back").or(page.getByTestId("desktop-nav-home")).filter({ visible: true }).first().click();
  await expect(page).not.toHaveURL(/\/admin$/);
});

// C6: one rule for the buttons at the top of every member page.
//  - Language: exactly one switch on screen, on every page, phone and desktop.
//  - Day/night: exactly one place per size. Computers: the moon button in
//    the top bar, on every page. Phones: a switch on the profile page, never
//    in a header (owner's decisions, polish list #1 and 11 Dec 2026).
//  - Main pages (the menu's pages): the bell and the profile avatar too.
const MAIN_WITH_HEADER = ["/home", "/browse", "/events", "/messages"];
const DETAIL_PAGES = ["/item/4", "/u/bob", "/events/1", "/sell", "/settings", "/chat/1", "/wishlist", "/terms", "/profile"];
const shown = (page, id) => page.getByTestId(id).filter({ visible: true });

test("header buttons follow one rule on every member page (C6)", async ({ page }, testInfo) => {
  await signInAs(page, "alice");
  for (const path of [...MAIN_WITH_HEADER, ...DETAIL_PAGES]) {
    await page.goto(path);
    // (waits until the page has drawn its header)
    await expect(shown(page, "lang-switch"), `one language switch on ${path}`).toHaveCount(1);
    await expect(shown(page, "button-theme-toggle"), `day/night button on ${path}`).toHaveCount(isPhone(testInfo) ? 0 : 1);
    if (MAIN_WITH_HEADER.includes(path) || !isPhone(testInfo)) {
      await expect(shown(page, "button-notification-bell"), `bell on ${path}`).toHaveCount(1);
    }
  }
  // Phones: day/night is on the profile page (computers: the top bar only).
  await page.goto("/profile");
  await expect(shown(page, "lang-switch")).toHaveCount(1);
  await expect(shown(page, "profile-theme")).toHaveCount(isPhone(testInfo) ? 1 : 0);
});

test("the language switch shows the other language and switches to it (C6)", async ({ page }) => {
  await signInAs(page, "alice");
  await page.goto("/home");
  const sw = shown(page, "lang-switch");
  await expect(sw).toHaveText("EN");
  await sw.click();
  await expect(page.getByTestId("nav-home").or(page.getByTestId("desktop-nav-home")).filter({ visible: true })).toContainText("Home");
  await expect(sw).toHaveText("ქარ");
  await sw.click();
  await expect(sw).toHaveText("EN");
});

// C8, C20 (desktop): every page lines its title up with its content on one of
// two columns, and its header sticks below the top menu instead of under it.
test("desktop: page titles line up on one of two columns; headers stay below the top menu (C8, C20)", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "computers only (phones are full width)");
  await signInAs(page, "alice");
  // A tablet (the columns fill the screen; the audit of 11 Dec found titles
  // 16px right of the content there) and a computer.
  for (const width of [820, 1280]) {
  await page.setViewportSize({ width, height: 600 });
  // Content starts 16px inside a 1152px (wide) or 768px (narrow) centred column.
  const ALLOWED = [Math.max(0, (width - 1152) / 2) + 16, Math.max(0, (width - 768) / 2) + 16];
  for (const path of ["/home", "/browse", "/events", "/wishlist", "/messages", "/chat/1", "/profile", "/settings", "/u/bob", "/events/1", "/sell"]) {
    await page.goto(path);
    // Home has a banner instead of a page header; its content uses the wide column.
    if (path === "/home") {
      await expect(page.locator(".page-col-wide")).toHaveCount(1);
      continue;
    }
    await expect(page.locator("[data-page-header]"), `${path} has the page header`).toHaveCount(1);
    await expect(page.locator(".page-col-wide, .page-col-narrow").first()).toBeVisible();
    const measure = () => page.locator(".page-col-wide, .page-col-narrow").evaluateAll((els) =>
      els.filter((e) => e.getBoundingClientRect().width > 0)
        .map((e) => Math.round(e.getBoundingClientRect().left + parseFloat(getComputedStyle(e).paddingLeft))));
    // (polled: some pages slide their content in)
    await expect.poll(async () => new Set(await measure()).size, { message: `${path} at ${width}px: header and content start at the same place` }).toBe(1);
    const lefts = await measure();
    expect(ALLOWED, `${path} at ${width}px: on one of the two columns`).toContain(lefts[0]);
    // Scrolled down, the header is still fully visible below the 64px top menu.
    await page.mouse.wheel(0, 600);
    await expect.poll(() => page.locator("[data-page-header]").evaluate((e) => Math.round(e.getBoundingClientRect().top)), { message: `${path} header below the top menu` }).toBeGreaterThanOrEqual(64);
  }
  }
});

// Tablets (768px): the Home sidebar was a quarter of the width, so one-word
// Georgian category names were cut off ("ფეხსაცმელები"). Found by the layout
// audit of 11 Dec 2026.
test("tablet: every Home sidebar label fits, in Georgian (C8)", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "a tablet width, run once");
  await page.setViewportSize({ width: 768, height: 900 });
  await signInAs(page, "alice");
  await page.goto("/home");
  const labels = page.locator('[data-testid^="desktop-cat-"], [data-testid^="desktop-type-"]');
  await expect(labels.first()).toBeVisible();
  const cut = await labels.evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText));
  expect(cut, "labels wider than their button").toEqual([]);
});

test("your own profile shows the same numbers as your public page (C17)", async ({ page }) => {
  await signInAs(page, "alice");
  await page.goto("/u/alice");
  const pub = page.getByTestId("profile-stats");
  await expect(pub).toContainText(/\d/);
  const publicText = (await pub.innerText()).replace(/\s+/g, " ").trim();
  await page.goto("/profile");
  const own = page.getByTestId("profile-stats");
  await expect.poll(async () => (await own.innerText()).replace(/\s+/g, " ").trim()).toBe(publicText);
});

// C24: a back arrow on a page opened from outside Cosmeo (a shared link) must
// not leave the site; it goes to the page's natural parent instead.
for (const [path, parent] of [["/settings", "/profile"], ["/wishlist", "/profile"], ["/u/bob", "/home"], ["/events/1", "/events"]]) {
  test(`back arrow on ${path} opened from outside stays on Cosmeo (C24)`, async ({ page }) => {
    await page.goto("about:blank"); // a page of another site before this one
    await signInAs(page, "alice"); // after it: the sign-in script can't run on about:blank
    await page.goto(path);
    await page.getByRole("button", { name: new RegExp(`^(${ka.goBack}|${ka.wl_back})$`) }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`${parent}$`));
  });
}

// P15: a signed-in member who opened /login (an old bookmark, the browser's
// back button) saw the sign-in form again. They go where signing in would
// take them instead. (Signing out still lands on /login: auth.spec.mjs.)
test("signed-in member opening /login goes to Home (P15)", async ({ page }) => {
  await signInAs(page, "alice");
  await page.goto("/login");
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByTestId("input-login-email")).toHaveCount(0);
});

// P9: on a 360 px phone the Home "see all" link next to "upcoming events"
// wrapped onto two lines (45 px tall in Georgian). It stays on one line.
test("Home: the events 'see all' link stays on one line on narrow phones (P9)", async ({ page }) => {
  await signInAs(page, "alice");
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 780 });
    await page.goto("/home");
    const link = page.getByTestId("home-events").locator('a[href="/events"]');
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box.height, `${width} px: one line (about 23 px), not two`).toBeLessThan(32);
  }
});

// P10: the search hint was cut mid-word on phones (Georgian 270 px of text in
// a 230 px box at 360 px; English at 320 px). A shorter hint fits at 320 px.
test("Home and catalog: the search hint fits its box on a 320 px phone, both languages (P10)", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await signInAs(page, "alice");
  for (const lang of ["ka", "en"]) {
    for (const path of ["/home", "/browse"]) {
      await page.goto(path);
      await page.evaluate((l) => localStorage.setItem("kosmeo_lang", l), lang);
      await page.reload();
      const input = page.locator("input[placeholder]").filter({ visible: true }).first();
      await expect(input).toBeVisible();
      const fits = await input.evaluate((el) => {
        const before = el.value;
        el.value = el.placeholder;
        const ok = el.scrollWidth <= el.clientWidth;
        el.value = before;
        return { ok, hint: el.placeholder };
      });
      expect(fits.ok, `${lang} ${path}: "${fits.hint}" fits`).toBe(true);
    }
  }
});

// P11: the filter chips scroll sideways, but nothing showed there were more.
// Both chip rows now fade out at the end edge, and the end padding is wider
// than the fade, so the last chip is fully visible once scrolled to the end.
test("catalog and Home chip rows fade at the edge, and the last chip is clear at the end (P11)", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signInAs(page, "alice");
  for (const [path, rowTestId] of [["/browse", "chip-row-filters"], ["/home", "chip-row-categories"]]) {
    await page.goto(path);
    const row = page.getByTestId(rowTestId);
    await expect(row).toBeVisible();
    const r = await row.evaluate((el) => {
      const cs = getComputedStyle(el);
      const mask = `${cs.maskImage} ${cs.webkitMaskImage}`;
      const more = el.scrollWidth > el.clientWidth;
      el.scrollLeft = el.scrollWidth;
      const last = el.lastElementChild.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return { mask, more, gap: Math.round(box.right - last.right) };
    });
    expect(r.more, `${path}: the row really scrolls at 360 px`).toBe(true);
    expect(r.mask, `${path}: the row fades at the edge`).toContain("linear-gradient");
    expect(r.gap, `${path}: last chip clear of the 24 px fade at the end`).toBeGreaterThanOrEqual(24);
  }
});

// P19: event cards showed the date twice ("21 დეკ" in the badge and
// "21 დეკემბერი" under the title). A one-day event shows the badge only; a
// longer event keeps the line, because the range ("21–23 დეკემბერი") is new.
test("event cards: one-day events show the date once, longer events show the range (P19)", async ({ page }) => {
  await signInAs(page, "alice");
  await page.goto("/events");
  const card = page.locator('[data-testid^="event-card-"]').first();
  await expect(card).toBeVisible();
  // The test event (scripts/test-site.mjs) is one day, with no digits in its
  // name, kind or place: the day number shows once, in the badge.
  expect((await card.innerText()).match(/\d+/g), "the day appears once").toHaveLength(1);
  await expect(card.getByTestId("event-card-dates")).toHaveCount(0);

  await page.route(/\/api\/events$/, async (route) => {
    const res = await route.fetch();
    const list = await res.json();
    const longer = list.map((e) => {
      const end = new Date(`${e.starts_on}T00:00:00Z`);
      end.setUTCDate(end.getUTCDate() + 2);
      return { ...e, ends_on: end.toISOString().slice(0, 10) };
    });
    await route.fulfill({ response: res, json: longer });
  });
  await page.goto("/events");
  const dates = page.locator('[data-testid^="event-card-"]').first().getByTestId("event-card-dates");
  await expect(dates).toBeVisible();
  await expect(dates).toContainText("–");
});

// P28: on computers an open chat (/chat/<id>) is part of Messages (it sits in
// the messenger, P27), but the top menu underlined nothing there.
test("computer menu: Messages is the current page in an open chat too (P28)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signInAs(page, "bob");
  const messages = page.getByTestId("desktop-nav-messages");
  for (const path of ["/messages", "/chat/1"]) {
    await page.goto(path);
    await expect(messages, `${path}: Messages is current`).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("desktop-nav").locator('[aria-current="page"]'), `${path}: only one current link`).toHaveCount(1);
  }
  await page.goto("/home");
  await expect(messages).not.toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("desktop-nav-home")).toHaveAttribute("aria-current", "page");
});
