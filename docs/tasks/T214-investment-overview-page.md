---
id: T214
title: "Planner web: the page for the investment overview"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#investments
allow_deps: false
depends_on: [T137, T138, T141]
paths: []
created: 2027-01-02
source: roadmap G12
---
## Goal
The local server shows the investment overview of the funds that the user of the app entered: `/investments` with the total, each fund and how the value is divided, and `/investments/funds/<fund id>` with one fund and
its entries that count. Each shows what was paid in, the value, its day and the gain or loss, and a figure that is not known has its reason as text. `src/planner-web/SPEC.md` § Investments (T141) says all of this, with
W116 to W127. It builds on `investmentEntries` of the store (T137) and on `readInvestments` and `investmentOverview` (T138).

In scope:
- The port `InvestmentEntryRepository` in the dependencies of the page, and the store's own one that `run.ts` passes on.
- The two routes with their checks, the answer for each error, and the log event `investments-error`.
- Both pages with their figures, reasons, marks, tables and bars, and the link on the list page.
- The demo with invented entries, from the new file `fixtures/planner-web/investments-example.json`.
- The criteria W116 to W127, the examples J1 to J9 and the invariants marked T141.
- The approved tests that § Acceptance criteria › Investments names, and no other. That list is from 2026-12-28. The spec phase compares it with the tests as they are after T174 and T176, and corrects the list in the
  SPEC where a name or number no longer fits.
- The lines that call this page a follow-up, in § Out of scope of `src/planner-web/SPEC.md` and of `src/investments/SPEC.md`.

Not in this task:
- Forms to enter, correct or withdraw an entry (T215 specifies them), and bringing in a file. The pages have no empty place for them and no text about them.
- A change to how a figure is computed: that is `src/investments`, and this module only formats.
- A script for these pages, a new config option, and a figure about investments on the list page.
- A change to the access token, the sessions, the security headers or the address on which the page listens.
- Out-of-date lines elsewhere in the SPEC, about stored data and card balances.

## Acceptance criteria (copied from the approved SPEC section)
J1 to J9 are examples in `src/planner-web/SPEC.md`. § Acceptance criteria › Investments there names the approved tests that must change.

- [ ] W116 `index.ts` also exports the type `InvestmentEntryRepository`, with exactly the shape of store's, and nothing else new. The import rules of § Investments hold. From `core` nothing more than W1 allows is
      imported.
- [ ] W117 Routes: each case of J8 gives the stated status, route and event. Each answer has the security headers, and a 401 has no name, amount or day in it.
- [ ] W118 Independence: over every route, `add` is never called, and `list` is called once for each request that reaches the handler of `investments` or `investment-fund`, and for no other. With a `list` that
      fails, the list page and the compare page are as before. With each baseline error, with a `stored` that fails, and with `scenarios` that fail, both investment pages are as before and log no
      `baseline-error`. Neither page calls `baseline`, `stored` or `scenarios`. A document added between two requests is on the second page.
- [ ] W119 Overview: J1 and J2 give the stated texts of the total and of each fund, in the stated order, and each name is a link to its page.
- [ ] W120 Not known: for each row of the table of reasons, a fund or total with that reason has exactly the stated text, in each place where the figure stands (J1 to J7).
- [ ] W121 Marks: each mark of a fund and of the total is there exactly under its condition and with the stated text, for 1 and for 2 movements (J1 to J7). A fund without a mark has `None` in the table of funds.
- [ ] W122 Shares: J1 to J5 give the stated texts and widths by fund and by group. An element has a bar exactly when its share is known. "By group" is not there when no fund has a group. The drawing is as stated,
      `.bar.share` has the colour `--scenario`, and no element has a `style` attribute.
- [ ] W123 Fund page: J6 and J7 give the stated figures, marks and tables, with the stated text in place of an empty table, and "How it counts" for each movement and value. The figures equal those of the
      overview page for the same fund.
- [ ] W124 Nothing to show: no funds, `list` with each kind of `RepositoryError`, `stored-invalid`, and a `RangeError` from `investmentOverview` (J9) give the stated status, event, text and parts on both pages.
      A `RangeError` that `list` rejects with gives 500 `internal-error`.
- [ ] W125 Text and markup: the three notes are on both pages. A name and a group with `<>&"'` appear only as entities, in the title too. Each `data-figure` and `data-mark` path is there at most once, each table
      is in its own `div.table-scroll`, W16 holds, and neither page has a `script`. The list page has the link to `/investments`. No log entry holds an id, a name, an amount or a day.
- [ ] W126 Start and demo: with `runPlannerWeb`, entries that were added to the store before the start are on the page. In a demo run, `/investments` shows three funds with the amounts of J1, no entry has a day
      after 2025-12-31, and the demo's own directory has no copy of the third file. An error of `openStore` or of `add` in the demo gives `finance: store: <kind>`, the result 1 and an empty `tempRoot`.
- [ ] W127 Property tests (fast-check) check every invariant marked T141 in § Invariants, over lists of 0 to 40 documents for 1 to 5 funds, with corrections, withdrawals and groups.

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan phase done. `docs/tasks/T214-plan.md` is ready for the plan gate: 5 steps, no open questions.
- **Done (plan phase, commit `T214: hand-off plan`):** the plan. No code, test or SPEC was changed.
- **Done (tests phase, commit `T214: hand-off tests`):**
  - Stubs: `src/planner-web/types.ts` (the port, the event `investments-error`, and `investmentEntries` in `PlannerWebDeps`) and `src/planner-web/index.ts` (the type of the port).
  - `planner-web.investments-routes.test.ts`: W116 (the types), W117, W118, and the invariant that no request calls `add`.
  - `planner-web.investments-overview.test.ts`: W119, W120 (also on the fund page), W121 and W122.
  - Approved tests, only those that the SPEC names: `planner-web.exports.test.ts` (W116: exports, ports and imports), `planner-web.logging.test.ts` (18 routes, 11 events), `planner-web.demo.test.ts` and
    `planner-web.startup-command.test.ts` (the third source file).
  - Helpers: the port, the tour and its steps in `tests/helpers/planner-web.ts`. New: `tests/helpers/planner-web-investments.ts` with J1 to J6, the readers, and the expected texts from an overview, for the files that are left.
  - `fixtures/planner-web/investments-example.json`: J1 in 2024 and 2025, for the demo.
  - `planner-web.investments-fund.test.ts` (second session): W123.
  - `planner-web.investments-errors.test.ts` (second session): W124 (with J9) and W125.
  - `planner-web.investments-startup.test.ts` (second session): W126. That the demo refuses a third file without its mark is in `planner-web.demo.test.ts`.
  - `planner-web.investments-properties.test.ts` (second session): W127, every invariant marked T141.
- **Proof (third session, which changed no test):** Proof: 206 tests in 10 files pass with the throwaway implementation. Shown to fail: 165 on the stubs, 15 on 21 deliberate faults, 0 by the type check only. Not checked (names that existed before): 26.
  Slow (over 1 s): `planner-web.investments-errors.test.ts`, W124, the fund pages with 90 072 purchases (1.1 s). That test has a time limit of its own.
- **Next step:** the plan gate, then the implement phase from step 1 of the plan.
- **Failing checks:** none that should pass now: `pnpm typecheck` passes on the committed stubs. In `src/planner-web` 165 tests fail until the pages are implemented, as many as the proof says.
- **Files changed (plan phase):** `docs/tasks/T214-plan.md`, `docs/STATUS.md` and this file.
- **Files changed (tests phase):** the files named under Done, `docs/STATUS.md` and this file.
- **Files changed (spec phase):** `src/planner-web/SPEC.md`, `src/investments/SPEC.md`, `src/config/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
Decided in the plan phase, in an unattended run:
- The marks of the total value stand in the order of the table in the SPEC: `without`, `days`, `outdated`. The SPEC states no order and the tests accept each one. [U]
- A comparison with zero uses `ZERO`, because the approved W1 test does not allow `isZero` of `core` in this module. [V] (`planner-web.exports.test.ts`)
- The handler of the two routes gets only the entries, the CSRF token and the id, so it cannot reach the baseline or the scenarios. [U]

Decided in the tests phase, in an unattended run:
- `investmentEntries` is optional in the stub only, because the type check must pass while `run.ts` does not give it yet. The implementation makes it required: the type test of W116 asks for that. [U]
- `RouteName` does not have the two new names in the stub, because an exhaustive `Record` in `scenarios.ts` would stop type-checking (as in T039). The type test of W116 asks for exactly the names of the SPEC. [V] (read in `scenarios.ts`)
- The SPEC gives an order for the marks of a fund, but none for the three marks of the total value. The tests only ask that they stand between "Value" and "Gain or loss". [U]
- The tests ask for no heading level, and a table may have its heading as a caption. [U]
- Two approved tests in `planner-web.exports.test.ts` have a new name, because the old one states a number and a list of modules that the SPEC changes. [U]
- The `describe` around the import checks in that file has a new name for the same reason, so the proof counts the other tests in it as new. Their content did not change. [V] (`git diff main` of that file)
- An error of `openStore` or `add` in the demo comes before its line "Demo with synthetic data", because the SPEC puts the entries between steps 2 and 3. So the message is the only line on stderr. [U]
- An exception of `openStore` in the demo gives `unexpected error` and the result 1, as § Startup says for every unexpected exception. [U]

Decided in the spec phase:
- The section was approved with T141, so the spec phase only checks it against the code of today and chooses nothing again. If a rule turns out to be wrong, it names the change. [U]
- None of these pages exists in the code yet, and no other task file builds them. [V] (searched in `src/planner-web` and `docs/tasks`, 2027-01-02)
- All of W116 to W127 stay in one task: they are 12, the most that one task may have. [V] (`src/planner-web/SPEC.md` § Acceptance criteria)
- The risk is money, because amounts and shares are shown. A feature with this risk also gets the security pass that ADR 0023 asks for. [V] (`docs/ai-workflow.md` § Task phases)
- No open fact and no decision of the owner is needed: ADR 0023 is accepted, and there is no new host, port, secret or dependency. [V] (`docs/adr/0023-investment-overview-entered-data.md`)

Decided in the spec phase, without an interview:
- The investment pages also never call `stored`, the part of the baseline that T174 added after the section was written. The section said this of `baseline` and `scenarios` only. W118 tests it; the number of criteria is the same. [U]
- The approved tests in the list of the SPEC have the same names and numbers today, and no other approved test was found that the pages would break. [V] (searched in `src` and `tests`, 2027-01-02)
- J1, J2, J3 and J5 have the figures of IT1 to IT4 in `src/investments/SPEC.md`, and J6 and J7 those of IO1, IO5, IO9 to IO11, IO15 and IO16. The tests of that module pass with them. [V] (`overview.total.test.ts`, `overview.fund.test.ts`)
- J4, J9 and the row of J6 with two later movements were worked out again by hand from `src/investments/overview.ts`, and no program checked them. [L]
- The sentence on the demo of T132 said that its store is empty. This task makes that untrue, so the sentence now says that it has no imported data. `src/config/SPEC.md` § Out of scope, T172, gave the same reason and is corrected in the same way. The decision there stays: the example
  config does not get `stored_baseline`. The task files of T132 and T172 say it too, and stay as the record of what was decided then. [U]

## Before first use
- "Manual check for T141" in `src/planner-web/SPEC.md`: both pages in a current browser with `pnpm finance:demo`, at 360 CSS pixels and at full width, in light and dark mode.
