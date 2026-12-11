// Makes the fault runner's working copy a throw-away git repository (TESTS
// ONLY, tests/faults/fault-check.mjs), so the safeguards that list files with
// git (the secret scan, the protection check) see the same files as in a real
// checkout.
//
// The copy's node_modules is a LINK to the real folder (a junction on
// Windows, a symlink elsewhere). The project's .gitignore says
// "node_modules/", which matches folders only: on Linux git saw the symlink as
// a file and tracked it, the secret scan then tried to read the folder
// (EISDIR) and its control run failed, so three secret faults went unproven
// (found on the first GitHub run, 11 Dec 2026). Here the link is ignored by
// name, in this copy's own .git/info/exclude only (never the project's
// .gitignore), and the snapshot is refused if git can still see it.
// Tested by tests/worker/protection.test.mjs P14.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export function gitSnapshot(dir) {
  const g = (...a) => execFileSync("git", ["-c", "user.name=fault-check", "-c", "user.email=fault-check@localhost", "-c", "core.autocrlf=false", ...a], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  g("init", "-q");
  fs.mkdirSync(path.join(dir, ".git", "info"), { recursive: true });
  fs.appendFileSync(path.join(dir, ".git", "info", "exclude"), "\n# the linked node_modules (a symlink is not a folder to git)\n/node_modules\n");
  g("add", "-A");
  g("commit", "-q", "-m", "fault-check snapshot");
  const seen = g("ls-files", "-co", "--exclude-standard").split("\n").filter((f) => f === "node_modules" || f.startsWith("node_modules/"));
  if (seen.length) throw new Error(`fault-check copy: git in the copy still sees the linked node_modules (${seen.slice(0, 3).join(", ")}), so a safeguard would read it as a file`);
}
