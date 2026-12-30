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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The section is approved (T132), so the spec phase copies W128 to W139 and corrects only what no longer fits the code since T170, T172 and T173. [U]
- The names, kinds and parts of the read error are those of `src/planner-baseline/SPEC.md` § Reading and debts. [V] (both sections were compared on 2026-12-30)
- Not split: the section has 12 criteria, and a page that uses the stored numbers without saying where they come from should not be merged. [U]
- The page adds no route, port, host or secret: the store is open already for the scenarios. [V] (read in § Baseline from stored data and in the task file of T132)
- The page only formats. All amounts and days come from `src/planner-baseline` and `src/planner`. [V] (`src/planner-web/CLAUDE.md`)
- The measurement has no pass limit, because the SPEC names none. It is not a test that can fail by chance under load. [U]
- The risk is money: the page takes the baseline of every calculation from this. [U]

## Before first use
With synthetic data only (from the task file of T132):
- Read the source block on the list page and the compare page in a browser, also in a narrow window.
- With a synthetic store of several years, see that the live updates still answer quickly enough while typing.

With the user's own data, outside this repository:
- Check that each rule takes the records it should, and that a payee keeps the same name and account from month to month (task files of T130 and T170).
