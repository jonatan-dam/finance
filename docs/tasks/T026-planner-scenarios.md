---
id: T026
title: "Planner scenarios: tests and implementation"
module: planner
type: feature
risk: money
spec: src/planner/SPEC.md#scenarios
allow_deps: false
paths: []
created: 2026-12-15
---
## Goal
Implement the Scenarios section of `src/planner/SPEC.md` (approved in T006): `parseScenario`,
`serialiseScenario`, `applyChanges`, `suggestBudget` and `evaluateScenario`, as a pure module in
integer øre. Tests first, covering criteria P1–P22, the invariants and examples E1–E21, then the
implementation, using only the public APIs of `core`, `facts`, `tax` and `loans`. At the spec gate,
first settle the points under Decisions where the SPEC predates verified facts.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Module, type, risk and spec anchor inferred from T006 and `src/planner/SPEC.md` § Scenarios [L].
- No new dependency: property tests use fast-check, an existing dev dependency [L].
- Dependencies are merged: T013 (`addRates`, `maxRate`, `rateToPercentString`), T017
  (`amortisationSchedule`, `scheduleFromPayment`), T003 (`periodWithholding`), T014 (`planner` config
  section) [V: `src/*/index.ts`, docs/STATUS.md].
- Out of scope: the page and its routes (`src/planner-web`), building the baseline, saving scenarios,
  and mapping the config to `PlannerOptions` [L: SPEC § Out of scope].
- For the spec gate: the `lending.*` facts now carry values with label `V` in `data/facts.json`, while
  the SPEC's Open questions still list them as unknown. The SPEC says a verified fact that contradicts
  a rule means amending the SPEC before the code. Points to check:
  - `lending.stress_test.scope` applies the rate rise to the customer's total debt; the SPEC's stress
    test covers `Plan.debts` only and leaves out `borrowers.otherDebt` [?].
  - The same fact counts credit lines at full use of their limits; `Debt` has only a balance [?].
  - The same fact has a separate rule for fixed-rate loans; `Debt` has no fixed-rate period [?].
  - `lending.debt_to_income.debt_scope` defines which income counts; the SPEC uses
    `grossYearlyIncome` without that definition [?].
  - Whether student loans count, and how joint debt is split, is still unknown [?].
- The SPEC's "Needed from other modules" and Open questions still describe the T013 rate helpers as
  missing; update them at the spec gate [V: `src/core/index.ts`].
