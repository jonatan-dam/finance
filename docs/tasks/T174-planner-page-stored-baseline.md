---
id: T174
title: "Planner page: show a baseline from stored data"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#baseline-from-stored-data
allow_deps: false
depends_on: [T132, T170, T172, T173]
paths: []
created: 2026-12-30
source: roadmap G9
---
## Goal
With `planner_web.stored_baseline` in the config, the planner page builds its baseline from the stored records, the entered loan balances and the baseline file, as `src/planner-web/SPEC.md` § Baseline from stored data
(T132) describes. The list page and the compare page show for each number where it comes from, which day or months it is from and what was entered by hand, and they name what is old, missing or in doubt. Without the option
the page uses the baseline file alone, exactly as today. It builds on `buildBaseline` (T170), on `readBaselineData` and `baselineDebts` (T173) and on the config option (T172).

In scope:
- The optional function `stored` in the dependencies of the page, its types in `types.ts`, and its making in `run.ts` with the three functions of `src/planner-baseline`.
- `day.ts` with `dayIn` and `daysBefore`.
- The plan of the stored baseline everywhere the plan of the file is used today, and the error lines of § Errors and log.
- The source block on the list page and the compare page, the note on the compare page, and the marks for what is old.
- The criteria W128 to W139, the synthetic examples S1 to S9 and the four invariants marked T132.
- The two approved tests in `planner-web.exports.test.ts` that § Existing rules and approved tests that change names, and the optional `stored` in the shared helper `tests/helpers/planner-web.ts`.
- One measurement with a synthetic store of several years: how long a page and a live update take (§ Open questions there). The result goes into this file and the open question.
- The lines of the SPEC and of `src/planner-web/CLAUDE.md` that say that this part is not built yet.

Not in this task:
- `config/example.json` and the demo: a demo with synthetic stored data is a follow-up with a spec of its own.
- Showing the card balances, which also has a spec of its own first.
- A cache for the built baseline, also when the measurement is slow: that is a follow-up task.
- Editing the baseline, a rule or a loan balance on the page, and any write to the store for the baseline.
- `wire.ts`, `client/`, `client-files.ts` and `package.json`, and any new route.

## Acceptance criteria (copied from the approved SPEC section)
From `src/planner-web/SPEC.md` § Acceptance criteria, Baseline from stored data. "View V" and the examples S1 to S9 are in § Synthetic examples there. Each of the four invariants marked T132 gets a property test.

- [ ] W128 Without `stored_baseline`, also with a `planner_baseline` section, `run.ts` gives no `stored`, reads no imported record or
      loan balance, and no page has `data-baseline-sources` or `data-baseline-note`. The list says exactly `Baseline loaded`.
- [ ] W129 With `stored_baseline` `{}` and a filled store, `runPlannerWeb` starts, and the list page shows the amounts that the
      records, the loan balance and the file give. A record stored during the run is in the next page load, without a restart. With a store that
      has nothing imported the start succeeds too, and the page says `an account on budget has not been imported`.
- [ ] W130 `today` is the day in `sync.timezone` (a clock just before and at midnight there, in winter and in summer), and
      `oldBefore` is `old_after_days` days earlier, also over the end of a month and of a year and over 29 February; without
      the field it is 45 days (example S8). A clock before 1970 or after 9999 gives 500 with `internal-error`.
- [ ] W131 A request that needs the baseline reads the file once and then calls `stored` once, with exactly the plan of `parseBaseline`. With each file
      error `stored` is not called. Create, rename, duplicate, delete, change-delete and change-move succeed without a call to either.
      Over every route, the page calls no writing method of the store for the baseline.
- [ ] W132 Each problem in the table gives its line on the list, compare and change-form pages with 200, 422 for `edits` and
      `change-add` with nothing written, and the JSON routes' `baseline-error` with that line. The event is `baseline-error`. No page
      then has a `data-value` element. A `storage` error of the scenario repository still gives 500 with `storage-error`, and then
      neither the baseline file nor `stored` is called (example S9). With `runPlannerWeb`: a stored loan balance that is not valid
      gives the `stored-invalid` line, and while another connection holds an exclusive lock from before the request, the list page
      is that 500 page. After the lock is gone the next load works.
- [ ] W133 The list page with view V has the status, the months line and exactly the rows, cells and lines of example S1, in that order.
- [ ] W134 Each origin, note, `absent` reason, `months` kind, `doubtful` reason and rate source gives its text, with every rate label `V`, `L`, `U`
      and `?` shown unchanged. Fewer months than wanted, and `historyMonths` below the number of months, give their texts, and a category row has
      as many months as amounts (examples S2 to S6).
- [ ] W135 A loan balance and the newest month are marked old exactly from the first day before `oldBefore` (example S7). An item by hand
      always says `no day`.
- [ ] W136 The compare page has the note, and the section as a closed `details` between "Interest deduction" and "Rename", with an evaluation, with a
      planner error and after a refused write (422). It has neither with a baseline error or for an unreadable scenario. The second sentence of the note is there
      exactly in the stated cases, each tried alone, and not for a loan that is only paid off.
- [ ] W137 Baseline values, change forms, ids of added items, edits and previews use the plan of the view, not that of the file. Every label and id in the
      block is escaped (`<>&"'`). The set of `data-value`, `data-summary` and `data-live` elements is that of a page with the same plan from a file.
- [ ] W138 A saved scenario whose changed item is gone shows `unknown-reference`, one with a locked category that is gone shows `invalid-edit`, and both
      show the source block. Removing the change, or saving the edits, repairs it, and the stored document is unchanged until then. When the item is
      back, the scenario is evaluated again. When only an amount changed, it is evaluated from the new amount. After a change of the plan, `live.baseline` differs
      from the page's `data-baseline`; after a change of only the origins it does not.
- [ ] W139 `index.ts` exports the same names as before. Only `run.ts` and tests import `src/planner-baseline`, only through its index file, and the
      types declared again are mutually assignable with its own. Only `run.ts` and tests import `day.ts`, and `Intl` is in no other file of
      the module. Labels, ids, days, amounts and fact ids of a view are in no log entry and on no stderr
      line. `wire.ts`, `client-files.ts`, `config/example.json` and `package.json` are unchanged.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 7 steps of the plan are finished. W128 to W139 and the four invariants are met.
- **Done (implement phase):**
  - `T174: work out the current day in day.ts`
  - `T174: load the stored baseline and show its sources on the list page`
  - `T174: show the note and the sources on the compare page`
  - `T174: make the stored baseline from the store and the config`
- **Measurement (2026-12-30, in the AI sandbox):** a synthetic store with 3 accounts, 100 records a month in each for 10 years (36 000 records) and one loan balance, five requests each through the running page:

  | Request | Middle | Longest |
  |---|---|---|
  | list page | 288 ms | 295 ms |
  | compare page | 284 ms | 291 ms |
  | `preview-edits` | 280 ms | 300 ms |

  A cache is not needed for this size on this machine [L]; a slower machine is not measured [?]. The two temporary files are deleted and were never committed.
- **Done (plan phase, commit `T174: hand-off plan`):** `docs/tasks/T174-plan.md`, 7 steps, with one open question (the SPEC-QUESTION below) and its recommended answer.
- **Done (tests phase, commits `T174: hand-off tests`):**
  - `src/planner-web/types.ts`: the types of § Port and types and the optional `stored` in `PlannerWebDeps`. `index.ts` does not change.
  - `src/planner-web/planner-web.stored-sources.test.ts`: W133, W134 and W135 on the list page, S1 to S7.
  - `src/planner-web/planner-web.stored-errors.test.ts`: W131 and W132 with fakes, S9.
  - `src/planner-web/planner-web.stored-compare.test.ts`: W136, W137 and W138.
  - `src/planner-web/planner-web.stored-properties.test.ts`: three of the four invariants, and of W139 the types, the imports and the log.
  - `src/planner-web/planner-web.day.test.ts`: W130 and S8 for `dayIn` and `daysBefore`.
  - `src/planner-web/planner-web.stored-startup-day.test.ts`: W130 and S8 through `runPlannerWeb`: midnight in two time zones, `old_after_days`, and a clock outside 1970 to 9999.
  - `src/planner-web/planner-web.stored-startup.test.ts`: W128, W129, W132 with a real store, stderr in W139, and the invariant that no request writes a baseline, a record, a loan balance or an imported day (also the last sentence of W131).
  - `src/planner-web/planner-web.exports.test.ts` (approved file): the two amendments that the SPEC names for W1, nothing else.
  - Helpers: `tests/helpers/planner-web-stored.ts`, `tests/helpers/startup-stored.ts` (E2 as a config, a file and a filled store), an optional `stored` in `tests/helpers/planner-web.ts`, and in `tests/helpers/startup.ts` a given `now`,
    the exported `load` and `postPreview`.
- **Repaired after round 1 of the tests gate (tests phase):** no log test of W139 had a fact id in the baseline. Now both have a loan with a rate from a fact, first check that the list page
  shows the fact id, the balance day and the amount, and then that none of them is in the log. `planner-web.stored-properties.test.ts` does this for the log entries, `planner-web.stored-startup.test.ts` for stderr.
  Both also look for an amount as the page writes it, and both were seen to fail when only the fact id is logged. No other test changed.
- Against `main`: `Proof: 209 tests in 8 files pass with the throwaway implementation. Shown to fail: 188 on the stubs, 4 on 8 deliberate faults, 3 by the type check only. Not checked (names that existed before): 14. Slow (over 1 s): the test with the exclusive lock (1.0 s).`
  Only the two files repaired after round 1: `Proof: 17 tests in 2 files pass with the throwaway implementation. Shown to fail: 14 on the stubs, 2 on 5 deliberate faults, 1 by the type check only.`
  The slow test waits for the store's busy timeout and has a limit of 30 s.
- That `wire.ts`, `client/`, `client-files.ts`, `config/example.json` and `package.json` are unchanged has no test of its own. It was looked at in `git diff --stat main...HEAD`: none of them is there. [V] (2026-12-30)
- **Next step:** the review of the branch and the merge gate.
- **Failing checks (implement phase):** `pnpm test`: 9 tests of `src/actual-sync` (B11 and B14) fail, as known in the AI sandbox only; the other 17586 pass. `pnpm check` as one command stops there, so its parts were run one by one:
  type check, lint, format, tool tests, golden, fixtures, secrets and public check all pass.
- **Failing checks (tests phase):** none in what ran: `pnpm test:prove` (it also runs lint and all other tests), `pnpm typecheck`, the format check of `src/planner-web` and `tests/helpers`, and `pnpm fixtures:check`. `pnpm check` was not run as a whole.
- SPEC-QUESTION: § Startup and reading names a booked record without a booking day as an example of an exception from `stored`. Through a real store the reading refuses such a record first, so the page shows the `stored-invalid` line (`records`).
  Should the example change? Recommended: yes, name a clock outside the years 1970 to 9999 instead. No behaviour changes, and the tests expect what the code of `src/planner-baseline` does today.
- **Files changed (implement phase):** `src/planner-web/day.ts` and `src/planner-web/sources.ts` (new), `src/planner-web/state.ts`, `src/planner-web/describe.ts`, `src/planner-web/pages.ts`, `src/planner-web/compare.ts`,
  `src/planner-web/run.ts`, `docs/STATUS.md` and this file.
- **Files changed (plan phase):** `docs/tasks/T174-plan.md`, `docs/STATUS.md` and this file.
- **Files changed (tests phase):** the files named under Done, `docs/STATUS.md` and this file.
- **Files changed (spec phase, commit `T174: hand-off spec`):** `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md`, `src/planner-baseline/SPEC.md`, `src/config/SPEC.md`, `docs/adr/0010-planner-page-access.md`,
  `docs/tasks/T174-planner-page-stored-baseline.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The section is approved (T132), so the spec phase copies W128 to W139 and corrects only what no longer fits the code since T170, T172 and T173. [U]
- The names, kinds and parts of the read error are those of `src/planner-baseline/SPEC.md` § Reading and debts. [V] (both sections were compared on 2026-12-30)
- Not split: the section has 12 criteria, and a page that uses the stored numbers without saying where they come from should not be merged. [U]
- The page adds no route, port, host or secret: the store is open already for the scenarios. [V] (read in § Baseline from stored data and in the task file of T132)
- The page only formats. All amounts and days come from `src/planner-baseline` and `src/planner`. [V] (`src/planner-web/CLAUDE.md`)
- The measurement has no pass limit, because the SPEC names none. It is not a test that can fail by chance under load. [U]
- The risk is money: the page takes the baseline of every calculation from this. [U]

Decided in the implement phase, in an unattended run:
- The page also answers 500 when a list of totals does not have one amount per month (money in without a rule, and the records of a rule that an item by hand replaces). It is the same reason as for items that do not fit the plan; no test covers it. [U]

Decided in the plan phase, in an unattended run:
- The loaded baseline keeps its plan as `value` and gets the view beside it, so the routes, the previews and the fingerprint need no change. [U]
- On the list page "Where the baseline comes from" is a section of its own right after the one with the status, and the names of parts 3 and 4 of the block are headings below it, on both pages. The SPEC names no level. [U]
- When the items of a view do not fit its plan, the page throws (500) and shows no row. The SPEC does not name this case, and no test covers it. [U]
- The labels of absent items are looked up in the list of the item, because an id is unique only within its list. [V] (`src/config/SPEC.md`, rules for `planner_baseline`)
- The measurement uses two temporary files in the module, which are deleted and never committed. [U]
- The SPEC-QUESTION above does not block: the code follows the tests, and the next spec phase of this module changes the example. [U]

Decided in the tests phase, in an unattended run:
- The tests read the lines of "Not in the baseline" and of the stored money as `li` elements, and the cells of a row as `td` or `th`, because the SPEC says "a list" and "a table". They ask for no heading level. [U]
- The SPEC gives "Not in the baseline" as the name of part 3, so the tests expect that text in the block when an item is absent, and not otherwise. [U]
- `1 days` is expected for an age of one day: the SPEC writes the singular only for records. [U]
- The invariant on writes is tested over every route that reads or writes a scenario or the baseline. The investment routes (T141) are not built yet, so they are not among them. [V] (read in `types.ts` and `routes.ts`)
- A stored record without a booking day is `stored-invalid` through a real store. [V] (run on 2026-12-30)

Decided in the spec phase, in an unattended run:
- The types, results and errors of § Port and types, the four steps of a call and the store calls fit the code of `src/planner-baseline`, `src/config` and `src/store`. [V] (read in the code) No criterion, invariant or
  expected value of an example changes.
- The days of example S8, `oldBefore` of view V and the two examples of `daysBefore` were calculated with `Intl` in the pinned Node.js and are right. [V] (run on 2026-12-30) The texts of S1 to S7 were not run.
- `start` in `tests/helpers/startup.ts` overwrites a clock that a test gives. W130 needs one, so the SPEC now names this change of the helper. No test gives a clock today, so none changes its meaning. [V] (searched in the
  tests that use it)
- The page takes the label and the amount of a row from the plan's item at the same place and not by id, because the baseline file may hold an id twice. The planner refuses such a plan, as today. [U]
- The SPEC now says which helper types are declared again, and that the label of a rate is written out, because `types.ts` may not import `facts` or `loans`. [U]
- The measurement has a fixed size and is done once in the implement phase. Its result goes only into this task file, because that phase may not write a SPEC; the open question points here. [U]
- The lines "not built yet" are changed now, because the implement phase may not write a SPEC. Until that phase is done they are ahead of the code, as in T173. [U]
- `src/config/SPEC.md` said in two places that the option has no effect yet. That becomes wrong with this task, so both are amended. No rule of the config changes. [U]
- ADR 0010 gets one added line. Its decision and its existing lines stay. [U]
- The sentence in `src/planner-baseline/SPEC.md` that E4 to E7 were not run is corrected, as T173 recommended: its tests run them and pass. [V] (run on 2026-12-30)
- No new fact, config option, dependency or ADR is needed. [U]

## Before first use
With synthetic data only (from the task file of T132):
- Read the source block on the list page and the compare page in a browser, also in a narrow window.
- With a synthetic store of several years, see that the live updates still answer quickly enough while typing.

With the user's own data, outside this repository:
- Check that each rule takes the records it should, and that a payee keeps the same name and account from month to month (task files of T130 and T170).
