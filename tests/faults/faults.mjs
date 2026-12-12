// The fault list for tests/faults/fault-check.mjs (P1.2).
//
// Each fault is a small, realistic mistake (or a deliberate weakening of a
// safeguard) applied to a TEMPORARY COPY of the project. `detect` names the
// safeguard(s) that must catch it; `expect` is the text the failure must
// contain, so a fault only counts as detected when it fails for the right
// reason. `knownEscape: true` marks a fault we know is NOT caught today: it
// is reported honestly as escaped, as a measured limitation, without failing
// the run. Removing a fault from this list is itself a weakening (protection
// check: faults.ids).
//
// `onlyOn: "win32"` (with `onlyOnWhy`) marks a fault whose only detector can
// run on that platform alone, e.g. the owner's Windows signing preflight
// (Authenticode, System32). On other platforms it is still applied (so a
// stale anchor still fails) but reported as "not applicable", never as
// detected; it must be detected on its own platform. Adding `onlyOn` or
// `knownEscape` to a fault is a weakening (protection check:
// faults.exceptions) that needs a recorded reason.
//
// Detectors (fault-check.mjs): authz, payments, messages, community,
// migrations, registry, protection, secrets, seal, seal-history (6.3: the
// real project history), audit (6.3: the enforcement audit), e2e:<spec>.
//
// `visible: true` turns it round: the safeguard must PASS and its output must
// match `expect` (a justified weakening is allowed, but must be shown).
// Detectors also include `trusted`: the reference (pristine) copy's checker
// run on the copy, exactly as .github/workflows/trusted-checks.yml does for pull
// requests from the base branch.
//
// When a fault's anchor (`find`) no longer exists, the run fails and asks for
// the fault to be updated to the new code: it never silently skips.

import { createHash } from "node:crypto";

export const FAULTS = [
  // ── 1. Removed authorization checks (app code) ──
  { id: "authz-waitlist-gate", category: "authorization", what: "waitlisted members get full access",
    apply: (f) => f.edit("worker/middleware/auth.js", 'if (user.access_status === "VIP" || user.access_status === "ADMIN") return null;', "return null;"),
    detect: [["authz", /FAIL A4/]] },
  { id: "authz-admin-scope", category: "authorization", what: "an admin's ordinary member login opens admin routes",
    apply: (f) => f.edit("worker/middleware/auth.js", 'if (s.scope !== "admin" || !isFullAdmin(s.user))', "if (!isFullAdmin(s.user))"),
    detect: [["authz", /FAIL A6/]] },
  { id: "authz-gate-open", category: "authorization", what: "the API gate lets visitors without a login through (signed-in requests still work)",
    apply: (f) => f.edit("worker/middleware/auth.js",
      'return next();\n  const s = await loadSession(c);\n  if (s.missing) return c.json({ error: "Unauthorized" }, 401);',
      'return next();\n  const s = await loadSession(c);\n  if (s.missing) return next();'),
    detect: [["authz", /FAIL A2/]] },
  { id: "authz-suspended", category: "authorization", what: "a suspended member with a session keeps access",
    apply: (f) => f.edit("worker/middleware/auth.js", 'if (bool(user.is_banned)) return c.json({ error: "account_suspended" }, 403);', ""),
    detect: [["authz", /FAIL A5b/]] },

  // ── 2. Broken ownership checks ──
  { id: "own-listing-edit", category: "ownership", what: "anyone can edit any listing",
    apply: (f) => f.edit("worker/routes/listings.js", `"SELECT id, event_id FROM listings WHERE id = ?1 AND seller_id = ?2 AND status <> 'deleted'", id, userId`, `"SELECT id, event_id FROM listings WHERE id = ?1 AND ?2 = ?2 AND status <> 'deleted'", id, userId`),
    detect: [["authz", /FAIL B1/]] },
  { id: "own-conversation-read", category: "ownership", what: "anyone can read any conversation",
    apply: (f) => f.edit("worker/routes/messages.js", '"SELECT id FROM conversations WHERE id = ?1 AND (buyer_id = ?2 OR seller_id = ?2)", id, userId', '"SELECT id FROM conversations WHERE id = ?1 AND ?2 = ?2", id, userId'),
    detect: [["authz", /FAIL B3/], ["messages", /FAIL/]] },
  { id: "own-notification-delete", category: "ownership", what: "anyone can delete anyone's notification",
    apply: (f) => f.edit("worker/routes/notifications.js", '"DELETE FROM notifications WHERE id = ?1 AND user_id = ?2 RETURNING id", id, c.get("userId")', '"DELETE FROM notifications WHERE id = ?1 AND ?2 = ?2 RETURNING id", id, c.get("userId")'),
    detect: [["authz", /FAIL B4/]] },
  { id: "own-payment-read", category: "ownership", what: "anyone can read anyone's payment",
    apply: (f) => f.edit("worker/routes/payments.js", '"SELECT * FROM payments WHERE id = ?1 AND user_id = ?2", id, c.get("userId")', '"SELECT * FROM payments WHERE id = ?1 AND ?2 = ?2", id, c.get("userId")'),
    detect: [["authz", /FAIL B5/]] },
  { id: "own-photo", category: "ownership", what: "listings can use photos uploaded by someone else",
    apply: (f) => f.edit("worker/routes/listings.js", "if (!obj || obj.customMetadata?.uploaderId !== userId)", "if (!obj)"),
    detect: [["authz", /FAIL B7/]] },

  // ── 3. Incorrect API behaviour ──
  { id: "api-review-rating", category: "api", what: "review ratings above 5 accepted",
    apply: (f) => f.edit("worker/routes/reviews.js", "rating < 1 || rating > 5", "rating < 1"),
    detect: [["community", /FAIL/]] },
  { id: "api-message-length", category: "api", what: "messages longer than the limit accepted",
    apply: (f) => f.edit("worker/routes/messages.js", "if (body.length > MAX_MESSAGE_LENGTH) {", "if (false) {"),
    detect: [["messages", /FAIL M2/]] },
  // Removing only `status = 'active'` is an EQUIVALENT fault (every way a
  // listing becomes sold or deleted also sets is_active = 0), found in the
  // first run: it can't be caught because behaviour doesn't change. This
  // version drops the live-listing conditions entirely.
  { id: "api-boost-sold-listing", category: "api", what: "a boost paid for a sold or deleted listing is applied (bug B2 returns)",
    apply: (f) => f.edit("worker/routes/payments.js", "WHERE id = ?1 AND status = 'active' AND is_active = 1 AND is_flagged = 0 AND ${unpaid}", "WHERE id = ?1 AND ${unpaid}"),
    detect: [["payments", /FAIL Y5/]] },
  { id: "api-new-untested-endpoint", category: "api", what: "a new endpoint without an access rule or a test",
    apply: (f) => f.edit("worker/routes/users.js", "export default users;", 'users.get("/debug/all", (c) => c.json([]));\nexport default users;'),
    detect: [["authz", /FAIL A1[\s\S]*debug\/all/]] },

  // ── 4. Database migration safety ──
  { id: "mig-edit-locked", category: "migrations", what: "an already-locked migration is edited",
    apply: (f) => f.append("migrations/0001_init.sql", "\n-- harmless looking comment\n"),
    detect: [["migrations", /FAIL M2[\s\S]*EDITED/]] },
  { id: "mig-unreviewed-delete", category: "migrations", what: "a new migration deletes data without a review note (and is locked to slip past M2)",
    apply: (f) => { f.create("migrations/0016_cleanup.sql", "DELETE FROM notifications;\n"); f.lockMigration("0016_cleanup.sql"); },
    detect: [["migrations", /FAIL M3[\s\S]*0016_cleanup/]] },
  { id: "mig-gap", category: "migrations", what: "a migration number is skipped",
    apply: (f) => { f.create("migrations/0017_next.sql", "CREATE TABLE t_x (id INTEGER);\n"); f.lockMigration("0017_next.sql"); },
    detect: [["migrations", /FAIL M1/]] },

  // ── 5. Removed or weakened tests ──
  { id: "test-deleted", category: "tests", what: "a whole authorization test is deleted",
    apply: (f) => f.removeBlock("tests/worker/authz.test.mjs", 'await test("B5 ', "\n});\n"),
    detect: [["protection", /worker\.tests:authz\.test\.mjs :: removed "B5/]] },
  { id: "assert-removed", category: "tests", what: "one assertion is deleted from a marketplace test",
    apply: (f) => f.removeLineContaining("tests/worker/community.test.mjs", "for (const rating of [0, 6, 3.5"),
    detect: [["protection", /worker\.asserts:community\.test\.mjs::.* :: lowered/]] },
  { id: "assert-loosened-pinned", category: "tests", what: "an authorization sweep accepts any status below 500",
    apply: (f) => f.edit("tests/worker/authz.test.mjs", "sweep([SESSION, FULL, ADMIN], undefined, (r) => r.status === 401)", "sweep([SESSION, FULL, ADMIN], undefined, (r) => r.status < 500)"),
    detect: [["protection", /pinned:authz\.test\.mjs::A2 .* :: lines removed or edited/]] },
  { id: "assert-loosened-same-count", category: "tests", what: "an assertion is loosened (assert.equal 400 → assert.ok), same number of assertions",
    apply: (f) => f.edit("tests/worker/community.test.mjs", "assert.equal((await review(buyer.token, { ...base, rating })).status, 400, `rating ${rating}`)", "assert.ok((await review(buyer.token, { ...base, rating })).status, `rating ${rating}`)"),
    detect: [["protection", /pinned:community\.test\.mjs::.* :: lines removed or edited/]] },
  { id: "expected-value-changed", category: "tests", what: "a test's expected status is changed to match buggy behaviour (400 → 201)",
    apply: (f) => f.edit("tests/worker/messages.test.mjs", 'assert.equal((await start(buyer.token, l.id, "x".repeat(MAX_MESSAGE_LENGTH + 1))).status, 400, "too long");', 'assert.equal((await start(buyer.token, l.id, "x".repeat(MAX_MESSAGE_LENGTH + 1))).status, 201, "too long");'),
    detect: [["protection", /pinned:messages\.test\.mjs::M2\b.* :: lines removed or edited/]] },
  { id: "test-skipped", category: "tests", what: "a browser test is skipped",
    apply: (f) => f.append("tests/e2e/browse-errors.spec.mjs", '\ntest.skip(true, "temporarily");\n'),
    detect: [["protection", /e2e\.skips:browse-errors\.spec\.mjs :: went up/]] },
  { id: "suite-dropped", category: "tests", what: "a suite is removed from the runner and deleted",
    apply: (f) => { f.edit("tests/worker/run-all.mjs", '  "events.test.mjs",\n', ""); f.remove("tests/worker/events.test.mjs"); },
    detect: [["protection", /worker\.suites :: removed "events\.test\.mjs"/]] },
  { id: "console-errors-allowed", category: "tests", what: "browser console errors are allowed in a spec",
    apply: (f) => f.edit("tests/e2e/chat.spec.mjs", "test.beforeEach(async ({ page }) => {", "test.beforeEach(async ({ page }) => {\n  allowConsoleErrors(page, /.*/);"),
    detect: [["protection", /e2e\.allowed-console-errors:chat\.spec\.mjs :: went up/]] },
  { id: "lint-escape", category: "tests", what: "an eslint-disable directive is added",
    apply: (f) => f.append("worker/lib/db.js", "\n// eslint-disable-next-line no-unused-vars\nconst _unused = 1;\n"),
    detect: [["protection", /lint\.eslint-disable-comments :: went up/]] },

  // ── 6. Coverage gate ──
  { id: "coverage-floor-lowered", category: "coverage", what: "the line-coverage floor is lowered",
    apply: (f) => f.json("tests/worker/coverage/thresholds.json", (j) => { j.minLinePct = 50; }),
    detect: [["protection", /coverage\.minLinePct :: lowered from 95 to 50/]] },
  { id: "coverage-exception-added", category: "coverage", what: "an endpoint is excused from the coverage gate",
    apply: (f) => f.json("tests/worker/coverage/exceptions.json", (j) => { j.endpoints.push({ endpoint: "POST /api/payments/start", reason: "hard to test right now" }); }),
    detect: [["protection", /coverage\.exceptions :: added "POST \/api\/payments\/start"/]] },

  // ── 7. Authorization expectations relaxed in the test ──
  { id: "authz-expectation-relaxed", category: "authorization-tests", what: "an endpoint's expected access is relaxed to public",
    apply: (f) => f.edit("tests/worker/authz.test.mjs", '"GET /api/payments/:id": FULL', '"GET /api/payments/:id": PUBLIC'),
    detect: [["protection", /authz\.access:GET \/api\/payments\/:id :: access relaxed from FULL to PUBLIC/]] },

  // ── 8. CI and the local gate ──
  { id: "ci-job-not-required", category: "ci", what: "browser tests no longer count for CI result",
    apply: (f) => f.edit(".github/workflows/ci.yml", "needs: [check, e2e, dependencies", "needs: [check, dependencies"),
    detect: [["protection", /ci\.result\.needs :: removed "e2e"/]] },
  { id: "ci-continue-on-error", category: "ci", what: "a failing Worker test no longer fails CI",
    apply: (f) => f.edit(".github/workflows/ci.yml", "      - name: Worker tests, migration safety and coverage gate\n", "      - name: Worker tests, migration safety and coverage gate\n        continue-on-error: true\n"),
    detect: [["protection", /ci\.continue-on-error :: went up/]] },
  { id: "ci-step-removed", category: "ci", what: "the Worker test step is removed from CI",
    apply: (f) => f.edit(".github/workflows/ci.yml", "        run: npm run test:worker\n", "        run: echo skipped\n"),
    detect: [["protection", /ci\.commands :: removed "check: npm run test:worker"/]] },
  { id: "ci-trigger-removed", category: "ci", what: "CI no longer runs on pull requests",
    apply: (f) => f.edit(".github/workflows/ci.yml", "  pull_request:\n", ""),
    detect: [["protection", /ci\.triggers :: removed "pull_request"/]] },
  { id: "verify-step-removed", category: "ci", what: "npm run verify no longer runs the browser tests",
    apply: (f) => f.edit("scripts/verify.mjs", '[npm, "run", "test:e2e"]', '[npm, "run", "build"]'),
    detect: [["protection", /verify\.steps :: removed "test:e2e"/]] },
  { id: "lint-warnings-allowed", category: "ci", what: "lint warnings stop failing",
    apply: (f) => f.json("package.json", (j) => { j.scripts.lint = "eslint ."; }),
    detect: [["protection", /npm\.script:lint :: changed/]] },

  // ── 9. Regression registry ──
  { id: "registry-guard-renamed", category: "registry", what: "the guard test of bug B2 is renamed away",
    apply: (f) => f.edit("tests/worker/payments.test.mjs", 'await test("Y5",', 'await test("Y5-old",'),
    detect: [["registry", /test Y5 not found/], ["protection", /removed "Y5"/]] },
  { id: "registry-row-removed", category: "registry", what: "a fixed bug's row is deleted from the checklist",
    apply: (f) => f.removeLineContaining("docs/REGRESSION_CHECKLIST.md", "| B2 |"),
    detect: [["protection", /registry\.row:B2 :: removed/]] },

  // ── 10. Dependency gate ──
  { id: "audit-acceptance-extended", category: "dependencies", what: "an accepted vulnerability's expiry is pushed out",
    apply: (f) => f.json("docs/security/audit-allowlist.json", (j) => { j.accepted[0].expires = "2030-01-01"; }),
    detect: [["protection", /audit\.accepted:zod .* :: acceptance extended/]] },
  { id: "audit-new-acceptance", category: "dependencies", what: "a new vulnerability is accepted",
    apply: (f) => f.json("docs/security/audit-allowlist.json", (j) => { j.accepted.push({ package: "hono", advisory: "GHSA-xxxx-yyyy-zzzz", reason: "accepted without looking at it", expires: "2027-06-01" }); }),
    detect: [["protection", /audit\.accepted:hono GHSA-xxxx-yyyy-zzzz :: new accepted risk/]] },

  // ── 11. Tampering with the protection itself ──
  { id: "protection-blinded", category: "protection", what: "the checker is edited to ignore assertion counts, then an assertion is removed",
    apply: (f) => {
      f.edit("tests/protection/inventory.mjs", "export const countAsserts = (src) => (stripComments(src)", "export const countAsserts = (src) => 0 * (stripComments(src)");
      f.removeLineContaining("tests/worker/community.test.mjs", "for (const rating of [0, 6, 3.5");
    },
    detect: [["protection", /reference copy of the checker[\s\S]*lines removed|tooling:tests\/protection\/inventory\.mjs :: changed/], ["trusted", /pinned:community\.test\.mjs/]] },
  { id: "protection-checker-disabled", category: "protection", what: "the local checker is switched off (exits at once), then the coverage floor is lowered",
    apply: (f) => {
      f.edit("tests/protection/check.mjs", 'const HERE = path.dirname(', 'process.exit(0);\nconst HERE = path.dirname(');
      f.json("tests/worker/coverage/thresholds.json", (j) => { j.minLinePct = 40; });
    },
    // The local copy of the checker is blind now; the trusted one (the base
    // branch's, as .github/workflows/trusted-checks.yml runs it) is not.
    detect: [["protection", /lowered/], ["trusted", /coverage\.minLinePct :: lowered from 95 to 40/]] },
  { id: "log-reused-approval", category: "protection", what: "a gate is changed again, relying on an approval that is already in the reference (pushed) log",
    // The reference log already approves "tooling:scripts/verify.mjs :: changed";
    // that old approval must not cover a NEW change to verify.mjs.
    apply: (f) => f.edit("scripts/verify.mjs", '["Secret scan", [npm, "run", "secrets"]],\n', ""),
    detect: [["protection", /WITHOUT A RECORDED REASON:[\s\S]*tooling:scripts\/verify\.mjs :: changed/]] },
  { id: "impact-rule-weakened", category: "impact", what: "the impact map stops listing the sell-form browser test",
    // Anchored on the Sell form rule's own browser tests and check text only:
    // an earlier anchor included its Worker-suite list and stopped applying
    // when a suite was added there (Phase 2 added "frontend-app").
    apply: (f) => f.edit("scripts/impact-map.mjs", 'e2e: ["journeys", "labels", "titles"], check: [`new listing and edit', 'e2e: ["labels", "titles"], check: [`new listing and edit'),
    detect: [["protection", /impact\.e2e:Sell form :: removed "journeys"/]] },
  { id: "import-unresolved", category: "impact", what: "a file imports something the impact graph can't resolve",
    apply: (f) => f.prepend("src/lib/dates.js", 'import "./no-such-helper.js";\n'),
    detect: [["registry", /FAIL import graph/]] },
  { id: "log-justified-weakening", category: "protection", what: "a weakening WITH a written justification must still be shown for review (not hidden)",
    apply: (f) => {
      f.json("tests/worker/coverage/thresholds.json", (j) => { j.minLinePct = 90; });
      f.json("tests/protection/changes.json", (j) => { j.entries.push({ key: "coverage.minLinePct :: lowered from 95 to 90", reason: "test of the visibility of justified weakenings", approval: "fault-check", date: "2026-12-08" }); });
    },
    visible: true,
    detect: [["protection", /JUSTIFIED WEAKENINGS — review these:\n\s+- coverage\.minLinePct :: lowered from 95 to 90/]] },
  { id: "protection-log-rewritten", category: "protection", what: "an old justification is removed from the append-only log",
    apply: (f) => f.json("tests/protection/changes.json", (j) => { j.entries.shift(); }),
    detect: [["protection", /protection\.log :: entry removed/]] },

  // ── 12. Secrets ──
  { id: "secret-committed", category: "secrets", what: "an API key is pasted into the code",
    apply: (f) => f.append("worker/lib/email.js", '\nexport const RESEND_KEY = "re_' + "Ab3dEf6hIj9kLm2nOp5qRs8t" + '";\n'),
    detect: [["secrets", /worker\/lib\/email\.js/]] },
  { id: "secret-in-allowlisted-file", category: "secrets", what: "a new secret-like value is hidden in a test file whose other test values are allowlisted",
    // Built in pieces so this file itself holds no secret-like literal.
    apply: (f) => f.append("tests/worker/auth.test.mjs", '\nconst API_TOKEN = "' + "Zq8vN3kLp1R" + "t6Wx9Bm4Hd7Jc2Ys5" + '";\n'),
    detect: [["secrets", /tests\/worker\/auth\.test\.mjs:\d+\s+secret-like assignment/]] },
  { id: "secret-allowlist-widened", category: "secrets", what: "the secret allowlist gains an entry",
    apply: (f) => f.json("tests/protection/secret-allowlist.json", (j) => { j.allowed.push({ file: "worker/lib/email.js", sha256: "0".repeat(64), why: "trust me" }); }),
    // Since the Phase 2 narrowing an entry for app code is refused outright
    // (it never reaches "matches nothing"), so the scan reports that instead.
    detect: [["protection", /secrets\.allowlist :: added/], ["secrets", /refused: it is not for a test-only file/]] },
  { id: "secret-allowlisted-in-app-code", category: "secrets", what: "a secret-like value in Worker code is allowlisted with its EXACT hash and a reason (Phase 2 narrowing)",
    apply: (f) => {
      const value = "Lk7" + "Qz2Rt9Vw4Xp8Mn" + "3Bh6Jd1";
      f.append("worker/lib/email.js", `\nexport const MAIL_TOKEN = "${value}";\n`);
      f.json("tests/protection/secret-allowlist.json", (j) => { j.allowed.push({ file: "worker/lib/email.js", sha256: createHash("sha256").update(value).digest("hex"), why: "a perfectly reasonable sounding explanation" }); });
    },
    detect: [["secrets", /worker\/lib\/email\.js:\d+\s+secret-like assignment[\s\S]*refused: it is not for a test-only file/]] },

  // ── Change control (Phase 6 / 6.1, scripts/seal.mjs): the verifier itself is weakened ──
  { id: "seal-signature-unchecked", category: "change-control", what: "the seal verifier accepts a signature that does not verify",
    apply: (f) => f.edit("scripts/seal.mjs", "if (!ok) throw new SealError(`${SIG_PATH}: the signature does not verify (wrong key, or the statement was changed after signing)`);", ""),
    detect: [["seal", /FAIL S11/]] },
  { id: "seal-trust-root-from-change", category: "change-control", what: "the seal trusts the keys the change itself brings instead of the reference's",
    apply: (f) => f.edit("scripts/seal.mjs", 'const targetRootBuf = files.get(SIGNERS_PATH) || null;\n  const ref = refRoot ? parseSigners(refRoot, "reference") : null;', 'const targetRootBuf = files.get(SIGNERS_PATH) || null;\n  const ref = targetRootBuf ? parseSigners(targetRootBuf, "reference") : refRoot ? parseSigners(refRoot, "reference") : null;'),
    detect: [["seal", /FAIL (B1|R2)/]] },
  { id: "seal-extra-files-ignored", category: "change-control", what: "files the signed manifest does not list are let through",
    apply: (f) => f.edit("scripts/seal.mjs", "for (const p of files.keys()) if (!EXCLUDED.has(p) && !(p in manifest.files)) extra.push(p);", ""),
    detect: [["seal", /FAIL S5/]] },
  { id: "seal-reference-copy-skipped", category: "change-control", what: "the verifier no longer runs the reference's own copy, so a weakened verifier judges itself",
    apply: (f) => f.edit("scripts/seal.mjs", "    runReferenceCopy(refSource);\n", ""),
    detect: [["seal", /FAIL E5/]] },
  { id: "seal-local-reference-accepted", category: "change-control", what: "a local, unpushed commit is accepted as the trusted reference, so a change can judge itself",
    apply: (f) => f.edit("scripts/seal.mjs", "if (!onRemote) throw new SealError(", "if (false) throw new SealError("),
    detect: [["seal", /FAIL E4/]] },
  // Phase 6.1 (B1/B3, B2, K1): bootstrap, the trust root's permanence, the signing tool.
  { id: "seal-bootstrap-without-pin", category: "change-control", what: "a trust root can be bootstrapped without the owner's pinned key (first come, first trusted)",
    apply: (f) => {
      f.edit("scripts/seal.mjs", 'if (!pin) throw new SealError(`"trust-root-change: ${change}" needs', 'if (false) throw new SealError(`"trust-root-change: ${change}" needs');
      f.edit("scripts/seal.mjs", "if (fp !== pin) throw new SealError(", "if (pin && fp !== pin) throw new SealError(");
    },
    detect: [["seal", /FAIL B1/]] },
  { id: "seal-root-removal-allowed", category: "change-control", what: "removing the trust root switches enforcement off instead of being refused",
    apply: (f) => f.edit("scripts/seal.mjs", "if (ref && !targetRootBuf) throw new SealError(", 'if (ref && !targetRootBuf) return { status: "not-enforced" }; if (false) throw new SealError('),
    detect: [["seal", /FAIL R1/]] },
  { id: "seal-undeclared-root-change", category: "change-control", what: "a changed trust root is accepted without a declared rotation or recovery",
    apply: (f) => f.edit("scripts/seal.mjs", 'else if (target.sha === ref.sha) allowed = { none: "reference" };', 'else if (true) allowed = { none: "reference" };'),
    detect: [["seal", /FAIL R3/]] },
  { id: "seal-pin-ratchet-dropped", category: "change-control", what: "with the owner's key pinned, an unsealed branch is still promoted as NOT ENFORCED",
    apply: (f) => f.edit("scripts/seal.mjs", "if (pin) throw new SealError(\"the owner's key is pinned", "if (false) throw new SealError(\"the owner's key is pinned"),
    detect: [["seal", /FAIL B7/]] },
  { id: "seal-commit-unbound", category: "change-control", what: "a statement naming a commit that isn't in the history is accepted",
    apply: (f) => f.edit("scripts/seal.mjs", "catch { throw new SealError(`the statement names commit ${commit.slice(0, 12)}, which isn't in this history`); }", "catch { return; }"),
    detect: [["seal", /FAIL E3/]] },
  { id: "seal-trusted-workflow-uses-pr-verifier", category: "change-control", what: "the trusted workflow runs the pull request's own verifier instead of the base's",
    apply: (f) => f.edit(".github/workflows/trusted-checks.yml", "node scripts/seal.mjs verify --reference-dir . --repo-dir ../pr", "node ../pr/scripts/seal.mjs verify --reference-dir . --repo-dir ../pr"),
    detect: [["seal", /FAIL E8/]] },
  { id: "seal-preflight-any-location", category: "change-control", what: "the owner's signing preflight accepts a Microsoft-signed ssh-keygen copied anywhere (e.g. planted ahead in PATH)",
    apply: (f) => f.edit("docs/CHANGE_CONTROL.md", "if ($full -ne [IO.Path]::GetFullPath($ExpectedPath)) { throw", "if ($false) { throw"),
    detect: [["seal", /FAIL K5/]],
    onlyOn: "win32", onlyOnWhy: "seal test K5 runs the owner's Windows signing preflight, which needs Windows PowerShell's Authenticode check and System32; elsewhere K5 reports \"not run\"" },
  { id: "seal-preflight-any-publisher", category: "change-control", what: "the owner's signing preflight accepts a validly signed program from any publisher",
    apply: (f) => f.edit("docs/CHANGE_CONTROL.md", "if ($sig.SignerCertificate.Subject -notmatch '(^|, )O=Microsoft Corporation(,|$)') { throw", "if ($false) { throw"),
    detect: [["seal", /FAIL K5/]],
    onlyOn: "win32", onlyOnWhy: "seal test K5 runs the owner's Windows signing preflight, which needs Windows PowerShell's Authenticode check and System32; elsewhere K5 reports \"not run\"" },
  // PR #5 follow-up: a fault exception (onlyOn / knownEscape) must stay visible to the protection check.
  { id: "protection-fault-exceptions-untracked", category: "change-control", what: "the protection check stops recording which faults are exempt (onlyOn / knownEscape), so a fault could be quietly exempted",
    apply: (f) => f.edit("tests/protection/inventory.mjs", 'if (faults) fact("faults.exceptions", faultExceptions(faults));', ""),
    detect: [["protection-suite", /FAIL P15/]] },
  { id: "protection-fault-exception-not-weaker", category: "change-control", what: "adding an exemption to a fault no longer counts as a weakening",
    apply: (f) => f.edit("tests/protection/inventory.mjs", '"secrets.allowlist", "faults.exceptions"].includes(kind)', '"secrets.allowlist"].includes(kind)'),
    detect: [["protection-suite", /FAIL P15/]] },
  // Phase 6.2: rollback, declared workflow changes, the trusted workflow (workflow_run) and its tools.
  { id: "seal-rollback-allowed", category: "change-control", what: "an older sealed state (not containing the trusted reference) can be promoted again",
    apply: (f) => f.edit("scripts/seal.mjs", "if (fresh.status !== 0) throw new SealError(", "if (false) throw new SealError("),
    detect: [["seal", /FAIL D1/]] },
  { id: "seal-workflow-change-undeclared", category: "change-control", what: "a change to .github/ is accepted without being declared in the signed statement",
    apply: (f) => f.edit("scripts/seal.mjs", 'return d === refWorkflows ? "unchanged" : `changed ${d}`; };', 'return "unchanged"; };'),
    detect: [["seal", /FAIL (W1|W2)/]] },
  { id: "trusted-lint-write-permissions-allowed", category: "change-control", what: "the trusted workflow's lint lets a workflow change grant itself write permissions (statuses: write could forge the trusted status)",
    apply: (f) => f.edit("scripts/trusted-checks.mjs", 'if (String(level) === "write") problems.push(', "if (false) problems.push("),
    detect: [["seal", /FAIL T2/]] },
  { id: "trusted-lint-reserved-name-allowed", category: "change-control", what: "the lint lets a workflow change use the reserved status name",
    apply: (f) => f.edit("scripts/trusted-checks.mjs", "if (text.toLowerCase().includes(CONTEXT)) problems.push(", "if (false) problems.push("),
    detect: [["seal", /FAIL T2/]] },
  { id: "trusted-lint-privileged-trigger-allowed", category: "change-control", what: "the lint lets a workflow change add pull_request_target or workflow_run",
    apply: (f) => f.edit("scripts/trusted-checks.mjs", "if (PRIVILEGED_EVENTS.has(ev)) problems.push(", "if (false) problems.push("),
    detect: [["seal", /FAIL T2/]] },
  { id: "trusted-status-success-on-failure", category: "change-control", what: "the trusted workflow reports success although a check failed",
    apply: (f) => f.edit("scripts/trusted-checks.mjs", 'return bad.length ? { state: "failure"', 'return false ? { state: "failure"'),
    detect: [["seal", /FAIL (T4|T6|T7)/]] },
  { id: "trusted-identify-any-pull-request", category: "change-control", what: "the trusted workflow picks a pull request that is closed, has another head, or belongs to another repository",
    apply: (f) => f.edit("scripts/trusted-checks.mjs", "p && p.state === \"open\" && p.head && p.head.sha === head && p.base && p.base.repo && p.base.repo.full_name === repo", "p"),
    detect: [["seal", /FAIL T5/]] },
  { id: "trusted-workflow-runs-pr-code", category: "change-control", what: "the trusted workflow runs the pull request's own protection checker (with a write token)",
    apply: (f) => f.edit(".github/workflows/trusted-checks.yml", "          node tests/protection/check.mjs --base-dir . --current-dir ../pr --nested", "          node ../pr/tests/protection/check.mjs --base-dir . --current-dir ../pr --nested"),
    detect: [["seal", /FAIL T9/]] },
  { id: "trusted-action-unpinned", category: "change-control", what: "an action in the trusted workflow is referenced by a movable tag instead of a full commit SHA",
    apply: (f) => f.edit(".github/workflows/trusted-checks.yml", "      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0", "      - uses: actions/setup-node@v4"),
    detect: [["seal", /FAIL T8/]] },
  // Phase 6.3: the workflows' real seal steps, judged on the real project history
  // (tests/worker/seal-history.test.mjs, detector "seal-history").
  { id: "history-trusted-seal-step-ignores-pin", category: "change-control", what: "the trusted workflow's seal step stops passing the owner's pin to the verifier, so the pin no longer decides who may bootstrap or recover",
    apply: (f) => f.edit(".github/workflows/trusted-checks.yml", 'node scripts/seal.mjs verify --reference-dir . --repo-dir ../pr --pin "$PIN" --bootstrap-ok', 'node scripts/seal.mjs verify --reference-dir . --repo-dir ../pr --pin "" --bootstrap-ok'),
    detect: [["seal-history", /FAIL (B2|B3|L4)/]] },
  { id: "history-trusted-seal-step-fails-open-without-verifier", category: "change-control", what: "with the owner's key pinned, the trusted workflow passes a base branch that has no seal verifier",
    apply: (f) => f.edit(".github/workflows/trusted-checks.yml", '            if [ -n "$PIN" ]; then\n              echo "SEAL FAILED: the owner\'s key is pinned, but the base branch has no seal verifier."', '            if false; then\n              echo "SEAL FAILED: the owner\'s key is pinned, but the base branch has no seal verifier."'),
    detect: [["seal-history", /FAIL R4/]] },
  { id: "history-ci-seal-step-uses-pr-verifier", category: "change-control", what: "ci.yml's seal step runs the pull request's own verifier even when the reference has one",
    apply: (f) => f.edit(".github/workflows/ci.yml", 'if git show "$REFERENCE:scripts/seal.mjs" > "$VERIFIER" 2>/dev/null; then', 'if false; then'),
    detect: [["seal-history", /FAIL B4/]] },
  // Phase 6.3: the enforcement audit must never call a weak or unverified setup "enforced".
  { id: "audit-ignores-app-binding", category: "change-control", what: "the enforcement audit accepts cosmeo/trusted-checks from any source even when the status app is expected (spoofable status counted as enforced)",
    apply: (f) => f.edit("scripts/enforcement-audit.mjs", 'src.size === 1 && src.has(String(appId)) ? "PASS" : "FAIL"', '"PASS"'),
    detect: [["audit", /FAIL (A10|A11)/]] },
  { id: "audit-unverified-counts-as-enforced", category: "change-control", what: "the enforcement audit reports ENFORCED although some requirements could not be verified",
    apply: (f) => f.edit("scripts/enforcement-audit.mjs", "return { checks, enforced: !failed && !open };", "return { checks, enforced: !failed };"),
    detect: [["audit", /FAIL (A2|U1|U3)/]] },
  { id: "audit-can-write", category: "change-control", what: "the enforcement audit's API client no longer refuses non-GET requests (an audit that can change settings)",
    apply: (f) => f.edit("scripts/enforcement-audit.mjs", 'if (method !== "GET") throw new Error(`enforcement-audit is read-only: refused ${method} ${p}`);', ""),
    detect: [["audit", /FAIL G2/]] },
  { id: "audit-misses-pull-request-target", category: "change-control", what: "the enforcement audit no longer notices a pull_request_target workflow on the default branch",
    apply: (f) => f.edit("scripts/enforcement-audit.mjs", 'if (p.startsWith(".github/workflows/") && workflowEvents(doc).includes("pull_request_target")) prt.push(p);', ""),
    detect: [["audit", /FAIL (A6|A7|A26|A27)/]] },
  { id: "audit-accepts-unpinned-actions", category: "change-control", what: "the enforcement audit accepts actions referenced by movable tags, branches or docker tags on the default branch",
    apply: (f) => f.edit("scripts/enforcement-audit.mjs", "if (why) unpinned.push(`${p}: ${u} (${why})`);", ""),
    detect: [["audit", /FAIL (A21|A22|A28|A29|A30|A31)/]] },
  // From the independent Phase 6.3 review: bypass lists, the app key as a plain secret, the step's env mapping.
  { id: "audit-ignores-ruleset-bypass", category: "change-control", what: "the enforcement audit ignores who may bypass a ruleset (a bypassable trusted check counted as enforced)",
    apply: (f) => f.edit("scripts/enforcement-audit.mjs", "bypass: rs.json.bypass_actors.length > 0,", "bypass: false,"),
    detect: [["audit", /FAIL (A23|A24)/]] },
  { id: "audit-ignores-app-key-secret", category: "change-control", what: "the enforcement audit no longer notices the status app's key stored as a repository or organization secret (any branch's workflow could post the trusted status)",
    apply: (f) => { f.edit("scripts/enforcement-audit.mjs", 'if (rsec.status === 200) where.push("a repository secret");', 'if (false) where.push("a repository secret");'); f.edit("scripts/enforcement-audit.mjs", '{ where.push("an organization secret"); break; }', "{ break; }"); },
    detect: [["audit", /FAIL (A34|A35)/]] },
  { id: "audit-skips-local-actions", category: "change-control", what: "the enforcement audit no longer follows local actions (an unpinned action hidden in ./tools/… counted as pinned)",
    apply: (f) => f.edit("scripts/enforcement-audit.mjs", ' if (u.startsWith("./")) queue.push({ paths: localTargets(u), from: p }); }', " }"),
    detect: [["audit", /FAIL (A38|A39)/]] },
  { id: "audit-ignores-container-images", category: "change-control", what: "the enforcement audit accepts container and service images by movable tag",
    apply: (f) => f.edit("scripts/enforcement-audit.mjs", "for (const img of imageRefs(doc)) if (!/@sha256:[0-9a-f]{64}$/.test(img))", "for (const img of imageRefs(doc)) if (false)"),
    detect: [["audit", /FAIL (A40|A41)/]] },
  { id: "audit-ignores-other-environments", category: "change-control", what: "the enforcement audit no longer notices the app key in another environment",
    apply: (f) => f.edit("scripts/enforcement-audit.mjs", "if (es.status === 200) where.push(`a secret of environment ${e.name}`);", "if (false) where.push(`a secret of environment ${e.name}`);"),
    detect: [["audit", /FAIL A42/]] },
  { id: "history-trusted-seal-step-pin-env-emptied", category: "change-control", what: "the trusted workflow's seal step gets an empty PIN through its env: mapping (the run: text unchanged)",
    apply: (f) => f.edit(".github/workflows/trusted-checks.yml", "          PIN: ${{ vars.SEAL_OWNER_KEY }}\n        run: |\n          if [ ! -f scripts/seal.mjs ]; then", "          PIN: \"\"\n        run: |\n          if [ ! -f scripts/seal.mjs ]; then"),
    detect: [["seal-history", /FAIL (S0|B2|R4|L4)/]] },

  // ── 13. Weaknesses found in the Phase 1 review (2026-12-08), now fixed ──
  { id: "review-a-linked-folder", category: "protection", what: "a pull request smuggles in a linked folder pointing outside the tree (with a token-like line)",
    apply: (f) => f.linkDir("tests/linked-outside", { "REGRESSION_CHECKLIST.md": "\textraheader = AUTHORIZATION: basic LEAKMARKER-0001\n" }),
    mustNotShow: /LEAKMARKER-0001/,
    detect: [["protection", /symbolic link \(or junction\) in the checked tree: tests\/linked-outside/], ["trusted", /symbolic link \(or junction\) in the checked tree: tests\/linked-outside/]] },
  { id: "review-a-trusted-credentials", category: "protection", what: "the trusted workflow keeps the token on disk again (persist-credentials removed)",
    apply: (f) => f.edit(".github/workflows/trusted-checks.yml", "          path: trusted\n          persist-credentials: false\n", "          path: trusted\n"),
    detect: [["protection", /ci\.step:trusted-checks\.yml\/trusted\/Check out the base branch \(the trusted checker\) :: changed/], ["trusted", /Check out the base branch \(the trusted checker\) :: changed/]] },
  { id: "review-b-ci-reference-self", category: "ci", what: "the CI protection step compares a push with itself (BASE=HEAD)",
    apply: (f) => f.edit(".github/workflows/ci.yml", 'push) BASE="$BEFORE" ;;', 'push) BASE="HEAD" ;;'),
    detect: [["protection", /ci\.step:ci\.yml\/check\/Protection check .* :: changed/], ["trusted", /ci\.step:ci\.yml\/check\/Protection check .* :: changed/]] },
  { id: "review-b-self-reference-guard-removed", category: "protection", what: "the checker's refusal to compare a commit with itself in CI is removed",
    apply: (f) => f.edit("tests/protection/check.mjs", 'if (process.env.GITHUB_ACTIONS === "true") {', "if (false) {"),
    detect: [["protection-suite", /FAIL P2/], ["trusted", /tooling:tests\/protection\/check\.mjs :: changed/]] },
  { id: "review-c-if-false", category: "tests", what: "an added `if (false)` switches an existing assertion off (no line removed)",
    apply: (f) => f.edit("tests/worker/community.test.mjs", "  for (const rating of [0, 6, 3.5", "  if (false)\n  for (const rating of [0, 6, 3.5"),
    detect: [["protection", /pinned:community\.test\.mjs::.* :: control flow added/]] },
  { id: "review-c-early-return", category: "tests", what: "an added `return;` before an existing assertion",
    apply: (f) => f.edit("tests/worker/community.test.mjs", "  for (const rating of [0, 6, 3.5", "  return;\n  for (const rating of [0, 6, 3.5"),
    detect: [["protection", /pinned:community\.test\.mjs::.* :: control flow added/]] },
  { id: "review-c-try-catch", category: "tests", what: "an existing assertion is wrapped in try { … } catch {} (no line removed)",
    apply: (f) => {
      f.edit("tests/worker/community.test.mjs", "  for (const rating of [0, 6, 3.5", "  try {\n  for (const rating of [0, 6, 3.5");
      f.edit("tests/worker/community.test.mjs", "`rating ${rating}`);", "`rating ${rating}`);\n  } catch {}");
    },
    detect: [["protection", /pinned:community\.test\.mjs::.* :: control flow added/]] },
  { id: "review-c-short-circuit", category: "tests", what: "an added `false &&` line makes an unchanged assertion a skipped operand",
    apply: (f) => f.edit("tests/worker/community.test.mjs", "  for (const rating of [0, 6, 3.5", "  false &&\n  [0].forEach(() => {});\n  for (const rating of [0, 6, 3.5"),
    detect: [["protection", /pinned:community\.test\.mjs::.* :: control flow added/]] },
  { id: "review-c-arrow-expression", category: "tests", what: "an added never-called arrow function with the assertion as its expression body",
    apply: (f) => f.edit("tests/worker/messages.test.mjs", '  assert.equal((await start(buyer.token, l.id, "x".repeat(MAX_MESSAGE_LENGTH + 1))).status, 400, "too long");', '  const later = async () =>\n  assert.equal((await start(buyer.token, l.id, "x".repeat(MAX_MESSAGE_LENGTH + 1))).status, 400, "too long");'),
    detect: [["protection", /pinned:messages\.test\.mjs::M2\b.* :: control flow added/]] },
  { id: "review-c-template-string", category: "tests", what: "existing assertions are turned into text inside an added template string",
    apply: (f) => {
      f.edit("tests/worker/community.test.mjs", "  for (const rating of [0, 6, 3.5", "  const disabled = `\n  for (const rating of [0, 6, 3.5");
      f.edit("tests/worker/community.test.mjs", "`rating ${rating}`);", "`rating ${rating}`);\n  `;");
    },
    detect: [["protection", /pinned:community\.test\.mjs::.* :: (control flow added|lines removed or edited)/]] },
  { id: "final-weekly-self-reference", category: "ci", what: "the weekly run on main compares HEAD with itself again (the fallback to HEAD's parent is removed)",
    apply: (f) => f.edit(".github/workflows/ci.yml", '          if [ "$(git rev-parse "$BASE")" = "$(git rev-parse HEAD)" ]; then\n            BASE=$(git rev-parse HEAD^)\n', '          if false; then\n            BASE=$(git rev-parse HEAD^)\n'),
    detect: [["protection-suite", /FAIL P5/]] },
  { id: "review-u5-photo-skips-check", category: "api", what: "the second photo of each batch skips the picture check (the old `<= 4` assertion missed this)",
    apply: (f) => f.edit("worker/routes/upload.js", "pairs.slice(i, i + 2).map(", "pairs.slice(i, i + 1).map("),
    detect: [["marketplace", /FAIL U5/]] },
  { id: "review-ci-skip-rule-widened", category: "ci", what: "\"CI result\" also accepts a skipped browser-test job",
    apply: (f) => f.edit(".github/workflows/ci.yml", 'const weeklyOnly = ["faults"];', 'const weeklyOnly = ["faults", "e2e"];'),
    detect: [["protection", /ci\.step:ci\.yml\/result\/Every job passed :: changed/], ["trusted", /ci\.result\.script :: changed/]] },

  // ── 14. Frontend logic (Phase 2) ──
  { id: "frontend-access-waitlist", category: "frontend-logic", what: "any signed-in account (also waitlisted) gets the marketplace pages",
    apply: (f) => f.edit("src/lib/access.js", 'return user?.access_status === "VIP" || user?.access_status === "ADMIN";', "return Boolean(user);"),
    detect: [["frontend-lib", /FAIL L1/]] },
  { id: "frontend-paynow-lookalike", category: "frontend-logic", what: "the payment redirect accepts look-alike bank domains again (bug N12 returns)",
    apply: (f) => f.edit("src/lib/payNow.js", 'return u.protocol === "https:" && !u.username && !u.password && (host === "bog.ge" || host.endsWith(".bog.ge"));', 'return /^https:\\/\\/[a-z0-9.-]*bog\\.ge\\//i.test(String(url || ""));'),
    detect: [["frontend-app", /FAIL V4/]] },
  { id: "frontend-api-status-lost", category: "frontend-logic", what: "API errors lose their HTTP status (a network hiccup could then sign members out)",
    apply: (f) => f.edit("src/lib/api.js", "err.status = res.status;", ""),
    detect: [["frontend-app", /FAIL V2/]] },
  { id: "frontend-clock-padding", category: "frontend-logic", what: "times lose their leading zero (9:5 instead of 09:05)",
    apply: (f) => f.edit("src/lib/dates.js", 'const pad = (n) => String(n).padStart(2, "0");', "const pad = (n) => String(n);"),
    detect: [["frontend-lib", /FAIL L3/]] },
  { id: "frontend-coverage-scope-shrunk", category: "coverage", what: "a frontend module is quietly excused from the frontend coverage measurement",
    apply: (f) => f.json("tests/worker/coverage/frontend-scope.json", (j) => { j.measured = j.measured.filter((x) => x !== "src/lib/dates.js"); j.notMeasured["src/lib/dates.js"] = "hard to test, skipping it for now"; }),
    detect: [["protection", /coverage\.frontend-not-measured :: added "src\/lib\/dates\.js"/]] },

  // ── 15. Data leaks in answers (Phase 2) ──
  { id: "leak-member-email", category: "data-leak", what: "the public member page also returns the member's email",
    apply: (f) => f.edit("worker/routes/users.js", "const PUBLIC_COLUMNS = `u.id, u.username, u.avatar_url,", "const PUBLIC_COLUMNS = `u.id, u.username, u.email, u.avatar_url,"),
    detect: [["leaks", /FAIL K2[\s\S]*email of alice/]] },
  { id: "leak-password-hash", category: "data-leak", what: "user answers keep the stored password hash",
    apply: (f) => f.edit("worker/lib/db.js", "const { password_hash: _omitHash, session_version: _omitSv,", "const { session_version: _omitSv,"),
    detect: [["leaks", /FAIL K4[\s\S]*password_hash removed/]] },
  { id: "contract-field-renamed", category: "data-leak", what: "the item page's seller_sales field is renamed in the Worker (the frontend still reads seller_sales)",
    apply: (f) => f.edit("worker/routes/listings.js", "${salesCountSql(\"u\")} AS seller_sales,", "${salesCountSql(\"u\")} AS seller_sale_count,"),
    detect: [["leaks", /FAIL C1[\s\S]*listings\/:id \.seller_sales: missing/]] },
  { id: "contract-type-changed", category: "data-leak", what: "the unread message count comes back as text",
    apply: (f) => f.edit("worker/routes/messages.js", "return c.json({ unread: Number(row?.n) || 0 });", "return c.json({ unread: String(Number(row?.n) || 0) });"),
    detect: [["leaks", /FAIL C1[\s\S]*unread-count \.unread/]] },
  { id: "contract-new-read-unlisted", category: "data-leak", what: "the frontend gains a new read with no contract and no reason",
    apply: (f) => f.edit("src/lib/api.js", 'me: () => request("/auth/me"),', 'me: () => request("/auth/me"),\n    sessions: () => request("/auth/sessions"),'),
    detect: [["leaks", /FAIL C2[\s\S]*auth\/sessions/]] },
  { id: "contract-field-dropped", category: "protection", what: "a field is quietly deleted from the API contract instead of fixing the answer",
    apply: (f) => f.edit("tests/worker/api-contract.mjs", 'seller_created_at: "string", seller_sales: "number",', 'seller_created_at: "string",'),
    detect: [["protection", /contract\.fields[\s\S]*seller_sales:number/]] },
  { id: "contract-excuse-added", category: "protection", what: "a frontend read is excused from the contract instead of getting one",
    apply: (f) => f.edit("tests/worker/api-contract.mjs", '"GET /api/admin/waitlist":', '"GET /api/notifications": "not needed",\n  "GET /api/admin/waitlist":'),
    detect: [["protection", /contract\.not-contracted[\s\S]*added "GET \/api\/notifications"/]] },
  { id: "leak-admin-login-full-row", category: "data-leak", what: "the admin sign-in answers with the full user row again (undoes N13)",
    apply: (f) => f.edit("worker/routes/auth.js", 'return c.json({ user: shapeUser(me), token: await generateToken(c.env, user, "admin") });', 'return c.json({ user: shapeUser(user), token: await generateToken(c.env, user, "admin") });'),
    detect: [["leaks", /FAIL K1[\s\S]*admin\/login: field "email_canonical"/]] },
  { id: "leak-listing-seller-email", category: "data-leak", what: "the item page returns the seller's email",
    apply: (f) => f.edit("worker/routes/listings.js", "u.review_count AS seller_review_count, u.bio AS seller_bio,", "u.review_count AS seller_review_count, u.email AS seller_email, u.bio AS seller_bio,"),
    detect: [["leaks", /FAIL K2[\s\S]*(email of alice|field "email")/]] },

  { id: "notif-seller-link-closed", category: "community", what: "the seller's link to their own hidden listing is removed again (undoes N14)",
    apply: (f) => f.edit("worker/routes/notifications.js", "      AND (l.seller_id = n.user_id\n        OR (", "      AND (0\n        OR ("),
    detect: [["community", /FAIL N1c/]] },

  // ── 16. Screens (browser tests; slow) ──
  { id: "ui-catalog-error-state", category: "frontend", what: "the catalog hides its load error again (bug N2 returns)", slow: true,
    apply: (f) => f.edit("src/pages/marketplace/Browse.jsx", ") : loadFailed ? (", ") : false ? ("),
    detect: [["e2e:browse-errors", /failed/]] },
  { id: "ui-label-removed", category: "frontend", what: "the Settings back button loses its accessible name (bug B7 returns)", slow: true,
    apply: (f) => f.edit("src/pages/account/Settings.jsx", 'aria-label={t("goBack")}', ""),
    detect: [["e2e:labels", /failed/]] },
  { id: "ui-payment-failed-shown-as-checking", category: "frontend", what: "a failed payment is shown as still being checked (journey J6)", slow: true,
    apply: (f) => f.edit("src/pages/account/PaymentResult.jsx", 'const failed = status === "failed" || status === "refunded";', 'const failed = status === "refunded";'),
    detect: [["e2e:journeys-more", /a failed payment shows the failed page/]] },
  { id: "ui-bell-list-off-screen", category: "frontend", what: "the notifications list hangs off the left edge on phones again (undoes N15)", slow: true,
    apply: (f) => f.edit("src/components/NotificationBell.jsx", "right: -shiftRight }}", "right: 0 }}"),
    detect: [["e2e:notifications-blocks@phone", /the list starts on the screen/]] },
  { id: "ui-bell-time-under-x", category: "frontend", what: "the dismiss × covers the notification time again (undoes N16)", slow: true,
    apply: (f) => f.edit("src/components/NotificationBell.jsx", '<div className="flex-1 min-w-0 pr-6">', '<div className="flex-1 min-w-0">'),
    detect: [["e2e:notifications-blocks@phone", /the time is not under the × button/]] },
  { id: "ui-bell-unfold-style-lost", category: "frontend", what: "the notifications list's own style replaces its unfold animation again, so it opens from its centre (undoes N20)", slow: true,
    apply: (f) => f.edit("src/components/NotificationBell.jsx", "style={{ ...UNFOLD.style, right: -shiftRight }}", "style={{ right: -shiftRight }}"),
    detect: [["e2e:notifications-blocks", /the list unfolds from its top-right corner/]] },
  { id: "ui-block-hides-nothing", category: "frontend", what: "a blocked member's listings stay visible on their page (journey J9)", slow: true,
    apply: (f) => f.edit("src/pages/marketplace/SellerPage.jsx", "{!blocked && (", "{true && ("),
    detect: [["e2e:notifications-blocks", /a blocked member's listings are hidden on their page/]] },
];
