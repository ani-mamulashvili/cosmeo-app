// Runs once before the browser tests, after the test site is up: signs each
// test account in ONCE through the API and saves the login tokens for the
// tests (the site allows 10 sign-ins per 15 minutes, so the tests must not
// sign in for every page). The tokens only work on this run's test site.
import fs from "node:fs";
import path from "node:path";
import { TEST_ACCOUNTS } from "../../scripts/test-site-data.mjs";
import { TOKENS_FILE } from "./paths.mjs";

export default async function globalSetup(config) {
  const base = config.projects[0].use.baseURL;
  const tokens = {};
  for (const [name, a] of Object.entries(TEST_ACCOUNTS)) {
    // The admin signs in through the admin gate (an admin session).
    const route = name === "owner" ? "/api/auth/admin/login" : "/api/auth/login";
    const res = await fetch(base + route, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: a.email, password: a.password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) throw new Error(`Test sign-in for ${name} failed: ${res.status} ${JSON.stringify(data)}`);
    tokens[name] = data.token;
  }
  fs.mkdirSync(path.dirname(TOKENS_FILE), { recursive: true });
  fs.writeFileSync(TOKENS_FILE, JSON.stringify(tokens));
}
