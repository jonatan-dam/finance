---
id: T173
title: "Planner baseline: read the stored data and make the debts"
module: planner-baseline
type: feature
risk: money
spec: src/planner-baseline/SPEC.md#reading-and-debts
allow_deps: false
depends_on: [T143, T170, T171]
paths: []
created: 2026-12-30
source: roadmap G9
---
## Goal
Build the two functions of `src/planner-baseline/SPEC.md` § Reading and debts (T171). `readBaselineData` reads the imported days, records, loan balances and card balances from the store and never writes. `baselineDebts` (pure)
makes one debt per configured loan from its entered balance, or gives the reason for none. Together with `buildBaseline` (T170) the planner's baseline can then be built from stored data. Nothing calls the functions
yet: the page does that in the next task (T174).

In scope:
- `readBaselineData` and `baselineDebts`, with the types `BaselineData`, `CardBalance` and `BaselineDataError`, exported from `src/planner-baseline/index.ts`.
- The criteria RD1 to RD12, the synthetic examples E4 to E7, and a test for each invariant of the second part.
- The approved tests that § Approved tests that change names, all in `src/planner-baseline/planner-baseline.imports.test.ts`, and nothing else in them.
- § Errors and wrong use of the SPEC, only where it differs from the code of T170: a booked record without a booking day gives a `TypeError`, also when no month is counted; and `findLoanPayments` and `matchTransfers`
  are called, and so can throw, only when months are counted.
- The lines of the SPEC and of `src/planner-baseline/CLAUDE.md` that say that this part is not built yet.

Not in this task:
- Any change to the code of `buildBaseline` or to PB1 to PB12.
- The page and its call of the three functions (T174), and showing the card balances there.
- Any change to another module, a new config field, or a write to the store.
- A balance brought forward to today, and dated extra payments or payment holidays in a debt (§ Out of scope there).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The section is approved (T171), so the spec phase copies RD1 to RD12 and corrects only what no longer fits the code. [U]
- Every function that this part calls is exported by its module today. [V] (read in the index files of `src/ingest`, `src/reconcile` and `src/loans`)
- The two corrections of § Errors and wrong use are the follow-ups in the task file of T170. They describe what the code does and change no behaviour, so they are done here and not in a task of their own. [U]
- Examples E4 to E7 were worked out by hand and not run, so they stay [L] until the tests phase. If one is wrong, the phase says so and does not bend the code to it.
- The risk is money: the debts and their rates go into the plan. [U]
- No new fact, dependency, secret, port or host is needed: the caller passes a store that is open already. [V] (read in § Reading and debts)
