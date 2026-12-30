---
id: T170
title: "Planner baseline: build the baseline from the records and the entries by hand"
module: planner-baseline
type: feature
risk: money
spec: src/planner-baseline/SPEC.md#baseline-from-stored-data
allow_deps: false
depends_on: [T130, T131, T147]
paths: []
created: 2026-12-30
source: roadmap G9
---
## Goal
Build the pure function `buildBaseline` of `src/planner-baseline/SPEC.md` § Baseline from stored data (T130). Afterwards the module makes the planner's `Plan` from the stored bank records, the debts, the rules in
`planner_baseline` of the config and what the user of the app entered by hand. For each item it says where the number comes from and which months or day it is from, and it says what is missing or in doubt. It is the first
code of the module. It builds on the config fields (T131), on `findLoanPayments` (T147) and on `matchTransfers`, which are all there. Nothing calls it yet: reading the stored data and making the debts, and then the page,
have tasks of their own.

In scope:
- `src/planner-baseline/index.ts` with `buildBaseline` and the types of § Public API, and nothing else.
- The criteria PB1 to PB12, with the synthetic examples E1, E2 and E3, and a property test for each invariant.
- The internal helper that compares a record with a rule (§ How a rule compares), which uses the same white space as `src/config/SPEC.md` § Open questions says.
- The lines of the SPEC and of `src/planner-baseline/CLAUDE.md` that say that nothing is built yet, or that `findLoanPayments` is not built yet.

Not in this task:
- § Draft: reading and debts: `readBaselineData` and `baselineDebts`, with their types. The draft is not approved (T171). The types `StoredAccount`, `LoanDebt`, `LoanDebts` and `NoDebtReason` are part of § Public API, so
  they are built here; the tests pass the debts themselves.
- Any import of `src/store`, and any reading or writing.
- The page, its config option (T172), and any new config field.
- Any change to how payments on loans and transfers are found, or to `src/planner`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The section is approved (T130), so the spec phase only copies PB1 to PB12 and corrects what no longer fits the code since T131 and T147. [U]
- The functions and the config types that the module needs are exported: `findLoanPayments`, `matchTransfers`, `PlannerBaselineConfig` and the types of its rules. [V] (read in the index files of `src/loans`, `src/reconcile`
  and `src/config`)
- The module has only its SPEC and its `CLAUDE.md` today, so no approved test of its own can change. [V] (listed in the repository)
- The limits of an `id` and a `label` in the config repeat those of `src/planner`. A test of this module finds a difference, as `src/config/SPEC.md` § Open questions asks. [U]
- The open questions of the SPEC (whether a bank keeps the text of a payee, the form of account numbers, the fields of the adapter `sb1`) do not block this task: the SPEC says what happens in each case. [V] (read in
  § Open questions there)
- The risk is money: the result is the income, the debts and the spending that the planner calculates with. [U]

## Before first use
- With the user's own data, outside this repository, once the page shows this baseline: check that each rule takes the records it should, and that a payee keeps the same name and account from month to month (also in the
  task file of T130).
