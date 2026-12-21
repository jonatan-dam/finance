# Plan: T059 Give slow property tests an explicit time limit so CI timing does not fail them

## Steps (at most 7)
1. Re-measure the slowest test per file under a full run: no file changes. Done when the slowest time of each of the five files under `paths` is noted in Progress.
   - Run `pnpm exec vitest run --reporter=verbose` (all files, the same load as `pnpm check`) and read the times of the five files.
   - If a test is slower than the times below, raise that file's limit so it stays at least 4 times the slowest run, rounded up to a whole 5 s.
2. planner-web: `src/planner-web/planner-web.live-properties.test.ts`. Done when both `describe` blocks carry `{ timeout: LIVE_PROPERTY_TIMEOUT_MS }`.
   - After the imports, add `const LIVE_PROPERTY_TIMEOUT_MS = 30_000;` with a one-line comment: measured locally on 2026-12-21, slowest test 5.8 s in a full run; the limit is at least 4 times that.
   - Write it as `describe("…", { timeout: LIVE_PROPERTY_TIMEOUT_MS }, () => {`, the form `src/actual-sync/work-folder.properties.test.ts` uses. Names, `numRuns` and `seed` stay as they are.
3. loans, A15: `src/loans/amortisation.properties.test.ts`. Done when all 6 `describe` blocks carry `{ timeout: PROPERTY_TIMEOUT_MS }`.
   - `const PROPERTY_TIMEOUT_MS = 15_000;` with a one-line comment: measured locally on 2026-12-21, slowest loans property test 2.9 s in a full run; the limit is at least 4 times that.
4. loans, K18: `src/loans/amortisation.rate-changes.properties.test.ts`. Done when all 7 `describe` blocks carry the same kind of constant and comment as step 3.
5. loans, B17: `src/loans/amortisation.planned.properties.test.ts`. Done when all 9 `describe` blocks carry the same kind of constant and comment as step 3.
6. loans, D18: `src/loans/schedule-from-config.dated-plan.properties.test.ts`. Done when all 8 `describe` blocks carry the same kind of constant and comment as step 3.
   - This covers the tests that call `fc.assert` through the `forEveryOk` helper, and the `fc.sample` coverage test. After this, no test in the file runs on the default limit.
7. Verify. Done when the checks below pass.
   - Every `describe(` in the five files has a `timeout` option: one `grep` per file.
   - `git diff main -- vitest.config.ts` is empty.
   - `git diff main` shows only the added constants, their comments and the `{ timeout: … },` arguments. No other line differs; a reformatted line is allowed only where Prettier wraps a `describe(` line.
   - The test count stays 58 for the five files (`pnpm exec vitest run <the five files>`).
   - `pnpm check` passes, apart from the 9 known `src/actual-sync/create-client.*` failures (see Risks).

## Files to touch
- `src/planner-web/planner-web.live-properties.test.ts`: constant `LIVE_PROPERTY_TIMEOUT_MS` and a `timeout` option on its 2 `describe` blocks.
- `src/loans/amortisation.properties.test.ts`: constant `PROPERTY_TIMEOUT_MS` and a `timeout` option on its 6 `describe` blocks.
- `src/loans/amortisation.rate-changes.properties.test.ts`: the same, 7 `describe` blocks.
- `src/loans/amortisation.planned.properties.test.ts`: the same, 9 `describe` blocks.
- `src/loans/schedule-from-config.dated-plan.properties.test.ts`: the same, 8 `describe` blocks.

## Acceptance criteria
- [ ] Every property test in the files under `paths` has an explicit `timeout` option on its `describe` or `it` block, and no test relies on the default limit: met by steps 2–6, checked by the grep in step 7 (every `describe(` has `timeout`, and no `it(` sits outside a `describe`).
- [ ] Each limit is a named constant with a one-line comment that gives the local time it was measured from, at least 4 times the slowest local run: met by steps 1–6, checked by reading the diff (30 s ≥ 4 × 5.8 s; 15 s ≥ 4 × 2.9 s) and the step 1 times.
- [ ] Only time limits change: no property, generator, `numRuns`, `seed`, assertion or test name; no test added, removed, skipped or made smaller: met by steps 2–6, checked by `git diff main` in step 7 and the test count of 58.
- [ ] `vitest.config.ts` unchanged and no global `testTimeout`: met by not touching it, checked by `git diff main -- vitest.config.ts` (empty) in step 7.
- [ ] `pnpm check` passes, apart from failures that also happen on `main` in the same environment: met by step 7, checked by `pnpm check`.

## Risks
- A `describe` option reaching its tests: in Vitest 5.1.2 the runner merges the suite's options into each test's options, `timeout` included (`createSuiteCollector` in the installed `vitest/dist/chunks/run.*.js`, read on 2026-12-21). [V] So one option per `describe` gives every `it` in it an explicit limit, without changing any `it` line.
- Times: the task's full run on 2026-12-21 gave 5.8 s and 4.9 s for planner-web and 2.4–2.9 s for loans [V]. This planning session ran only the five files, on 2026-12-21: planner-web 3.4 s and 2.1 s, loans at most 1.5 s. The full-run times are the worse case, so the limits rest on them. CI runner speed is unknown [?]. If CI runs more than about 5 times slower than local, a limit can still be hit. A failure then shows a real slowdown worth looking at, which is the goal.
- One loans constant per file, from the slowest loans test (2.9 s): the task gave only a range across the four loans files, not the time per file [V]. A shared worst case satisfies "at least 4 times the slowest run of that test" for every test. Step 1 re-measures in case one is slower now.
- `pnpm test -- <file>` ran all 230 test files in this session, not only the given file [V, observed 2026-12-21]. To run the five files alone, use `pnpm exec vitest run <files>`.
- Known failures: 9 tests in `src/actual-sync/create-client.download.test.ts` (2) and `create-client.offline-budget.test.ts` (7) failed in this session's full run too. They fail on opening the library budget, not on time, and are outside `paths`. They count as "also on `main` in the same environment" only if the implementer confirms that on `main` (`git stash` is not needed; the branch has no code change before step 2, so a step 1 full run is that check). [L]
- Editing approved test files: allowed by the task for these five files, and only for time-limit options. [L]
- Prettier may wrap long `describe(` lines once the option is added. That is a formatting change of the same line, not a change in name or content.

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm check` before /end-session
- `pnpm exec vitest run <the five files> --reporter=verbose` for per-test times and the count of 58
