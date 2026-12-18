---
id: T042
title: "Planner web: property tests for the preview and charts"
module: planner-web
type: chore
risk: security
spec: src/planner-web/SPEC.md#invariants
allow_deps: false
paths:
  - src/planner-web/planner-web.client-properties.test.ts
  - src/planner-web/planner-web.preview-properties.test.ts
created: 2026-12-18
---
## Goal
Add the property tests for the invariants marked (T039) in `src/planner-web/SPEC.md`, which T039 left
unwritten. The existing tests check fixed examples; these check the same rules over generated synthetic
answers, pages, requests and scenarios. One new file covers the client (answer order, chart geometry,
texts and attributes, same-origin paths) and one covers the JSON routes (no write, no planner data
without a session and token, texts equal to the compare page). Tests only: no change to behaviour, the
SPEC, existing tests, test helpers or dependencies.

## Acceptance criteria
The SPEC text of § Invariants, § Client scripts and § Charts is the authority; these items say how it is
tested. All tests use `fast-check`, which is already installed, and synthetic data only.

Client, in `planner-web.client-properties.test.ts` (with the existing fake DOM, `fetch` and clock)
- [ ] P1 Answer order: for a generated number of requests (the first GET and later POSTs) whose answers
      arrive in any generated order, the panel shows the latest request's answer once that has arrived,
      and an earlier request's answer never replaces it. The answers include `result`, the other kinds,
      answers that are not JSON, and rejected requests.
- [ ] P2 Budget chart geometry, for generated øre values (negative, zero, null, all equal, and up to the
      safe-integer limits): every bar's `x` and `x + width` are integers in `0..CHART_UNITS`; a larger
      value never gives a bar that ends further left; 0 is at `x(0)`; the largest value is at
      `CHART_UNITS` when it is positive.
- [ ] P3 Lending chart geometry: the same rules for each group's own domain, over the `actual` and `limit`
      of both sides, with `limit` lines in `0..CHART_UNITS`. A bar and a line appear only where both
      values are non-null.
- [ ] P4 Texts: for every generated answer, each text the client shows, field messages and `<title>`
      included, is a string from the answer, a fixed text of the SPEC, or a combination the SPEC states.
      Generated strings include markup characters, and they appear only as text, never as elements.
- [ ] P5 Attributes: the client sets no attribute outside the list in § Client scripts, for any answer.
- [ ] P6 Paths: for generated `data-preview-source` and `data-preview` values, a request goes out only when
      the value starts with a single `/`, and then to exactly that value. No other path is ever requested.

JSON routes, in `planner-web.preview-properties.test.ts`
- [ ] P7 No generated request to `client-script`, `evaluation`, `preview-edits` or `preview-change`, valid
      or not, calls `create`, `update` or `remove`; the stored documents and revisions are unchanged.
- [ ] P8 A request to a JSON route without a valid session, or a POST without a matching `x-csrf-token`,
      never gets planner data: the body is exactly the stated `refused` answer.
- [ ] P9 In every `result`, each `WireAmount` has `ore` as a safe integer or null, and `text` equal to
      `formatMoney(ore)`, or "-" when `ore` is null.
- [ ] P10 For generated valid edits, and for generated valid added changes, the texts of the preview equal
      those of the compare page after the same input is saved.

Whole task
- [ ] C1 The generators reach the cases that matter: each test shows, by a fixed example or a count, that
      it is not passing only because the generated input was refused or empty.
- [ ] C2 Each property can fail: the pull request or the Progress section says, for P1 to P10, which
      deliberate change makes it fail, or says that this was not tried.
- [ ] C3 `pnpm check` passes, and the task's diff holds only the two new test files, this file, its plan
      file and `docs/STATUS.md`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implemented, C2 done; `pnpm check` passes. Waits on review and the security pass.
  The runner aborted after the implement phase, as the plan's Risks said: the new test files match
  `frozen_test_globs`. No test that existed before this task was changed.
- **Done:** "T042: client property tests (P1 to P6)", "T042: JSON route property tests (P7 to P10)",
  "T042: P8 reaches a wrong token as the only fault". Counts or fixed examples are in each test (C1).
- **C2 (each property can fail):** all ten tried on 2026-12-18, with the changes of the plan's step 7 made one
  at a time in a scratch copy, never in this working tree. Each made the property's own test fail:
  - P1 every answer shown; P2 width from 0, and uncharted rows in the domain; P3 domain from `actual` only.
  - P4 `String(ore)` for an amount (fails in the `beforeAll` of the P4 and P5 block, which then skips its
    tests), and the raw `reason` of a refusal; P5 attribute `data-ore`; P6 any value that starts with `/`.
  - P7 `update` before the answer (`preview-edits`); P9 empty text for null; P10 stored edits kept (edits only).
  - P8 token read from the form field when the header is absent: the first version of the test did **not**
    fail. The case came up in about 0.2% of runs. The generator is now weighted and counts each kind of wrong
    token as the only fault; the test then fails as it should.
- **Next step:** `pnpm task unblock T042 review`, then `pnpm task` (review, then the merge gate). Run
  `/security-pass T042` by hand before approving the merge; the chore phases have none.
- **Failing checks:** none.
- **Files changed:** `src/planner-web/planner-web.client-properties.test.ts`,
  `src/planner-web/planner-web.preview-properties.test.ts`, this file, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Plan: P6 is tested one way. A request needs a value with a single leading `/`, but not every such value
  must give a request: the client also refuses, for example, a query string [V: code read; U: the reading].
- Plan: P4 allows a bar title with an empty amount text when a side is null, as the approved W61 test does;
  the SPEC does not word this case [U].
- Plan: C2 is done by hand, by changing a source file for a moment and undoing it. This needs a session
  without a role [V: guard read 2026-12-18].
- Route: same as T041. The runner has no path for a task that only adds tests for existing code, so this
  is a chore done in an ad-hoc session [V: T041 Decisions; U: that the owner wants the same route here].
- The list of properties comes from T039 Progress, step 5, and the (T039) lines of SPEC § Invariants.
  P8 and P9 are in the SPEC but not in that list; they are included so that no (T039) invariant is left
  without a property test [U].
- Risk `security`: P4 to P8 test the page's script protection and the session and token checks [U].
- The module's existing property test file is approved and stays unchanged, so the new tests go in two new
  files, one for the client and one for the routes [U].
- The tests are expected to pass at once, because the behaviour is merged. If one finds a real deviation,
  stop and report it with the smallest failing input; do not change the source or weaken the test.
- P2 near the safe-integer limits: `hi − lo` can be larger than a safe integer. The SPEC sets no smaller
  range for chart values, so the rules are tested there too [U].
- If an existing helper is not enough, the generator is written in the new test file; a change to a shared
  helper needs the owner's agreement [U].
- P10 differs from the plan [U]: the comparison reuses the existing W53 check (each preview text against the
  page) instead of a record equality; generated added changes cover six kinds, all ten kinds are fixed examples on baseline B.
- P8 and P7 count runs per refusal reason or route with a lower limit of 3 runs, as some reasons are rare [U].
  P8 also counts each kind of wrong token on a POST with nothing else wrong, with the same limit.
