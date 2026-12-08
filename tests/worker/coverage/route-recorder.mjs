// Route coverage recorder (TESTS ONLY). Loaded with `node --import` by
// tests/worker/run-all.mjs into every Worker test suite. It changes nothing in
// worker/ and nothing in how requests are handled: it wraps each handler as
// Hono's router stores it, counts the calls and the response status, and
// writes the counts to COSMEO_ROUTE_COVERAGE_DIR when the suite ends.
// tests/worker/coverage/report.mjs turns the files into the endpoint report.
import fs from "node:fs";
import path from "node:path";
import { SmartRouter } from "hono/router/smart-router";

const DIR = process.env.COSMEO_ROUTE_COVERAGE_DIR;
const hits = new Map(); // "GET /api/x" → { calls, statuses: { "200": n, … } }

const originalAdd = SmartRouter.prototype.add;
SmartRouter.prototype.add = function add(method, routePath, handler) {
  // ALL = middleware (`.use`) and catch-alls (`.all`): not endpoints.
  if (DIR && method !== "ALL" && Array.isArray(handler) && typeof handler[0] === "function") {
    const key = `${method} ${routePath}`;
    const inner = handler[0];
    const wrapped = async (c, next) => {
      const rec = hits.get(key) || { calls: 0, statuses: {} };
      hits.set(key, rec);
      rec.calls++;
      try {
        const res = await inner(c, next);
        const status = res instanceof Response ? res.status : c.res?.status;
        if (status) rec.statuses[status] = (rec.statuses[status] || 0) + 1;
        return res;
      } catch (err) {
        rec.statuses.thrown = (rec.statuses.thrown || 0) + 1;
        throw err;
      }
    };
    handler = [wrapped, ...handler.slice(1)];
  }
  return originalAdd.call(this, method, routePath, handler);
};

if (DIR) {
  process.on("exit", () => {
    fs.mkdirSync(DIR, { recursive: true });
    const suite = path.basename(process.argv[1] || "unknown", ".mjs");
    const file = path.join(DIR, `${suite}-${process.pid}.json`);
    fs.writeFileSync(file, JSON.stringify({ suite, routes: Object.fromEntries(hits) }, null, 1));
  });
}
