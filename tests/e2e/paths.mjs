import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
// Login tokens of this run's test site (git-ignored; useless after the run,
// because every run starts a fresh test database).
export const TOKENS_FILE = path.join(REPO, "tests", "e2e", ".auth", "tokens.json");
