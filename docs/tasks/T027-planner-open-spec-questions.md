---
id: T027
title: "Planner scenarios: settle open SPEC questions"
module: planner
type: feature
risk: money
spec: src/planner/SPEC.md#scenarios
allow_deps: false
paths: []
created: 2026-12-15
---
## Goal
Settle the SPEC-QUESTION lines left open in `docs/tasks/T026-planner-scenarios.md`. The Scenarios
section of `src/planner/SPEC.md` gets one new rule, a withholding card percent must be from 0 to 100,
and states rules the code already follows but the SPEC leaves open or words wrongly. Tests cover each
rule; the only intended behaviour change is the card percent range.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Decided by the owner on 2026-12-15, for the spec phase to write into the SPEC [V]:
  1. A card percent outside 0 to 100 is rejected, in the scenario document and in plan validation.
  2. Shortfall invariant: `shortfall > 0` only when every unlocked category is 0 and "savings are 0 or
     edited, or a category is edited".
  3. The SPEC states the exact issue path of `payment-term-annuity`, `credit-limit-months-term` and
     `same-history-length`, and tests check the full path.
  4. The scenario `name` follows the label rule: 1 to 100 characters.
  5. The interest deduction is `unknown` when fact `tax.interest_deduction.scope` is `?`. The source of
     a missing tax year has label `?`.
  6. Student loans, joint debt and credit lines follow fact
     `lending.total_debt.student_loans_and_joint_debt`. While it is unknown, the SPEC keeps its [U]
     assumptions: every listed debt counts in full, and debt to income uses a credit line's limit.
- The paths for item 3 are the implemented ones (T026 plan, D3): `debts[i].amortisation`,
  `debts[i].creditLimit`, and `categories[i].pastMonthly` of the first category whose history length
  differs from the first one's [L].
- The 0 to 100 range includes both ends [L].
- Items 2 to 5 describe the current code (T026 plan, D3, D7 and D11), so they should need SPEC text and
  tests only [L].
- From the T026 review (`docs/reviews/T026.md`), also in scope [L]: a `suggestBudget` test with a
  negative `netIncome`, and the outdated status lines of `src/planner/SPEC.md` and
  `src/planner-web/SPEC.md`. The review's test with a card percent above 100 becomes a rejection test.
- Out of scope: planner-web code, and any change to the lending checks unless the fact in item 6 gets a
  verified answer [L].
