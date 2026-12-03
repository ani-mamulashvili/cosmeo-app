// Runs every Worker test suite one after another (LOCAL ONLY: local D1/R2 via
// wrangler/miniflare in temporary folders; no Cloudflare account, no network
// except Resend calls, which the suites intercept).
//   npm run test:worker            (builds nothing — run `npm run build` first,
//                                   the runtime smoke test serves dist/)
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, "..", "..");
const SUITES = [
  "d1-schema.test.mjs",
  "auth.test.mjs",
  "admin-routes.test.mjs",
  "marketplace.test.mjs",
  "messages.test.mjs",
  "payments.test.mjs",
  "events.test.mjs",
  "community.test.mjs",
  "media-cleanup.test.mjs",
  "translations.test.mjs",
  "site-sweep.test.mjs",
  "bug-review.test.mjs",
  "audit-fixes.test.mjs",
  "batch2.test.mjs",
  "bootstrap-admin.test.mjs",
  "runtime-smoke.test.mjs",
];

if (!fs.existsSync(path.join(REPO, "dist", "index.html"))) {
  console.error("dist/ is missing — run `npm run build` first (the runtime smoke test serves it).");
  process.exit(1);
}

let failed = 0;
for (const suite of SUITES) {
  console.log(`\n━━━ ${suite} ━━━`);
  const r = spawnSync(process.execPath, [path.join(HERE, suite), REPO], {
    cwd: REPO,
    stdio: "inherit",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });
  if (r.status !== 0) failed++;
}
console.log(`\n${SUITES.length - failed} of ${SUITES.length} suites passed.`);
process.exit(failed ? 1 : 0);
