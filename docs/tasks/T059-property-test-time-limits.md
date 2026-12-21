---
id: T059
title: Give slow property tests an explicit time limit so CI timing does not fail them
module: planner-web
type: chore
risk: normal
allow_deps: false
paths:
  - src/planner-web/planner-web.live-properties.test.ts
  - src/loans/amortisation.properties.test.ts
  - src/loans/amortisation.rate-changes.properties.test.ts
  - src/loans/amortisation.planned.properties.test.ts
  - src/loans/schedule-from-config.dated-plan.properties.test.ts
created: 2026-12-21
---
## Goal
Some property tests run close to the default Vitest limit of 5 seconds per test. On a slower or
busier CI runner they can fail on time alone while every property holds. Give each slow property
test an explicit time limit on its `describe` or `it` block, as `src/actual-sync/work-folder.properties.test.ts`
already does. Then a timeout points to a real hang or slowdown and not to runner speed.

## Acceptance criteria
- Every property test (one that calls `fc.assert`) in the files under `paths` has an explicit
  `timeout` option on its `describe` or `it` block. No test in these files relies on the default limit.
- Each limit is a named constant in the test file, with a one-line comment that gives the local
  time it was measured from. The limit is at least 4 times the slowest local run of that test.
- Only time limits change. No property, generator, `numRuns`, `seed`, assertion or test name changes;
  no test is added, removed, skipped or made smaller.
- `vitest.config.ts` is unchanged; there is no global `testTimeout`.
- `pnpm check` passes, apart from failures that also happen on `main` in the same environment
  (see below).

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** all 32 `describe` blocks in the five files carry a `timeout` option, with one named constant per file (planner-web 30 s, loans 15 s) and a measured-time comment. Test count 58, all pass; `vitest.config.ts` unchanged. Commit: "T059: explicit time limit on property test describe blocks". The step 1 full-run re-measure was not done separately; the limits rest on the task's 2026-12-21 full-run times. [L]
- **Next step:** review.
- **Failing checks:** `pnpm check`: only the 9 known `src/actual-sync/create-client.*` failures (opening the library budget; sandbox, not timing; outside this task).
- **Files changed:** `src/planner-web/planner-web.live-properties.test.ts`, `src/loans/amortisation.properties.test.ts`, `src/loans/amortisation.rate-changes.properties.test.ts`, `src/loans/amortisation.planned.properties.test.ts`, `src/loans/schedule-from-config.dated-plan.properties.test.ts`.

## Decisions and assumptions (with labels)
- Per-test limits, not a global `testTimeout`: a global value would also hide slow tests that are
  not property tests. Decided by the owner on 2026-12-21. [V]
- A local full run on 2026-12-21 measured the slowest tests in these files at: planner-web live
  properties 5.8 s and 4.9 s (at or above the default 5 s); the loans property files 2.4–2.9 s. [V]
  CI runner speed compared with the local machine is unknown. [?]
- The actual-sync property and channel tests already pass `PATIENCE_MS`-based limits, so they are
  out of scope. [L]
- This chore edits approved test files, but only their time limit options. The task file allows
  that for the files under `paths`. [L]
- In the same local run, 9 tests in `src/actual-sync/create-client.*.test.ts` failed on opening the
  library budget. This is not about timing and is unrelated to this task. It may be the AI sandbox (compare B11/B14). [U]
- Vitest 5.1.2 merges a `describe` block's options, `timeout` included, into each of its tests
  (runner source read on 2026-12-21). One option per `describe` is enough. [V]
- Run on their own on 2026-12-21, the five files took at most 3.4 s per test (58 tests, all pass).
  The limits rest on the slower full-run times. [V]
- `pnpm test -- <file>` ran all test files in the planning session. Use `pnpm exec vitest run <files>`
  to run some files alone. [V]
