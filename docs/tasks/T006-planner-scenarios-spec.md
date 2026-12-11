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

From `src/planner/SPEC.md` §Acceptance criteria → "Scenarios (T006)" (draft, awaiting spec gate):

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
      `parsePercent` rejects, `_synthetic: false`. A document with three problems returns three issues.
- [ ] P4 No issue message contains any string or number from the input (checked by injecting a
      distinctive value into every field).

Plan and changes
- [ ] P5 Each plan-validation rule, broken in a synthetic baseline, gives its error with the stated
      path and rule; a duplicate id gives `duplicate-id` with the collection.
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
      gives all fields 0. A payment-term debt uses `scheduleFromPayment`. After `set-rate`, a
      months-term debt keeps its months and a payment-term debt keeps its payment. A loans error
      gives `loan` with the debt id.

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
      the minimum; stressed cost and surplus follow the formula; surplus exactly 0 passes and −1 øre
      fails.
- [ ] P16 Debt to income: total debt equal to the limit passes and 1 øre more fails; no borrowers
      gives `not-applicable`.
- [ ] P17 Loan to value: one check per added loan in plan order; principal equal to the limit passes
      and 1 øre more fails; `propertyValue` null gives `not-applicable`; the baseline has none.
- [ ] P18 Making any one needed fact unknown makes only the checks that need it `unknown`, with
      `limit` and `actual` null and `stressedMonthlyCost` null for the stress test; `sources` lists
      every needed fact with its stored label, sorted by `ref`, for every status.
- [ ] P19 `data/facts.json` contains every fact id in the lending table with the unit stated there.
      With synthetic data in which every lending fact is `?`, every lending check is `unknown`.

Interest deduction
- [ ] P20 `yearly` = (scenario − baseline first-year interest) × the year's ordinary-income rate,
      rounded toward zero to whole krone, negative when interest falls; with `finnmarkZone` the
      Finnmark rate is used; a missing tax year or an unknown rate gives `unknown` naming the
      `data/tax/<year>.json#<path>` ref.

General
- [ ] P21 The same inputs give deep-equal results; no input is mutated.
- [ ] P22 Every synthetic example below passes as a test; every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)

- **Phase and state:** spec phase done; draft awaiting the owner's spec gate.
- **Done:** owner interview (3 rounds, 11 answers); `src/planner/SPEC.md` § Scenarios (API, rules,
  scenario JSON v1, P1–P22, invariants, examples E1–E21, config options, out of scope, open
  questions); `src/planner/CLAUDE.md`; seven `lending.*` placeholder facts (`?`); follow-up task
  files T012 (loans amortisation spec), T013 (core Rate helpers), T014 (planner config options).
  Commit "T006: hand-off spec".
- **Next step:** owner runs `pnpm task facts <id>` for each `lending.*` fact, then
  `pnpm task approve T006 spec` (or reject with a reason). At approval, set ADR 0007 to accepted.
  Then T007 spec, and T012 before any planner tests or implementation task.
- **Failing checks:** none (`pnpm check:fast`, facts tests, public-check pass).
- **Files changed:** `src/planner/SPEC.md`, `src/planner/CLAUDE.md`, `data/facts.json`,
  `docs/tasks/T006-planner-scenarios-spec.md`, `docs/tasks/T012-loans-amortisation-spec.md`,
  `docs/tasks/T013-core-rate-helpers.md`, `docs/tasks/T014-config-planner-options.md`,
  `docs/STATUS.md`.
- SPEC-QUESTION: lending-rule values and scope (`lending.*` facts) [?]; loans monthly-rate convention
  (T012) [?]; fixed-payment debt after a rate change keeps its payment [U].

## Decisions and assumptions (with labels)

- Planner in this app, page in `src/planner-web` (T007), optimiser as a separate app: ADR 0007
  (proposed; accept at this task's spec gate).
- Suggestions use fixed, documented rules, never AI (ADR 0005). Rule order: fixed costs, debt costs,
  savings target, then the rest by past spending (owner's choice, spec interview 2026-12-11).
- Output is one steady-state month (the next payment after all changes) plus per-debt first-year
  totals; no month-by-month projection (owner's choice).
- Baseline income is net as received; an added income is gross and goes through `tax`
  `periodWithholding` for a month. The interest deduction is shown separately as a yearly estimate,
  not added to monthly income (owner's choice).
- Savings target is a fixed amount or a percentage of net income (option). On a shortfall, unedited
  savings are cut first; no line goes negative; the shortfall is reported (owner's choice).
- Edited values are locked and never overwritten; the rest goes to unlocked categories in proportion
  to their average spending over the last N months (option, default 6), via core
  `allocateByWeights` (owner's choice). No rounding to whole krone [U].
- Lending checks: stress test, debt-to-income cap, loan-to-value, over a household list of borrowers
  (owner's choice). The stress test compares stressed payments against net income minus fixed costs
  minus average past spending (owner's choice; the regulation's own comparison is [?]).
- A lending check with an unknown fact returns `unknown`, never pass or fail (owner's choice). Seven
  placeholder facts `lending.*` added with label `?`; values and scope are unknown [?].
- Change kinds in v1: add loan, set rate, remove debt, add and remove income, add, set and remove
  fixed cost, set and remove borrower (owner's choice).
- The planner owns a version-1 JSON scenario format with `parseScenario` and `serialiseScenario`;
  `store` only saves the JSON (owner's choice).
- Options reach the planner as an argument; a `planner` config section follows in T014 (owner's
  choice).
- The planner does no amortisation arithmetic; it needs `amortisationSchedule` and
  `scheduleFromPayment` from `loans` (spec task T012, owner's choice) and `Rate` addition, maximum and
  a canonical string from `core` (T013).
- After a rate change a fixed-payment debt keeps its payment [U]. Loan to value counts only the added
  loan [U].
- The interest deduction uses `ordinary_income.rate` (or the Finnmark rate) of the tax-year file, as
  fact `tax.interest_deduction.scope` [V] describes.
- A scenario never changes real data or Actual Budget. Scenarios are saved through `src/store` on the
  production machine only.
- Results are estimates, not advice. Synthetic examples only, each with `"_synthetic": true`.
- Depends on T001 (Money), T002 (facts loader), T003 (tax) and loan amortisation.
