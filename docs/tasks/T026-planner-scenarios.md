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
integer øre. Tests first, covering criteria P1–P26, the invariants and examples E1–E26, then the
implementation, using only the public APIs of `core`, `facts`, `tax` and `loans`. The spec phase
amended the SPEC where it predated verified facts (see Decisions).

## Acceptance criteria (copied from the approved SPEC section)
From `src/planner/SPEC.md` § Acceptance criteria → "Scenarios (T006, amended in T026)" (draft,
awaiting spec gate):

Exports and boundaries
- [ ] P1 `src/planner/index.ts` exports exactly the names in § Scenarios. The boundary test sees
      imports only from `src/core/index.ts`, `src/facts/index.ts`, `src/tax/index.ts` and
      `src/loans/index.ts`, no `node:` module, no `Date`, no `Math.random`, and no rate, limit or tax
      literal.

Scenario document
- [ ] P2 The example document above parses with `ok: true` to the matching `Scenario`; for generated
      scenarios `parseScenario(serialiseScenario(s))` deep-equals `s`.
- [ ] P3 Each of these gives an issue at its path: missing required key, unknown key (top level, in a
      change, in `card`, in `edits`), `version` other than 1, unknown `kind`, a negative, fractional or
      unsafe `_ore` value, `term_months` 0, a bad id, an empty or too-long label, a rate string
      `parsePercent` rejects, `_synthetic: false`. A missing or null `other_secured_debt_ore` in
      `add-loan` gives an issue; a null `property_value_ore` is accepted. A document with three
      problems returns three issues.
- [ ] P4 No issue message contains any string or number from the input (checked by injecting a
      distinctive value into every field).

Plan and changes
- [ ] P5 Each plan-validation rule, broken in a synthetic baseline, gives its error with the stated
      path and rule, `credit-limit-months-term` and `baseline-other-secured-debt` included; a duplicate
      id gives `duplicate-id` with the collection. The result of `applyChanges` may hold an added loan
      with a `propertyValue` and an `otherSecuredDebt` above 0.
- [ ] P6 Each change kind has the stated effect on the plan; `applyChanges(plan, [])` deep-equals
      `plan`; inputs are not mutated (deep-frozen in tests).
- [ ] P7 A reference to a missing id gives `unknown-reference` with the 0-based change index;
      `set-rate` after `remove-debt` of the same id fails at the `set-rate` index; an added id already
      in its collection gives `duplicate-id`.
- [ ] P8 A scenario with no changes and no edits gives `scenario` deep-equal to `baseline`, every
      `Difference` field 0, and an interest deduction of 0 (when the rate is known).

Incomes and debts
- [ ] P9 A net income gives `gross` and `withholding` null and `net = monthly`. A gross income with a
      percentage card gives `withholding` equal to `periodWithholding(rules, card, "month", gross).amount`
      and `net = gross − withholding`. A gross income with `withholdingRules` null gives
      `no-withholding-rules`; a table number missing from the tables gives `withholding` with
      `unknown-table` inside.
- [ ] P10 Each debt's monthly fields equal row 1 of its loans schedule (`monthlyCost` = payment + fee),
      its first-year fields equal the sums over the first `min(12, rows)` rows, and a zero balance
      gives all fields 0 (`stressedMonthlyCost` apart, for a credit line). A payment-term debt uses
      `scheduleFromPayment`. After `set-rate`, a months-term debt keeps its months and a payment-term
      debt keeps its payment. A loans error gives `loan` with the debt id.

Budget
- [ ] P11 Savings: an `amount` target is used as is; a `percent` target is `multiply(netIncome,
      percent, "floor")`; when `available` is below the target, unedited savings equal
      `max(available, 0)`.
- [ ] P12 `pastAverage` uses only the last `pastMonths` months (fewer if the history is shorter), is
      the sum divided by the count rounded up, and is 0 with no history.
- [ ] P13 The rest is split over unlocked categories by `allocateByWeights` with `pastAverage`
      weights in plan order; all-zero weights split it with `allocate`; with no unlocked category it
      goes to `unallocated`.
- [ ] P14 Edited savings and category values appear unchanged with `edited: true`, also when that
      causes a shortfall. When locked values exceed what is available, unlocked categories are 0 and
      `shortfall` is the missing amount. An edit of an unknown category or a negative edit gives
      `invalid-edit`.

Lending checks
- [ ] P15 With synthetic known lending facts: the stressed rate is the larger of rate + addition and
      the minimum; stressed cost and surplus follow the formula; without other debt, surplus exactly 0
      passes and −1 øre fails. A payment-term debt is stressed over the number of rows of its current
      schedule.
- [ ] P16 Debt to income: total debt (lending amounts plus every borrower's `otherDebt`) equal to the
      limit passes and 1 øre more fails; no borrowers gives `not-applicable`.
- [ ] P17 Loan to value: one check per added loan in plan order; principal plus `otherSecuredDebt`
      equal to the limit passes and 1 øre more of either fails; `propertyValue` null gives
      `not-applicable`; the baseline has none. A loan added under the id of a removed debt is checked.
- [ ] P18 Making any one needed fact unknown makes only the checks that need it `unknown` with reason
      `unknown-fact`, with `limit` and `actual` null and `stressedMonthlyCost` null for the stress
      test; this also holds where the check would be `not-applicable`. `sources` lists every needed
      fact with its stored label, sorted by `ref`, for every status.
- [ ] P19 `data/facts.json` contains every fact id in the lending table with the unit stated there.
      With synthetic data in which every lending fact is `?`, every lending check is `unknown`.
- [ ] P23 Other debt in the stress test: with Σ `otherDebt` 1 øre and surplus ≥ 0 the status is
      `unknown`, reason `other-debt`, `limit` and `actual` null, and every `stressedMonthlyCost` is
      given; with surplus −1 øre it is `fail` with the surplus as `actual` and `reason` null. Debt to
      income counts the other debt as usual and loan to value ignores it.
- [ ] P24 Credit limit: the stressed cost and the debt-to-income total use the larger of `balance` and
      `creditLimit`, also when the balance is 0; a limit at or below the balance gives the same result
      as null; monthly costs, first-year totals, the budget and the deduction do not change with it.
- [ ] P25 `otherSecuredDebt` changes nothing but the loan-to-value check of its own loan.
- [ ] P26 `reason` is null for `pass`, `fail` and `not-applicable`, and is never null for `unknown`.

Interest deduction
- [ ] P20 `yearly` = (scenario − baseline first-year interest) × the year's ordinary-income rate,
      rounded toward zero to whole krone, negative when interest falls; with `finnmarkZone` the
      Finnmark rate is used; a missing tax year or an unknown rate gives `unknown` naming the
      `data/tax/<year>.json#<path>` ref.

General
- [ ] P21 The same inputs give deep-equal results; no input is mutated.
- [ ] P22 Every synthetic example below passes as a test; every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waiting for the owner at the spec gate.
- **Done:** owner interview (2 rounds, 6 answers). Amended `src/planner/SPEC.md` § Scenarios to match
  the verified `lending.*` facts (`creditLimit`, `otherSecuredDebt`, check `reason`, rules, P3, P5, P10,
  P15–P18 changed, P23–P26 and E22–E26 new, E16 and baseline B adjusted) and
  `src/planner-web/SPEC.md` to match. One placeholder fact added. Commit "T026: hand-off spec".
- **Next step:** the owner runs `pnpm task approve T026 spec` (or rejects with a reason). At approval,
  set the status lines of both SPECs to approved. Then the plan phase.
- **Failing checks:** none (`pnpm check:fast`, `pnpm test`, `pnpm public:check` pass).
- **Files changed:** `src/planner/SPEC.md`, `src/planner-web/SPEC.md`, `data/facts.json`,
  `docs/tasks/T026-planner-scenarios.md`, `docs/STATUS.md`.
- SPEC-QUESTION: whether student loans count, how joint debt is split, and whether debt to income
  counts a credit line at its limit: fact `lending.total_debt.student_loans_and_joint_debt` [?]. It
  does not block the tests; the SPEC states an assumption for each [U].

## Decisions and assumptions (with labels)
- Module, type, risk and spec anchor inferred from T006 and `src/planner/SPEC.md` § Scenarios [L].
- No new dependency: property tests use fast-check, an existing dev dependency [L].
- Dependencies are merged: T013 (`addRates`, `maxRate`, `rateToPercentString`), T017
  (`amortisationSchedule`, `scheduleFromPayment`), T003 (`periodWithholding`), T014 (`planner` config
  section) [V: `src/*/index.ts`, docs/STATUS.md].
- Out of scope: the page and its routes (`src/planner-web`), building the baseline, saving scenarios,
  and mapping the config to `PlannerOptions` [L: SPEC § Out of scope].
- Spec phase: the SPEC's lending checks were compared with the verified `lending.*` facts [V:
  `data/facts.json`, checked 2026-12-12] and amended before any code. Owner's choices (interview
  2026-12-15):
  - Other debt: the regulation stresses total debt [V], but `borrowers.otherDebt` has no rate or term.
    The stress test never passes while it is above 0: `fail` when the surplus is already negative,
    otherwise `unknown` with the new field `reason: "other-debt"`.
  - Credit lines: new `Debt.creditLimit`. The stress test uses the limit [V]; debt to income does too
    [U: the stricter reading, the regulation does not say]. The budget uses the balance.
  - Fixed-rate loans: stressed on today's balance, no fixed-rate period in the model; stricter than
    the regulation with unchanged income and expenses [U: own reasoning].
  - Loan to value: new `otherSecuredDebt` on `add-loan`, added to the principal, because all loans
    secured on the home count [V: notes of `lending.loan_to_value.max_share`].
  - Total debt: every listed debt counts in full for the whole household, student loans and joint debt
    included [U]; placeholder fact `lending.total_debt.student_loans_and_joint_debt` [?].
- Set by the spec-writer, for the owner to check at the gate [U]: a debt with a credit limit needs a
  months term; `grossYearlyIncome` is entered by the user of the app under the fact's definition and not
  checked; `origin` follows the `add-loan` ids; unknown facts come before `not-applicable`; programmer
  errors and unsafe amounts throw, as in loans.
- The scenario document stays at version 1 with the new required key `other_secured_debt_ore`, and the
  baseline document gets the optional key `credit_limit_ore`: no code reads or writes either yet [V:
  `src/planner` and `src/planner-web` have no code].
- `src/planner-web/SPEC.md` was amended to match (form field, check reason, baseline document). It is
  part of this spec gate; its code is not part of this task.
- The T013 and T017 functions are now described as existing [V: `src/core/index.ts`,
  `src/loans/index.ts`].
