// Browser tests (Playwright): real pages in a real browser, against the
// LOCAL test site (scripts/test-site.mjs), which this config starts with a
// fresh database for every run. Nothing touches Cloudflare or production.
//   npm run test:e2e
// Locally the tests use the Microsoft Edge already installed on Windows, so
// no browser download is needed. CI (Linux) installs Playwright's Chromium.
import { defineConfig, devices } from "@playwright/test";

// Not 8790, so a test site you opened by hand can stay running. E2E_PORT
// moves a run to another port (and its own database and login file), so two
// runs at the same time don't collide: E2E_PORT=8801 npm run test:e2e
const PORT = Number(process.env.E2E_PORT) || 8791;
const READY_PORT = PORT + 1; // answers once the test data has been added
const inCI = Boolean(process.env.CI);
const browser = inCI ? {} : { channel: "msedge" };

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.mjs",
  // One shared test database: tests run one after another so their data
  // never collides. Each test is written to pass when run again.
  workers: 1,
  fullyParallel: false,
  // A failing test fails: no automatic retries that could hide a real bug.
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  forbidOnly: inCI,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  globalSetup: "./tests/e2e/global-setup.mjs",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], ...browser, viewport: { width: 1280, height: 800 } } },
    // 360px wide: the narrowest common phone (many Android phones). Wider
    // test phones (e.g. 412px) hid the toast bug SW2, which needs < 416px.
    { name: "phone", use: { ...devices["Pixel 7"], ...browser, viewport: { width: 360, height: 780 } } },
  ],
  webServer: {
    command: `node scripts/test-site.mjs --port ${PORT} --ready-port ${READY_PORT}`,
    url: `http://127.0.0.1:${READY_PORT}`,
    timeout: 240_000,
    reuseExistingServer: false,
    stdout: "ignore",
    stderr: "pipe",
  },
});
