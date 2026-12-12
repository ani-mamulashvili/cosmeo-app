import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
// Login tokens of this run's test site (git-ignored; useless after the run,
// because every run starts a fresh test database). One file per port, so two
// runs at the same time (E2E_PORT, playwright.config.js) keep their own.
const PORT = process.env.E2E_PORT || "8791";
export const TOKENS_FILE = path.join(REPO, "tests", "e2e", ".auth", PORT === "8791" ? "tokens.json" : `tokens-${PORT}.json`);
// This run's local test database folder (scripts/test-site.mjs STATE): the
// browser tests read the email links the site prints (site.log) and add
// rows that no page can create (payments) with local SQL.
export const SITE_STATE = path.join(REPO, ".wrangler", `test-site-${PORT}`);
