// One `npm run test:worker` at a time per folder (TESTS ONLY).
//
// run-all.mjs deletes coverage/worker/ when it starts and the raw V8 files
// when it ends. Two runs in the same folder therefore deleted each other's
// coverage data and both coverage gates failed (found 10 Dec 2026). The lock
// is taken BEFORE anything is deleted; a second run stops with a clear
// message instead. Separate folders (git worktrees, the fault runner's
// temporary copies) each have their own lock, so they can still run side by
// side. A lock left behind by a run that has ended (killed, crashed) is stale
// and is taken over. Tested by tests/worker/protection.test.mjs P10.
import fs from "node:fs";
import path from "node:path";

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

export function acquireRunLock(lockFile) {
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  const mine = JSON.stringify({ pid: process.pid, started: new Date().toISOString() });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(lockFile, mine, { flag: "wx" }); // fails if the file exists
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        try { if (JSON.parse(fs.readFileSync(lockFile, "utf8")).pid === process.pid) fs.rmSync(lockFile, { force: true }); } catch { /* already gone */ }
      };
      process.on("exit", release);
      return { release };
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let holder = null;
      try { holder = JSON.parse(fs.readFileSync(lockFile, "utf8")); } catch { /* unreadable: treat as stale */ }
      if (holder && alive(holder.pid) && holder.pid !== process.pid) {
        throw new Error(`Another test:worker run is already running in this folder (process ${holder.pid}, started ${holder.started}). ` +
          `Two runs in one folder delete each other's coverage data. Wait for it to finish, or use a separate git worktree. Lock: ${lockFile}`);
      }
      if (holder && holder.pid === process.pid) {
        throw new Error(`test:worker is already running in this folder (this process, ${holder.pid}, holds the lock). Lock: ${lockFile}`);
      }
      fs.rmSync(lockFile, { force: true }); // stale: its run has ended
    }
  }
  throw new Error(`Could not take the test:worker lock ${lockFile}`);
}
