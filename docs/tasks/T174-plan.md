# Plan: T174 Planner page: show a baseline from stored data

Source: `src/planner-web/SPEC.md` § Baseline from stored data (W128 to W139, S1 to S9, four invariants) and its approved test files. The types in `types.ts` are complete and `index.ts` does not change. The tests are frozen.
Two ideas keep the change small: the loaded baseline keeps its plan as `value`, so the code that uses the plan stays as it is, and one new file makes the source block for both pages.

## Steps (at most 7)
1. The day: new file `src/planner-web/day.ts`. Done when `planner-web.day.test.ts` passes.
   - One `Intl.DateTimeFormat` per call: locale `en-u-ca-gregory-nu-latn`, the time zone, `era: "short"`, `year: "numeric"`, `month` and `day` as `"2-digit"`. Read the parts with `formatToParts` and join them as `YYYY-MM-DD`. Tried in the
     pinned Node.js, also before 1970 and after 9999 [V].
   - `dayIn` throws `RangeError` with a fixed message, without a value, unless the era is `AD` and the year is from 1970 to 9999. The era matters: 2001 before our era has a year number that would fit.
   - `daysBefore` splits the day at `-`, gets the milliseconds from `Date.UTC(year, month - 1, date - days)` and formats them in UTC. It must not have the check on years: 45 days before 1970-01-01 is in 1969, and that page must work (W130).
   - No `new Date` and no `Date.now`, and no numeric literal of the list under Risks.
2. Loading and errors: `state.ts` and `describe.ts`. Done when `planner-web.stored-errors.test.ts` passes, apart from the tests that look for the new status or the source block (step 3).
   - `BaselineState` becomes `{ ok: true, value: Plan, view: StoredBaselineView | null }` or the error of today. `value` is the plan of the view when there is one, so `scenarios.ts`, `preview.ts`, `live.ts` and `fingerprint.ts` need no change.
   - `loadBaseline` reads and parses the file as today. Only when that succeeds and `deps.stored` is there, it calls `stored` once with the parsed plan. An error of `stored` is returned as it is. Do not catch what `stored` throws: the
     handler makes it 500 with `internal-error`. Never fall back to the plan of the file.
   - `BaselineProblem` also takes `StoredBaselineProblem`. `describeBaselineProblem` becomes a `switch` over all kinds, without a default, with the lines of the table in § Errors and log. The event and the statuses need no change.
3. The source block and the list page: new file `src/planner-web/sources.ts`, and `pages.ts`. Done when `planner-web.stored-sources.test.ts` and `planner-web.stored-errors.test.ts` pass.
   - `sources.ts` exports `sourceBlock(view): Html` and `needsALook(view): boolean`. It imports only `html.ts`, `format.ts` and types, never `pages.ts` (that would be a circle). Texts per kind are `Record` tables over the union types, so a
     missing kind is a type error.
   - First make one flat list of label and amount texts from the plan, in the order incomes, debts, fixed costs, categories, borrowers. Row `i` of the table takes entry `i` of that list, never one found by id. When the number of items or
     the list of an item does not fit the plan, throw an `Error` with a fixed message: a wrong amount next to a source is worse than a 500.
   - The four parts in the order of the SPEC. Months in the first `p`; the table in its own `<div class="table-scroll">`; "Not in the baseline" and "Stored money that is in no item" as `h3` with a `ul`, each left out with its heading
     when there is nothing to list. The paragraph about doubt comes last, only when `doubtful` is not empty.
   - `each-month` shows the newest `historyMonths` of `stored.months`; count from the start (`length - historyMonths`), since `slice(-0)` would give all.
   - Old: a balance when `balanceDay < oldBefore`; the newest month when it is before the first `month.length` characters of `oldBefore`. Compare texts, and calculate nothing with an amount.
   - `needsALook` has exactly the cases of § Places, Compare page. A loan that is only paid off, a note of an item, a transfer that also fits a rule and fewer `historyMonths` are not among them.
   - `listPage`: with a view, the other status text, and right after that section a `<section>` with the `h2` "Where the baseline comes from" and the block. Without a view the page is the same as before, byte for byte.
4. The compare page: `compare.ts`. Done when `planner-web.stored-compare.test.ts` and the three invariants in `planner-web.stored-properties.test.ts` pass, and all older page tests still pass.
   - The note directly after the disclaimer and before the list of errors. The section with the closed `details` (use `collapsible`) between `rest` and the name forms, as a variable of its own, since `rest` is empty after a planner error.
   - Both depend only on a view in the loaded baseline, not on the evaluation. Do not add white space to a page without a view.
5. The start: `run.ts`. Done when `planner-web.stored-startup.test.ts`, `planner-web.stored-startup-day.test.ts`, `planner-web.stored-properties.test.ts` and `planner-web.exports.test.ts` pass.
   - An internal function in `run.ts` makes the `StoredBaselineSource` from the store, the config, the facts (`data.value.facts`), `old_after_days` and `io.now`. Its body is one `async` function with the four steps of § Startup and reading in
     order, the day first. Give `readBaselineData`, `baselineDebts` and `buildBaseline` the same `today` and config.
   - The labels of `absent`: the nickname of the loan for `debts`, else the label of the rule in the list with that name. Look in the right list: an id is unique only within its list. No match is a fault: throw an `Error` with a fixed message.
   - Give `stored` to `createPlannerWeb` only when `config.planner_web.stored_baseline` is there; leave the key out otherwise. No read during the start. `settings.ts` does not change.
   - Import only through `../planner-baseline/index.js`. No label, id, day or amount goes to `report`, `err` or an error message.
6. The measurement of § Open questions, T132: two temporary files that are never committed. Done when the numbers are in the task file (Progress) and `git status` shows neither file.
   - `src/planner-web/measure-tmp.ts` holds one test without a limit, and `src/planner-web/measure-tmp.config.ts` a vitest config that includes only it. Run `pnpm test --config src/planner-web/measure-tmp.config.ts`. The helpers in `tests/helpers`
     need vitest, so a plain Node.js script cannot use them [V].
   - Setup: `setUpE2` with three accounts in the config and an earlier `planner_baseline.from`; through `withStore`, 100 invented records a month for 10 years in each account and one loan balance; then `visit`.
   - Five times each: the list page, the compare page of a scenario made with `createScenario`, and `preview/edits` through `postPreview`. Write down the middle and the longest time, the number of records, and that it ran in the AI sandbox.
   - Print only times. Delete both files before any other check, because the import tests read every file in the module. If it is slow, note a cache as a follow-up task; do not build one.
7. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - Read `sources.ts` once next to each table of § What the pages show, and `run.ts` next to § Startup and reading.
   - `git diff --stat main...HEAD` does not name `wire.ts`, `client/`, `client-files.ts`, `config/example.json` or `package.json` (W139). Note in the task file that this was looked at.

## Files to touch
- `src/planner-web/day.ts`: new, internal; `dayIn` and `daysBefore`.
- `src/planner-web/sources.ts`: new, internal; the source block and `needsALook`.
- `src/planner-web/state.ts`: the view in `BaselineState`, the call of `stored`, the wider `BaselineProblem`.
- `src/planner-web/describe.ts`: the lines for the problems of `stored`.
- `src/planner-web/pages.ts`: the status and the section on the list page.
- `src/planner-web/compare.ts`: the note and the section.
- `src/planner-web/run.ts`: makes `stored` and passes it on.
- `docs/tasks/T174-planner-page-stored-baseline.md` (measurement, Progress, Decisions) and `docs/STATUS.md` at `/end-session`.

Not touched: `types.ts`, `index.ts`, `scenarios.ts`, `preview.ts`, `live.ts`, `fingerprint.ts`, `handler.ts`, `settings.ts`, `style.ts`, `limits.ts`, `demo.ts`, `wire.ts`, `client/`, `client-files.ts`, every SPEC and `CLAUDE.md` (the spec phase
changed those lines already), all tests and helpers, every other module, `data/`, `config/`, `package.json`.

## Acceptance criteria
- [ ] W128 Without `stored_baseline` nothing changes and nothing stored is read: met by steps 3, 4 and 5, checked by `planner-web.stored-startup.test.ts` and the older page tests.
- [ ] W129 The amounts of the records, the loan balance and the file, also after a change during the run, and an empty store: met by step 5, checked by `planner-web.stored-startup.test.ts`.
- [ ] W130 The day, `oldBefore` and a clock out of range: met by steps 1 and 5, checked by `planner-web.day.test.ts` and `planner-web.stored-startup-day.test.ts`.
- [ ] W131 The file once, then `stored` once; repairs call neither; nothing is written for the baseline: met by steps 2 and 5, checked by `planner-web.stored-errors.test.ts` and `planner-web.stored-startup.test.ts`.
- [ ] W132 Each problem with its line, status and event, and a locked store: met by steps 2 and 5, checked by `planner-web.stored-errors.test.ts` and `planner-web.stored-startup.test.ts`.
- [ ] W133 The list page with view V: met by step 3, checked by `planner-web.stored-sources.test.ts`.
- [ ] W134 The text of every kind: met by step 3, checked by `planner-web.stored-sources.test.ts`.
- [ ] W135 What is old: met by step 3, checked by `planner-web.stored-sources.test.ts`.
- [ ] W136 The note and the section on the compare page: met by steps 3 and 4, checked by `planner-web.stored-compare.test.ts`.
- [ ] W137 Every route uses the plan of the view, and the block is escaped: met by steps 2, 3 and 4, checked by `planner-web.stored-compare.test.ts`.
- [ ] W138 Saved scenarios after a change of the stored data: met by steps 2 and 4, checked by `planner-web.stored-compare.test.ts`.
- [ ] W139 Exports, imports, types and the log: met by steps 1 and 5, checked by `planner-web.exports.test.ts`, `planner-web.stored-properties.test.ts`, `planner-web.stored-startup.test.ts` and `pnpm typecheck`; the unchanged files by the `git diff` of step 7.
- [ ] The four invariants marked T132: met by steps 2 to 5, checked by `planner-web.stored-properties.test.ts` and, for the one on writes, `planner-web.stored-startup.test.ts`.
- [ ] The measurement is in the task file: met by step 6, checked by reading its Progress section.
- [ ] The lines "not built yet" of the SPEC and of `src/planner-web/CLAUDE.md`: done in the spec phase, checked by a search for "not built" in both files.

## Risks
- Money: a page that falls back to the file, or shows an amount in the wrong row, looks right and is wrong. Step 2 has no fallback, and step 3 goes by place and throws on a mismatch. No test covers that throw [U].
- An approved test refuses every numeric literal in the module that equals a value in `data/`. Among them are 4, 5, 7, 22, 25, 46, 90, 180, 360, 365 and 86400; 3 and 10 are allowed [V] (computed from `data/`). So `day.slice(0, 7)` fails the test: use
  `split("-")` and `month.length`. A string that is only a number is checked too. Do not write such a number in another form to get past the test.
- The word `Intl` in code is refused in every file but `day.ts`, and `new Date` in all but the entry files [V]. Comments are not checked.
- From core, only types and eight named functions may be imported, and `add` and `negate` are not among them [V]. `sources.ts` needs only the type `Money`.
- `exactOptionalPropertyTypes`: leave the key `stored` out, do not give it `undefined`. W128 checks the pages, not the key.
- The step tests cross over: `planner-web.stored-errors.test.ts` needs step 3, and the import test of `planner-web.stored-properties.test.ts` needs step 5. `pnpm check:fast` can pass only after step 5. A session that
  has to stop earlier ends as `partial`.
- The type check, the lint and the tests were not run in the plan phase: the command was refused. The state before the code is taken from the proof in the task file (188 tests fail on the stubs) [L].
- Outside this module, only B11 and B14 of `src/actual-sync` are known to fail, in the AI sandbox only (`docs/STATUS.md`). Report them as such.
- `pnpm check` joins its parts with `&&`, so in the sandbox it stops at B11 and B14 and does not reach the parts after the tests. Run those parts by themselves too.
- The measurement depends on the machine and has no limit to pass. If the command for it is refused, say so in Progress and end as `partial`; do not write numbers that were not measured.
- `docs/STATUS.md` has 60 lines, the most it may have [V]. Change lines at `/end-session`, do not add any.
- Seven steps, two of them without code to keep (6 and 7). It fits one session [L]; no split is proposed, because a page that uses the stored numbers without saying where they come from should not be merged.

## Open questions
- The SPEC-QUESTION of the tests phase: § Startup and reading names a booked record without a booking day as an example of an exception from `stored`. With a real store the reading refuses it first, so the page shows the `stored-invalid` line.
  Should the example change? No code or test depends on the answer, and the implement phase may not write a SPEC. Recommended: yes. Build it as the tests expect, keep the line open in the task file, and let the next spec phase of this module
  (the demo with synthetic stored data) name a clock outside the years 1970 to 9999 instead.

## Check commands
- After each step: `pnpm test -- src/planner-web/<file>` for the test files that the step names, and `pnpm typecheck`.
- After step 5: `pnpm check:fast`.
- Before `/end-session`: every part of `pnpm check`. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm fixtures:check`, `pnpm secrets:scan` and `pnpm public:check` do not depend on each other and can run at the same time; then
  `pnpm test`, `pnpm test:tools` and `pnpm test:golden`, one after the other.
