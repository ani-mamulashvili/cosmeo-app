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
import { spawnSync } from "node:child_process";
import { REPO, TOKENS_FILE, SITE_STATE } from "./paths.mjs";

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

// ── email links and local data (tests/e2e/journeys-more.spec.mjs) ──────────
// The local site prints emails instead of sending them (APP_ENV=development,
// EMAIL_LOG_BODIES=true); scripts/test-site.mjs keeps that output in
// <test database>/site.log. Returns the newest link to `pathPart` in an
// email to `to`, waiting up to 15 s for it to be written.
export async function emailLink(to, pathPart) {
  const file = path.join(SITE_STATE, "site.log");
  // pathPart is a plain path such as "/verify-email" (no RegExp characters).
  const re = new RegExp(`https?://\\S+${pathPart}\\?token=[A-Za-z0-9_.-]+`);
  for (let i = 0; i < 60; i++) {
    const log = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    const mails = log.split("📧 DEV EMAIL").slice(1).filter((m) => m.includes(`To:      ${to}`));
    const found = mails.length ? mails.at(-1).match(re) : null;
    if (found) return found[0];
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No email to ${to} with a ${pathPart} link in ${file}`);
}

// Runs one SQL statement on THIS run's local test database (never Cloudflare:
// --local and the run's own folder). Only for data no page can create.
export function localSql(command) {
  const wrangler = path.join(REPO, "node_modules", "wrangler", "bin", "wrangler.js");
  const r = spawnSync(process.execPath, [wrangler, "d1", "execute", "DB", "--local", "--persist-to", SITE_STATE, "--json", "--command", command],
    { cwd: REPO, encoding: "utf8", env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" } });
  if (r.status !== 0) throw new Error(`local SQL failed: ${r.stderr || r.stdout}`);
  const out = JSON.parse(r.stdout.slice(r.stdout.indexOf("[")));
  return out[0]?.results || [];
}

// Signs a page in with a token the test got itself (a new account).
export async function signInWithToken(page, value) {
  await page.addInitScript((tok) => {
    if (sessionStorage.getItem("e2e_signed_in")) return;
    sessionStorage.setItem("e2e_signed_in", "1");
    localStorage.setItem("kosmeo_token", tok);
    localStorage.removeItem("kosmeo_session_scope");
  }, value);
}
