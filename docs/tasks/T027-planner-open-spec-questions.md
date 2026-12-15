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
From `src/planner/SPEC.md` § Open questions settled (T027); awaiting the spec gate. Only P27 and P28
change behaviour. The others state what the code already does.

- [ ] P27 Plan validation: a percentage card with percent "-0.01", "100.01" or "100.000000000000000001"
      gives `invalid-plan` with path `incomes[i].amount.card.percent` and rule `card-percent-range`,
      from `evaluateScenario` for a baseline income and from `applyChanges` for an income added by
      `add-income`. "0", "-0", "100" and "100.00" are accepted. In a plan that also breaks other rules,
      it comes after `non-negative` and before `term-months`.
- [ ] P28 Scenario document: each rejected percent of P27 gives exactly one issue, at
      `changes[i].card.percent`, with a message that contains no value from the input; each accepted
      one parses. A loan `rate` of "100.01" is still accepted.
- [ ] P29 Exact paths, compared in full: a payment term on a serial debt gives `payment-term-annuity`
      at `debts[i].amortisation`; a credit limit with a payment term gives `credit-limit-months-term`
      at `debts[i].creditLimit`; history lengths 4, 4, 3, 2 give `same-history-length` at
      `categories[2].pastMonthly`. The debt tests use a debt at an index above 0.
- [ ] P30 A scenario `name` of 1 and of 100 characters parses unchanged; an empty name and one of 101
      characters each give exactly one issue, at `name`.
- [ ] P31 `suggestBudget` with a negative `netIncome` and a percent savings target, no edits: savings
      are 0, every category is 0, `unallocated` is 0 and `shortfall` = −`available`.
- [ ] P32 With `tax.interest_deduction.scope` labelled `?`, or with no data for the income year, the
      deduction is `unknown` without `yearly`, also when the interest does not change. `sources` is
      exactly the rate's ref, then the scope fact; each has its stored label, and the rate's ref has
      label `?` when the tax year is missing.
- [ ] P33 The shortfall invariant in the SPEC holds as a property test over generated totals,
      categories and edits, negative net incomes included.

P11 (a percent savings target is never below 0) is reworded, and examples E27–E30 are new; P22 covers
them.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase done; waiting for the owner at the tests gate.
- **Done:** tests for P27–P33, E27–E30 and the new withholding invariant. Commit: "T027: hand-off tests".
  The planner code is already on `main`, so only the new card percent range can fail; the tests for
  P29–P33, E27, E29 and E30 pass on the current code, as the SPEC says they should.
  - `src/planner/planner.changes.test.ts`: P27 (8 tests fail: the code accepts every percent) and P29
    (pass; three P5 tests now compare the full path).
  - `src/planner/planner.document.test.ts`: P28 (4 tests fail: the document accepts every percent) and
    P30 (pass).
  - `src/planner/planner.examples.test.ts`: E28 (2 tests fail, same reason); E27, E29 and E30 (pass).
  - `src/planner/planner.budget.test.ts`: P31 and P33 (pass). The invariant property now also generates
    negative net incomes and percent savings targets.
  - `src/planner/planner.evaluation.test.ts`: P32 and the invariant 0 ≤ withholding ≤ gross (pass).
  - `tests/helpers/planner.ts`: generated card percents cover 0 to 100 (before: 0 to 50).
  - `src/planner/types.ts`: two doc comments copied from the SPEC; no type changed.
- **Next step:** the owner approves or rejects the tests. Then the plan phase: the range check in plan
  validation (rule 3, after `non-negative`) and in the scenario document's card reader.
- **Failing checks:** `pnpm test -- src/planner`: 14 failed, 360 passed; the 14 are the P27, P28 and E28
  tests above. Type check, lint and `pnpm fixtures:check` pass. `pnpm format:check` reported only an
  unreadable sandbox placeholder (`.mcp.json`), nothing in the changed files. The full `pnpm check` was
  not run.
- **Files changed:** the seven files above, `docs/tasks/T027-planner-open-spec-questions.md`,
  `docs/STATUS.md`.
- SPEC-QUESTION (does not block): are the 100 characters of a name or label counted as UTF-16 code units
  or as code points? The tests use only characters where both counts agree.
- SPEC-QUESTION (does not block): whether student loans count, how joint debt is split, and whether debt
  to income counts a credit line at its limit: fact `lending.total_debt.student_loans_and_joint_debt`
  [?]. The SPEC keeps its [U] assumptions.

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
- Spec phase, set by the spec-writer for the owner to check at the gate [U: decision]:
  - The new plan rule is named `card-percent-range`, with path `incomes[i].amount.card.percent`. It
    runs inside rule 3, after `non-negative`, so the numbers of the other rules stay the same.
  - The percent is compared exactly, without rounding. The bounds 0 and 100 define a share; they are
    not rates from `data/`, and the P1 literal check already allows both numbers.
  - The document stays at version 1, because no part of the app writes scenario documents yet.
  - `name` is counted as given, not trimmed, and only `parseScenario` checks it.
  - Budget rule 2 and P11 now say that a percent savings target is never below 0. The old text gave
    negative savings for a negative net income; the code has been right since the T026 review fix.
  - New invariant: 0 ≤ withholding ≤ gross, so `netIncome` is never negative in an evaluation.
- Current behaviour checked with a one-off run on synthetic data: P29, P30 and the examples E27, E29 and
  E30 hold on the current code; the out-of-range percents "100.01" and "-0.01" are accepted today [V: run
  2026-12-15].
- Fact `lending.total_debt.student_loans_and_joint_debt` was looked up on 2026-12-15 and is still `?`
  [V: `docs/facts-log.md`], so item 6 keeps the SPEC's [U] assumptions.
- For the test writer [L]: the tests marked SPEC-QUESTION in `planner.budget.test.ts` and
  `planner.changes.test.ts` lose that comment, and the latter compare the full path.
- Not specified here: the instance config accepts a `tax.withholding_percent` above 100 [V:
  `src/config/SPEC.md`], and the page's baseline document gets the percent range only through plan
  validation. Both are candidates for a later task.
