// Shared helpers for the browser tests.
//  - `test`: Playwright's test, plus a check that the page logged no errors
//    (uncaught exceptions or console errors). Expected ones (e.g. the 401 of
//    a wrong password) are allowed per test with allowConsoleErrors().
//  - signInAs(page, "alice"): uses the token saved by global-setup.mjs, so no
//    extra sign-in is spent (the site allows 10 per 15 minutes).
//  - ka / en: the site's own texts, so tests follow wording changes.
import fs from "node:fs";
import path from "node:path";
import { test as base, expect } from "@playwright/test";
import { REPO, TOKENS_FILE } from "./paths.mjs";

export { expect };
export const ka = JSON.parse(fs.readFileSync(path.join(REPO, "src/locales/ka/translation.json"), "utf8"));
export const en = JSON.parse(fs.readFileSync(path.join(REPO, "src/locales/en/translation.json"), "utf8"));

const allowed = new WeakMap();
export function allowConsoleErrors(page, ...patterns) {
  allowed.set(page, [...(allowed.get(page) || []), ...patterns]);
}

export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(`page error: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
    await use(page);
    const ok = allowed.get(page) || [];
    expect(errors.filter((e) => !ok.some((re) => re.test(e))), "no unexpected errors in the browser console").toEqual([]);
  },
});

export function token(who) {
  return JSON.parse(fs.readFileSync(TOKENS_FILE, "utf8"))[who];
}

export async function signInAs(page, who) {
  const value = token(who);
  if (!value) throw new Error(`No saved test login for ${who}`);
  // Only once per test (each test starts with empty storage): later pages
  // keep whatever session the site itself saved, e.g. the fresh one after a
  // password change.
  await page.addInitScript(([tok, admin]) => {
    if (sessionStorage.getItem("e2e_signed_in")) return;
    sessionStorage.setItem("e2e_signed_in", "1");
    localStorage.setItem("kosmeo_token", tok);
    if (admin) localStorage.setItem("kosmeo_session_scope", "admin");
    else localStorage.removeItem("kosmeo_session_scope");
  }, [value, who === "owner"]);
}

export const isPhone = (testInfo) => testInfo.project.name === "phone";
