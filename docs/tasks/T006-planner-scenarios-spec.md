---
id: T006
title: Hypothetical budget planner (spec)
module: planner
type: spec-only
risk: money
spec: src/planner/SPEC.md#scenarios
allow_deps: false
paths: []
created: 2026-12-07
---
## Goal

Create `src/planner/SPEC.md` and `src/planner/CLAUDE.md` for a pure "what if" budget planner (ADR
0007). A scenario is a baseline (net income, debts with terms, fixed costs, past spending per
category) plus changes such as a new loan, a rate change or a new income. For each scenario the module
gives the monthly cost of each debt, a suggested budget from fixed rules with editable values, and
lending-rule checks. No code.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Planner in this app, page in `src/planner-web` (T007), optimiser as a separate app: ADR 0007
  (proposed; accept at this task's spec gate).
- Suggestions use fixed, documented rules, never AI (ADR 0005). The rule order (fixed costs, debt
  payments, savings target, then the rest by past spending) is a starting proposal [U].
- An edited value is never overwritten by a new suggestion; the spec defines how the rest rebalances [?].
- Net income comes from `tax` (T003) and loan payments from `loans` amortisation. No task exists yet
  for loan amortisation [?]; the spec names the `loans` API it needs.
- Lending rules (stress test, debt-to-income cap, minimum down payment) and the interest deduction
  need facts with ids and labels in `data/`. Values are unknown here [?]; verify them with
  `/reverify-facts` before the spec gate. `tax.interest_deduction.scope` exists [V].
- A scenario never changes real data or Actual Budget. Scenarios are saved through `src/store` on the
  production machine only.
- Results are estimates, not advice. Synthetic examples only, each with `"_synthetic": true`.
- Depends on T001 (Money), T002 (facts loader), T003 (tax) and loan amortisation.
