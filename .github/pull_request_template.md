## What and why

<!-- One or two sentences. Bug ID if there is one (e.g. N5). -->

## Root cause (bug fixes)

<!-- What actually caused it, not just the symptom. -->

## Impact

<!-- Paste the "Affected areas" part of `npm run impact -- main`, then answer: -->
- What uses the changed code, and what other pages could be affected?
- Phone vs desktop / Georgian vs English / light vs dark: any difference?
- Existing database records, permissions or security: affected?

## Tests

- [ ] A test that **failed before** this change and passes now (name / ID):
- [ ] Row added to `docs/REGRESSION_CHECKLIST.md` (bug fixes)
- [ ] New endpoint? Access level in `tests/worker/authz.test.mjs` + a test that calls it
- [ ] New migration? Reviewed, `--lock-new` run, no edits to locked migrations
- [ ] `npm run verify` passed locally (CI must pass too: check "CI result")
- [ ] Affected pages looked at by hand (which):

## Not verified / remaining risks

<!-- Anything that could not be tested. "None" only if that is true. -->
