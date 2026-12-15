# Plan: T026 Planner scenarios: tests and implementation

Spec: `src/planner/SPEC.md` § Scenarios (Rules, Scenario document), § Acceptance criteria P1–P26,
§ Invariants, § Synthetic examples E1–E26. The tests exist (336 in `src/planner/planner.*.test.ts`, 316
failing on the stubs [V: run 2026-12-15]) and are frozen, with `tests/helpers/planner.ts` and
`fixtures/planner/`.

## Design (decisions for the implementer)

- D1 Files, all in `src/planner/`: `rules.ts`, `plan.ts`, `changes.ts`, `document.ts`, `budget.ts`,
  `debts.ts`, `lending.ts`, `evaluate.ts`. `index.ts` becomes re-exports only; its eslint-disable goes.
  `types.ts` is unchanged. Imports: own files and the index files of `core`, `facts`, `tax`, `loans`; no
  `zod` [V: P1 test].
- D2 `rules.ts`: the id test (`^[a-z0-9][a-z0-9-]{0,63}$`), the label test (string length 1 to 100) and
  named constants (`MONTHS_PER_YEAR` 12, `ORE_PER_KRONE` 100). The P1 test rejects any other number that
  equals a value in `data/`, and the words `Date`, `process`, `fetch`, `console`, `performance` and
  `crypto` outside comments, also inside strings. Its comment stripper does not know regex literals, so
  put no quote or `//` in a regex.
- D3 Plan validation (`plan.ts`): one pass over the whole plan per SPEC rule, in rule order; within a
  pass, collections in `Plan` order, then index, then field order of the type. `validatePlan` does rules
  1–6, `validateBaseline` adds rule 7. Money is checked with `< 0` only; an unsafe amount throws later in
  core, as the SPEC says. Paths the SPEC leaves open [U: decision]: `payment-term-annuity` at
  `debts[i].amortisation`, `credit-limit-months-term` at `debts[i].creditLimit`, `same-history-length` at
  `categories[i].pastMonthly` of the first category whose length differs from the first one's.
- D4 `validateOptions` (`plan.ts`) is called by `suggestBudget` and first in `evaluateScenario`. A
  negative percent is found with core `rateSign`.
- D5 `applyChanges`: a fold with a `switch` on `kind`; reference and duplicate checks at each change,
  then `validatePlan` on the result. Untouched items keep their object reference; nothing is mutated.
- D6 `parseScenario`: field readers that push an issue and return `undefined`; a change is built only
  when all its fields are defined, and the value is returned only when there are no issues. Check keys
  with `Object.hasOwn`. A missing or unknown key is reported at its own path, a non-object input at `""`.
  A missing or invalid `kind` or card `method` gives that one issue and the other keys of that object are
  skipped. A bad key in `edits.categories` gives one issue and its value is skipped. Messages are fixed
  strings. A key that is not `[A-Za-z0-9_.-]{1,64}` appears in a path as `<unprintable key>`, as in facts
  [V: `src/facts/issues.ts`]. Amounts go through core `ore`, so −0 becomes 0.
- D7 The scenario `name` follows the label rule, without trimming [L: `src/planner-web/SPEC.md` "Names
  follow the planner's label rule"; the planner SPEC does not say].
- D8 Budget: `pastAverage(category, pastMonths)` is shared by the budget and the stress test. Return 0
  for `k = 0` before slicing: `slice(-0)` returns the whole list. Look up edits with `Object.hasOwn` (a
  category may be named `constructor`). Check the savings edit first, then categories in key order.
- D9 Debts (`debts.ts`): compute the current schedule once per debt and reuse its row count for a
  payment-term debt's stressed term. Return a stressed cost of 0 before calling loans when the lending
  amount is 0 (a payment term would otherwise pass 0 months). A loans error from either schedule gives
  `loan`.
- D10 Facts (`lending.ts`): `getFact` for every needed id (it throws `UnknownFactError`, not caught). A
  fact is unknown when its label is `?` or its typed accessor returns `unknown-value`. A `unit-mismatch`
  throws `TypeError`: wrong data must not look like an unknown fact [U: decision]. Sort sources by plain
  string comparison, not `localeCompare`.
- D11 Deduction (`evaluate.ts`): `multiply(change, rate, "toward-zero")`, then `roundTo(...,
  ORE_PER_KRONE, "toward-zero")`; truncating twice equals truncating once. Sources: the tax-year value,
  then `tax.interest_deduction.scope`. A missing year has label `?`. An unknown scope fact also gives
  `unknown` [U: decision; the SPEC says "an unknown value"].

## Steps (at most 7)

1. Shared rules, plan and options validation, `applyChanges`: `rules.ts`, `plan.ts`, `changes.ts`,
   `index.ts` (the other four functions stay stubs). Done when the P6 and P7 blocks of
   `planner.changes.test.ts` pass, and `planner.exports.test.ts` still passes.
2. Scenario document: `document.ts`, `index.ts`. Done when `planner.document.test.ts` passes.
3. Budget: `budget.ts`, `index.ts`. Done when `planner.budget.test.ts` passes.
4. Incomes, debts with stressed cost, difference, deduction and evaluation order: `debts.ts`,
   `lending.ts` (fact reading only), `evaluate.ts`, `index.ts`; `lending` is temporarily an empty list.
   Done when `planner.incomes-debts.test.ts` and the P8 and P20 blocks of `planner.evaluation.test.ts`
   pass, and in `planner.changes.test.ts` only the missing-fact test may still fail.
5. Lending checks: `lending.ts`, `evaluate.ts`; the temporary empty list goes. Done when
   `planner.lending.test.ts`, `planner.examples.test.ts` and `planner.changes.test.ts` pass.
6. Invariants and full check: all planner files; fixes only, no new behaviour expected. Done when all 336
   planner tests pass within the default timeout and `pnpm check` is green.
7. Hand-off: task file Progress (criteria met, deviations from D1–D11 with labels), `docs/STATUS.md`,
   `/end-session T026`. Done when the hand-off marker is printed.

## Files to touch

- `src/planner/index.ts`: stubs replaced by re-exports.
- `src/planner/rules.ts` (new): id and label tests, named constants.
- `src/planner/plan.ts` (new): plan, baseline and options validation.
- `src/planner/changes.ts` (new): `applyChanges`.
- `src/planner/document.ts` (new): `parseScenario`, `serialiseScenario`.
- `src/planner/budget.ts` (new): `pastAverage`, `suggestBudget`.
- `src/planner/debts.ts` (new): schedules, debt costs, lending amount, stressed cost.
- `src/planner/lending.ts` (new): needed facts, sources, the three checks.
- `src/planner/evaluate.ts` (new): incomes, evaluation, difference, deduction, `evaluateScenario`.
- `docs/tasks/T026-planner-scenarios.md`, `docs/STATUS.md`: hand-off.
- Not touched: `src/planner/types.ts`, both SPECs, every test, `tests/helpers/`, `fixtures/`, `data/`.

## Acceptance criteria

Test files are `src/planner/planner.<name>.test.ts`; only `<name>` is given.

- [ ] P1 exports, imports, no clock, randomness or rate literal: met by steps 1–5, checked by `exports`
- [ ] P2 example document and round trip: met by step 2, checked by `document`
- [ ] P3 one issue per problem, at its path: met by step 2, checked by `document`
- [ ] P4 no input value in a message: met by step 2, checked by `document`
- [ ] P5 plan validation rules and duplicate ids: met by steps 1 and 4, checked by `changes`
- [ ] P6 effect of each change, no mutation: met by step 1, checked by `changes`
- [ ] P7 unknown references and duplicate added ids: met by step 1, checked by `changes`
- [ ] P8 no changes and no edits: met by step 4, checked by `evaluation`
- [ ] P9 incomes and withholding: met by step 4, checked by `incomes-debts`
- [ ] P10 debt costs from the loans schedule: met by step 4, checked by `incomes-debts`
- [ ] P11 savings: met by step 3, checked by `budget`
- [ ] P12 `pastAverage`: met by step 3, checked by `budget`
- [ ] P13 split of the rest: met by step 3, checked by `budget`
- [ ] P14 edited values, shortfall, `invalid-edit`: met by step 3, checked by `budget`
- [ ] P15 stress test: met by steps 4 and 5, checked by `lending`
- [ ] P16 debt to income: met by step 5, checked by `lending`
- [ ] P17 loan to value: met by step 5, checked by `lending`
- [ ] P18 unknown facts and sources: met by step 5, checked by `lending`
- [ ] P19 facts in `data/facts.json`, all-unknown data: met by step 5, checked by `lending`
- [ ] P20 interest deduction: met by step 4, checked by `evaluation`
- [ ] P21 deterministic, no mutation: met by steps 1–5, checked by `evaluation`
- [ ] P22 examples E1–E26, synthetic fixtures: met by step 5, checked by `examples`, `pnpm fixtures:check`
- [ ] P23 other debt in the stress test: met by step 5, checked by `lending`
- [ ] P24 credit limit: met by steps 4 and 5, checked by `lending`
- [ ] P25 `otherSecuredDebt` changes only its own check: met by step 5, checked by `lending`
- [ ] P26 `reason`: met by step 5, checked by `lending`

## Risks

- Frozen tests that have never run against an implementation may hold a mistake [V: Progress]. If one
  contradicts the SPEC, stop and report it; do not edit it or bend the code to it.
- Property-test time: one test evaluates each of 100 cases four times, with two annuity searches per
  debt. Not measured [U]. If a test nears vitest's 5 s default, reuse the baseline's cost for debts whose
  object reference is unchanged (D5 keeps it), with the same results. Never raise a timeout.
- Open SPEC questions, settled for the code by D3, D7 and D11 and by the approved tests (the `shortfall`
  invariant follows rules 3 and 7 and example E4) [U]. None blocks the work. The SPEC text needs a later
  change by a role that may edit it, with its "draft" and "not yet implemented" status lines.
- Student loans, joint debt and credit lines in debt to income: the code follows the SPEC's assumptions
  [U]; fact `lending.total_debt.student_loans_and_joint_debt` is `?` and no check reads it.
- `pnpm test -- <file>` ran the whole suite here (100 files), while `pnpm test <file>` ran only that file
  [V: run 2026-12-15]. Use the second form.
- No new dependency, no new fact, no rate in code.

## Check commands

- `pnpm test src/planner/planner.<name>.test.ts` for the step's tests.
- `pnpm check:fast` after each step. It stays red until step 5 because of the remaining stub failures;
  read which tests fail. `pnpm typecheck` and `pnpm lint` must pass at every step.
- `pnpm test src/planner` and `pnpm check` before `/end-session`.
