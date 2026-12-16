# Plan: T027 Planner scenarios: settle open SPEC questions

Spec: `src/planner/SPEC.md` § Rules › Plan validation (rule 3), § Scenario document, § Open questions
settled (T027) P27–P33, examples E27–E30. The tests exist and are frozen, with `tests/helpers/planner.ts`.
14 tests fail, all for P27, P28 and E28; the rest of the suite passes (3929 tests) [V: run 2026-12-16].
Only the card percent range needs code. P29–P33, E27, E29 and E30 already pass and need none.

## Design (decisions for the implementer)

- D1 One shared rule in `rules.ts`: `isCardPercent(percent: Rate): boolean`, true when
  `rateSign(percent) >= 0` and `compareRates(percent, <100 %>) <= 0`. Both core functions are exact, so
  "100.000000000000000001" is rejected and "-0" is accepted. No rounding and no conversion to a number.
- D2 The 100 % bound is a constant in `rules.ts`, built once with core `parsePercent`, as
  `HUNDRED_PERCENT` in `src/config/schema.ts` (the planner may not import `config`). The P1 test rejects
  `parsePercent("…")` with the string written inside the call, so name the string first, e.g.
  `const MAX_CARD_PERCENT = "100"`. Its comment says that the bound defines a share and is not a rate
  from `data/` (SPEC rule 3). The P1 number check allows 100 [V: `planner.exports.test.ts`].
- D3 Plan validation: a new check `cardPercents` in `plan.ts`, placed in `PLAN_CHECKS` between
  `nonNegative` and `terms`. It must be its own pass, not part of `nonNegative`: a negative amount later
  in the plan comes before a bad percent in the first income. It returns
  `invalid("incomes[i].amount.card.percent", "card-percent-range")` for the first gross income with a
  percent card outside the range. `applyChanges` and `evaluateScenario` both use `PLAN_CHECKS` already.
- D4 Scenario document: a new reader `cardPercent` in `document.ts`, used only by the `percent` card.
  The loan `rate` reader keeps its behaviour. Share the string-to-`Rate` conversion between the two, so
  that a string that does not parse still gives exactly one issue. The message is fixed text, e.g. "must
  be a percent from 0 to 100, as a decimal string". `serialiseScenario` does not change.

## Steps (at most 7)

1. Shared rule and plan validation: `src/planner/rules.ts`, `src/planner/plan.ts` (D1–D3). Done when all
   of `planner.changes.test.ts` and the `applyChanges` test of E28 pass, and `planner.exports.test.ts`
   still passes.
2. Scenario document: `src/planner/document.ts` (D4). Done when `planner.document.test.ts` and
   `planner.examples.test.ts` pass.
3. Full check and hand-off: `docs/tasks/T027-planner-open-spec-questions.md`, `docs/STATUS.md`. Done when
   `pnpm test src/planner` has no failure, `pnpm check` is run and its result recorded, no test file has
   changed, and `/end-session T027` has printed the marker.

## Files to touch

- `src/planner/rules.ts`: the 100 % constant and `isCardPercent`.
- `src/planner/plan.ts`: check `cardPercents`, added to `PLAN_CHECKS`.
- `src/planner/document.ts`: reader `cardPercent` for the percent card.
- `docs/tasks/T027-planner-open-spec-questions.md`, `docs/STATUS.md`: hand-off.
- Not touched: `src/planner/index.ts` (no new export), `types.ts`, `changes.ts`, `budget.ts`,
  `evaluate.ts`, both SPECs, every test, `tests/helpers/`, `fixtures/`, `data/`.

## Acceptance criteria

Test files are `src/planner/planner.<name>.test.ts`; only `<name>` is given.

- [ ] P27 card percent range in plan validation, with its path, rule name and place in the order: met by
      step 1, checked by `changes`
- [ ] P28 one issue at `changes[i].card.percent`, no input value in the message, accepted percents parse,
      a loan `rate` has no range: met by step 2, checked by `document`
- [ ] P29 exact paths of `payment-term-annuity`, `credit-limit-months-term` and `same-history-length`:
      met by the current code, kept by step 1, checked by `changes`
- [ ] P30 scenario `name` of 1 to 100 characters: met by the current code, kept by step 2, checked by
      `document`
- [ ] P31 `suggestBudget` with a negative `netIncome`: met by the current code, confirmed in step 3,
      checked by `budget`
- [ ] P32 deduction `unknown` and its sources: met by the current code, confirmed in step 3, checked by
      `evaluation`
- [ ] P33 shortfall invariant: met by the current code, confirmed in step 3, checked by `budget`
- [ ] P11 (reworded) and P22 with E27–E30: E28 met by steps 1 and 2, the others by the current code,
      checked by `budget` and `examples`

## Risks

- A range rule written twice could differ between the plan and the document: both use `isCardPercent`.
- If a passing test for P29–P33 starts to fail, the change went too far: fix the code, not the test.
- A caller that passes a percent card outside 0 to 100 now gets `invalid-plan` where it got a result
  before. That is the intended change. No code in `src/` calls the planner yet [V: `src/planner-web` has
  no code], and the instance config may still hold a `tax.withholding_percent` above 100, which is out of
  scope (SPEC § Out of scope).
- `pnpm format:check` fails inside the command sandbox on the unreadable placeholder `.mcp.json`, with no
  finding in project files [V: run 2026-12-16]. `pnpm check` stops there, so in that case run its later
  parts one by one and report both results. Never delete, commit or ignore the placeholder.
- The status lines of `src/planner/SPEC.md` ("draft, awaiting spec gate") and the T027 criteria are out of
  date after the gates. The implementer may not edit the SPEC; leave it for a later status sync.
- The two open SPEC-QUESTION lines (how characters of a name are counted; student loans and joint debt,
  fact `lending.total_debt.student_loans_and_joint_debt` [?]) do not block and change no code here.
- No new dependency, no new fact, no rate from `data/` in code.

## Check commands

- `pnpm test src/planner/planner.<name>.test.ts` for the step's tests. `pnpm test -- <file>` runs the
  whole suite [V: run 2026-12-16].
- `pnpm check:fast` after each step (P28 and one E28 test stay red until step 2), with `pnpm lint`.
- `pnpm test src/planner` and `pnpm check` before `/end-session`.
