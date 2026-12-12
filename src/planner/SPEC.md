# Planner: specification

Status: Scenarios approved at the T006 spec gate (PR #30); not yet implemented.

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

A pure "what if" budget planner (ADR 0007). A scenario is a baseline (incomes, debts with terms,
fixed costs, past spending per category, borrowers) plus an ordered list of changes. For the baseline
and for the scenario the module gives one steady-state month: net income, the monthly cost of each
debt with its first-year totals, a suggested budget from fixed rules with editable values, and
lending-rule checks. It also estimates the yearly change in the interest deduction. Results are
estimates for planning, not financial advice. No AI (ADR 0005), no I/O, no clock.

## Public API (TypeScript signatures)

All exports go through `src/planner/index.ts`.

<a id="scenarios"></a>

### Scenarios

```ts
import type { Money, MoneyResult, Rate } from "../core/index.js";
import type { FactsData, Label } from "../facts/index.js";
import type { WithholdingError, WithholdingRules } from "../tax/index.js";
import type { Amortisation, LoanTermsError } from "../loans/index.js";

// ---- Inputs ----

/** How a gross income is withheld; only what a one-month period lookup needs. */
export type IncomeCard =
  | { readonly method: "table"; readonly tableNumber: string }
  | { readonly method: "percent"; readonly percent: Rate };

/** A monthly income: net as received, or gross turned into net by `tax` withholding. */
export type Income = {
  readonly id: string;
  readonly label: string;
  readonly amount:
    | { readonly kind: "net"; readonly monthly: Money }
    | { readonly kind: "gross"; readonly monthly: Money; readonly card: IncomeCard };
};

/** Remaining term: a number of months, or a fixed monthly payment (annuity only). */
export type DebtTerm =
  | { readonly kind: "months"; readonly months: number }
  | { readonly kind: "payment"; readonly payment: Money };

/** A debt as it stands now; `balance` is the current balance. */
export type Debt = {
  readonly id: string;
  readonly label: string;
  readonly balance: Money;
  readonly annualRate: Rate;
  readonly amortisation: Amortisation;
  readonly term: DebtTerm;
  readonly feePerPayment: Money;
  /** Only for a loan added by a scenario; null otherwise. Used by the loan-to-value check. */
  readonly propertyValue: Money | null;
};

/** A fixed monthly cost (housing, insurance, subscriptions); never suggested, never edited. */
export type FixedCost = { readonly id: string; readonly label: string; readonly monthly: Money };

/** A flexible spending category with past monthly totals, oldest first (amounts ≥ 0, money spent). */
export type Category = { readonly id: string; readonly label: string; readonly pastMonthly: readonly Money[] };

/** One borrower in the household, for the lending checks. `otherDebt` is debt not listed in `debts`. */
export type Borrower = { readonly id: string; readonly grossYearlyIncome: Money; readonly otherDebt: Money };

/** The baseline, or the state after a scenario's changes. Built by the caller; read-only. */
export type Plan = {
  readonly incomes: readonly Income[];
  readonly debts: readonly Debt[];
  readonly fixedCosts: readonly FixedCost[];
  readonly categories: readonly Category[];
  readonly borrowers: readonly Borrower[];
};

/** One change; applied in list order. */
export type Change =
  | { readonly kind: "add-loan"; readonly id: string; readonly label: string; readonly principal: Money;
      readonly annualRate: Rate; readonly amortisation: Amortisation; readonly termMonths: number;
      readonly feePerPayment: Money; readonly propertyValue: Money | null }
  | { readonly kind: "set-rate"; readonly debtId: string; readonly annualRate: Rate }
  | { readonly kind: "remove-debt"; readonly debtId: string }
  | { readonly kind: "add-income"; readonly id: string; readonly label: string; readonly grossMonthly: Money; readonly card: IncomeCard }
  | { readonly kind: "remove-income"; readonly incomeId: string }
  | { readonly kind: "add-fixed-cost"; readonly id: string; readonly label: string; readonly monthly: Money }
  | { readonly kind: "set-fixed-cost"; readonly fixedCostId: string; readonly monthly: Money }
  | { readonly kind: "remove-fixed-cost"; readonly fixedCostId: string }
  | { readonly kind: "set-borrower"; readonly id: string; readonly grossYearlyIncome: Money; readonly otherDebt: Money }
  | { readonly kind: "remove-borrower"; readonly borrowerId: string };

/** Values the user typed over the suggestion; each one is locked. */
export type BudgetEdits = {
  readonly savings?: Money;
  readonly categories?: Readonly<Record<string, Money>>;
};

/** A saved scenario (the JSON format is version 1, below). */
export type Scenario = {
  readonly id: string;
  readonly name: string;
  readonly changes: readonly Change[];
  readonly edits: BudgetEdits;
};

/** Planner settings; the caller maps them from the instance config (follow-up task T014). */
export type PlannerOptions = {
  /** Income year whose ordinary-income rate is used for the interest-deduction estimate. */
  readonly incomeYear: number;
  /** Use the Finnmark and Nord-Troms ordinary-income rate. */
  readonly finnmarkZone: boolean;
  readonly savings: { readonly kind: "amount"; readonly monthly: Money } | { readonly kind: "percent"; readonly percent: Rate };
  /** How many of the most recent months of past spending count; integer ≥ 1. */
  readonly pastMonths: number;
};

/** Read-only data the planner needs; `withholdingRules` may be null when no gross income is planned. */
export type PlannerContext = { readonly data: FactsData; readonly withholdingRules: WithholdingRules | null };

// ---- Outputs ----

/** A value the result relied on: a fact id or `data/tax/<year>.json#<path>`, with its stored label. */
export type Source = { readonly ref: string; readonly label: Label };

export type IncomeLine = {
  readonly id: string;
  readonly label: string;
  /** Null for a net income. */
  readonly gross: Money | null;
  /** Null for a net income. */
  readonly withholding: Money | null;
  readonly net: Money;
};

/** One debt in the steady-state month (the next payment) and over the next 12 payments. */
export type DebtCost = {
  readonly id: string;
  readonly label: string;
  readonly origin: "baseline" | "scenario";
  readonly balance: Money;
  readonly monthlyInterest: Money;
  readonly monthlyPrincipal: Money;
  readonly monthlyFee: Money;
  /** Interest + principal + fee of the next payment. */
  readonly monthlyCost: Money;
  readonly firstYearInterest: Money;
  readonly firstYearPrincipal: Money;
  readonly firstYearFees: Money;
  /** Next payment's cost at the stressed rate; null when the stress test is `unknown`. */
  readonly stressedMonthlyCost: Money | null;
};

export type BudgetLine = {
  readonly id: string;
  readonly label: string;
  readonly amount: Money;
  /** True when the amount came from `BudgetEdits`. */
  readonly edited: boolean;
  /** Average of the counted past months, rounded up to whole øre; null for savings. */
  readonly pastAverage: Money | null;
};

export type Budget = {
  /** Net income − fixed costs − debt costs; may be negative. */
  readonly available: Money;
  /** `id` "savings", label "Savings". */
  readonly savings: BudgetLine;
  /** Same order as `Plan.categories`. */
  readonly categories: readonly BudgetLine[];
  /** Money left with no unlocked category to take it; ≥ 0. */
  readonly unallocated: Money;
  /** Money missing to cover fixed costs, debt costs and locked values; ≥ 0. */
  readonly shortfall: Money;
};

export type CheckStatus = "pass" | "fail" | "unknown" | "not-applicable";

export type LendingCheck = {
  readonly rule: "stress-test" | "debt-to-income" | "loan-to-value";
  /** The added loan's id for `loan-to-value`; null otherwise. */
  readonly subject: string | null;
  readonly status: CheckStatus;
  /** The largest allowed value (stress test: 0, the lowest allowed surplus); null when unknown or not applicable. */
  readonly limit: Money | null;
  /** The value checked against `limit`; null when unknown or not applicable. */
  readonly actual: Money | null;
  /** Every fact the rule needs, sorted by `ref`; present for every status. */
  readonly sources: readonly Source[];
};

export type Evaluation = {
  readonly incomes: readonly IncomeLine[];
  readonly netIncome: Money;
  readonly fixedCostsTotal: Money;
  readonly debts: readonly DebtCost[];
  readonly debtCostsTotal: Money;
  readonly firstYearInterestTotal: Money;
  readonly budget: Budget;
  readonly lending: readonly LendingCheck[];
};

/** Scenario minus baseline, for display without arithmetic in the page. */
export type Difference = {
  readonly netIncome: Money;
  readonly fixedCostsTotal: Money;
  readonly debtCostsTotal: Money;
  readonly firstYearInterestTotal: Money;
  readonly savings: Money;
  readonly categories: readonly { readonly id: string; readonly amount: Money }[];
  readonly shortfall: Money;
};

/** Estimated yearly change in tax from the change in deductible interest; positive means less tax. */
export type DeductionEstimate =
  | { readonly status: "estimate"; readonly yearly: Money; readonly sources: readonly Source[] }
  | { readonly status: "unknown"; readonly sources: readonly Source[] };

export type ScenarioEvaluation = {
  readonly scenarioId: string;
  readonly baseline: Evaluation;
  readonly scenario: Evaluation;
  readonly difference: Difference;
  readonly interestDeduction: DeductionEstimate;
};

// ---- Errors ----

/** One problem in a scenario document; `message` names the rule and never contains a value from the input. */
export type ScenarioIssue = { readonly path: string; readonly message: string };

export type PlannerError =
  | { readonly kind: "invalid-options"; readonly field: string }
  | { readonly kind: "invalid-plan"; readonly path: string; readonly rule: string }
  | { readonly kind: "duplicate-id"; readonly collection: "incomes" | "debts" | "fixedCosts" | "categories" | "borrowers"; readonly id: string }
  | { readonly kind: "unknown-reference"; readonly change: number; readonly id: string }
  | { readonly kind: "invalid-edit"; readonly id: string }
  | { readonly kind: "no-withholding-rules"; readonly incomeId: string }
  | { readonly kind: "withholding"; readonly incomeId: string; readonly error: WithholdingError }
  | { readonly kind: "loan"; readonly debtId: string; readonly error: LoanTermsError };

// ---- Functions ----

/** Validates a version-1 scenario document (parsed JSON); every issue is reported, never just the first. */
export function parseScenario(input: unknown): MoneyResult<Scenario, readonly ScenarioIssue[]>;

/** The version-1 JSON value of a scenario; `parseScenario(serialiseScenario(s))` gives `s` back. */
export function serialiseScenario(scenario: Scenario): unknown;

/** Applies the changes in order to a validated plan; never mutates its input. */
export function applyChanges(plan: Plan, changes: readonly Change[]): MoneyResult<Plan, PlannerError>;

/** Suggests a budget for one month from totals, categories, options and locked edits. */
export function suggestBudget(
  input: {
    readonly netIncome: Money;
    readonly fixedCostsTotal: Money;
    readonly debtCostsTotal: Money;
    readonly categories: readonly Category[];
  },
  options: PlannerOptions,
  edits: BudgetEdits,
): MoneyResult<Budget, PlannerError>;

/** Evaluates baseline and scenario (edits apply to the scenario only), their difference and the deduction estimate. */
export function evaluateScenario(
  context: PlannerContext,
  baseline: Plan,
  scenario: Scenario,
  options: PlannerOptions,
): MoneyResult<ScenarioEvaluation, PlannerError>;
```

#### Needed from other modules

- **`src/loans`** (amortisation; specified in `src/loans/SPEC.md` § Amortisation by T012, which keeps
  these names and meanings and adds an optional last `conventions` argument to both functions; the
  planner omits it, so `DEFAULT_LOAN_CONVENTIONS` apply):

  ```ts
  export type Amortisation = "annuity" | "serial";
  export type LoanTerms = { readonly principal: Money; readonly annualRate: Rate; readonly termMonths: number;
    readonly amortisation: Amortisation; readonly feePerPayment: Money };
  /** One payment; `payment` = interest + principal (fee excluded). `index` is 1-based. */
  export type ScheduleRow = { readonly index: number; readonly payment: Money; readonly interest: Money;
    readonly principal: Money; readonly fee: Money; readonly balanceAfter: Money };
  export type LoanTermsError = { readonly kind: "invalid-terms"; readonly field: string } | { readonly kind: "payment-too-low" };
  /** Payment schedule until the balance is 0. */
  export function amortisationSchedule(terms: LoanTerms): MoneyResult<readonly ScheduleRow[], LoanTermsError>;
  /** Annuity schedule for a fixed payment (interest + principal) until the balance is 0; the last payment may be smaller. */
  export function scheduleFromPayment(balance: Money, annualRate: Rate, payment: Money, feePerPayment: Money): MoneyResult<readonly ScheduleRow[], LoanTermsError>;
  ```

  Conventions (T012): each month's interest is the opening balance × annual rate ÷ 12, rounded once
  (default half-away-from-zero); the annuity payment is the smallest whole-øre payment that clears the
  balance within the term; a schedule longer than 1 200 rows gives `payment-too-low`. The planner does
  no amortisation arithmetic of its own (ADR 0007: no copies).
- **`src/core`**: adding two `Rate`s and taking the larger of two `Rate`s, for the stressed rate.
  Core has neither today [V: `src/core/SPEC.md`]; follow-up task T013 adds them.
- **`src/tax`**: `periodWithholding` (exists, T003).
- **`src/facts`**: `getFact`, `asRate`, `asDecimal`, `taxYear`, `known` (exist, T002).

#### Rules

Amounts are øre. "Rounded up" or "down" means to whole øre unless whole krone is stated.

**Plan validation** (both the baseline and the result of `applyChanges`), first problem returned, in
this order:
1. Ids are non-empty and match `^[a-z0-9][a-z0-9-]*$` (at most 64 characters); labels are non-empty,
   at most 100 characters: `invalid-plan` with the path (e.g. `debts[1].id`) and rule `id` or `label`.
2. Within each collection ids are unique: `duplicate-id` with the collection and id.
3. Every Money field is ≥ 0: `invalid-plan`, rule `non-negative`.
4. `term.months` is an integer ≥ 1 (rule `term-months`); `term.kind: "payment"` requires
   `amortisation: "annuity"` (rule `payment-term-annuity`) and `payment` > 0 (rule `positive-payment`).
5. All categories have the same number of past months (rule `same-history-length`).
6. `propertyValue` is null for every baseline debt (rule `baseline-property-value`).

**Options validation**: `pastMonths` not an integer ≥ 1 gives `invalid-options` field `pastMonths`; a
negative `savings.monthly`, or a percent that makes the target negative, gives field `savings`.

**Changes** (`applyChanges`), in list order; `change` in errors is the 0-based index:
- `add-loan` appends a debt with `balance = principal`, `term = { kind: "months", months: termMonths }`.
  `add-income` appends a gross income. `add-fixed-cost` appends a fixed cost. An id already used in
  that collection gives `duplicate-id`.
- `set-rate` replaces the debt's `annualRate`; the term is kept (a months term: same remaining months,
  so the payment is recomputed; a payment term: same payment, so the length changes) [U: decision].
- `set-fixed-cost` replaces `monthly`. `set-borrower` replaces the borrower with that id, or appends one.
- `remove-*` removes the item. How a paid-off debt is paid is not modelled.
- An id that is not in the plan at that point gives `unknown-reference` with the index and id (so
  `set-rate` after `remove-debt` of the same id fails).
- The result is validated as a plan.

**Incomes**: a net income gives `net = monthly`. A gross income gives `withholding =
periodWithholding(rules, card, "month", monthly).amount` and `net = monthly − withholding`. The planner
builds a full `WithholdingCard` from `IncomeCard` with the month fields `holidayPayMonth: 6`,
`halfTaxMonth: 12`, `holidayPayRule: "holiday-pay-exempt"`; `periodWithholding` uses no month rule,
so they do not change the result [V: `src/tax/SPEC.md` § Period withholding]. Holiday pay and the
half-tax month are outside the steady-state month. A gross income with `withholdingRules` null gives
`no-withholding-rules`; a tax error gives `withholding` with the income id and the error unchanged.
`netIncome` is the sum of `net`.

**Debts**: the schedule is `amortisationSchedule({ principal: balance, annualRate, termMonths:
months, amortisation, feePerPayment })` for a months term, or `scheduleFromPayment(balance,
annualRate, payment, feePerPayment)` for a payment term. A loans error gives `loan` with the debt id.
The monthly fields come from row 1 (the next payment); `monthlyCost = payment + fee` of row 1. The
first-year fields are sums over the first `min(12, rows)` rows. A zero balance gives no rows and every
field 0. `debtCostsTotal` and `firstYearInterestTotal` are sums over all debts.

**Budget** (`suggestBudget`; `evaluateScenario` uses no edits for the baseline):
1. `available = netIncome − fixedCostsTotal − debtCostsTotal`.
2. Savings target: `amount` gives `monthly`; `percent` gives `multiply(netIncome, percent, "floor")`.
   An edited savings value replaces the target and is kept as is.
3. Unedited savings = `min(target, max(available, 0))`: savings are cut first when money is short.
4. `pastAverage` of a category: with `k = min(pastMonths, history length)`, the sum of the last `k`
   months divided by `k`, rounded up (the first part of core `allocate(sum, k)`); 0 when `k = 0`.
5. `rest = available − savings − sum(edited category values)`.
6. If `rest ≥ 0`: when there are unlocked categories, `rest` is split with core
   `allocateByWeights(rest, weights)` where the weights are the unlocked categories' `pastAverage` in
   øre, in `Plan.categories` order. If every weight is 0 it is split with `allocate(rest, n)`
   instead. With no unlocked category, `unallocated = rest`. `shortfall = 0`.
7. If `rest < 0`: every unlocked category gets 0, `unallocated = 0`, `shortfall = −rest`.
8. An edit for a category id not in the plan, or a negative edit value, gives `invalid-edit` with the
   id (`"savings"` for savings).

**Lending checks** (one list per evaluation: `stress-test`, then `debt-to-income`, then one
`loan-to-value` per debt added by the scenario, in plan order). Each rule needs the facts below. If
any of them is unknown (label `?`), the check's status is `unknown`, `limit` and `actual` are null,
and the other checks still run. `sources` lists every needed fact with its stored label, sorted.

| Rule | Facts needed |
|---|---|
| stress-test | `lending.regulation.in_force`, `lending.stress_test.rate_addition`, `lending.stress_test.minimum_rate`, `lending.stress_test.scope` |
| debt-to-income | `lending.regulation.in_force`, `lending.debt_to_income.max_factor`, `lending.debt_to_income.debt_scope` |
| loan-to-value | `lending.regulation.in_force`, `lending.loan_to_value.max_share` |

Units: `rate_addition` percent (percentage points, read with `asRate`), `minimum_rate` percent,
`max_factor` factor (read with `asDecimal`), `max_share` percent; `in_force`, `scope` and `debt_scope`
text.

The text facts (`in_force`, `scope`, `debt_scope`) are not parsed; the code applies the rules below
and relies on those facts to confirm them. If a verified fact contradicts a rule here, this SPEC is
amended before the code changes.

- **Stress test** [U: interpretation]: for every debt, stressed rate = the larger of (rate +
  `rate_addition`) and `minimum_rate`. Stressed cost = row 1 payment + fee of
  `amortisationSchedule` with the stressed rate over the remaining months (for a payment term: the
  number of rows of its schedule at the current rate). `actual` = surplus = `netIncome −
  fixedCostsTotal − Σ stressedMonthlyCost − Σ pastAverage` over all categories; `limit = 0`;
  `pass` iff surplus ≥ 0.
- **Debt to income**: `actual` = Σ debt balances + Σ `borrowers.otherDebt`; `limit =
  multiply(Σ grossYearlyIncome, max_factor, "floor")`; `pass` iff actual ≤ limit. No borrowers gives
  `not-applicable`.
- **Loan to value**, per added loan: `actual = principal`; `limit = multiply(propertyValue,
  max_share, "floor")`; `pass` iff actual ≤ limit. `propertyValue` null gives `not-applicable`. Only
  the added loan counts, not other debt secured on the same property [U].

**Interest deduction**: with `Y = options.incomeYear`, the rate is `ordinary_income.rate` (or
`ordinary_income.rate_finnmark_nord_troms` when `finnmarkZone`) of `data/tax/Y.json`. `yearly` =
(scenario `firstYearInterestTotal` − baseline `firstYearInterestTotal`) × rate, rounded toward zero to
whole krone. Basis: fact `tax.interest_deduction.scope` [V] (ordinary income only). A missing year or
an unknown value gives `unknown`. `sources`: `data/tax/Y.json#<path>` with the value's label, and
`tax.interest_deduction.scope`.

**Evaluation order** (`evaluateScenario`), first error returned: options; baseline plan; changes;
baseline evaluation (incomes, debts, budget, lending); scenario evaluation (edits applied); then the
difference and the deduction. `Difference.categories` follows `Plan.categories` order.

#### Scenario document (JSON, version 1)

Keys are snake_case; money is integer øre in fields ending `_ore`; rates are decimal strings in
percent (parsed with core `parsePercent`), as in the instance config. Unknown keys are rejected at
every level. An optional top-level `"_synthetic": true` is allowed for fixtures (`false` is rejected).

```json
{
  "_synthetic": true,
  "version": 1,
  "id": "scn-001",
  "name": "Example scenario",
  "changes": [
    { "kind": "add-loan", "id": "loan-new", "label": "home", "principal_ore": 60000000, "rate": "0",
      "amortisation": "serial", "term_months": 300, "fee_per_payment_ore": 0, "property_value_ore": 75000000 },
    { "kind": "set-rate", "debt_id": "debt-001", "rate": "6" },
    { "kind": "remove-debt", "debt_id": "debt-002" },
    { "kind": "add-income", "id": "inc-new", "label": "new job", "gross_monthly_ore": 5000000,
      "card": { "method": "percent", "percent": "30" } },
    { "kind": "remove-income", "income_id": "inc-001" },
    { "kind": "add-fixed-cost", "id": "fc-new", "label": "new cost", "monthly_ore": 100000 },
    { "kind": "set-fixed-cost", "fixed_cost_id": "fc-housing", "monthly_ore": 1200000 },
    { "kind": "remove-fixed-cost", "fixed_cost_id": "fc-insurance" },
    { "kind": "set-borrower", "id": "b2", "gross_yearly_ore": 40000000, "other_debt_ore": 0 },
    { "kind": "remove-borrower", "borrower_id": "b3" }
  ],
  "edits": { "savings_ore": 600000, "categories": { "cat-food": 1000000 } }
}
```

- `card` is `{ "method": "table", "table_number": "<string>" }` or `{ "method": "percent", "percent":
  "<rate>" }`. `property_value_ore` may be null. `edits` is required; both its keys are optional.
- Ids and labels follow the plan rules. Amounts are safe integers ≥ 0; `term_months` an integer ≥ 1.
- `serialiseScenario` writes the same shape without `_synthetic`, with rates as the shortest decimal
  string that parses back to the same `Rate` [U: needs a core Rate-to-string; part of T013].

## Acceptance criteria

### Scenarios (T006)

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

## Invariants

Property tests over generated synthetic plans, scenarios, options and edits:

- Budget identity: `fixedCostsTotal + debtCostsTotal + savings + Σ categories + unallocated −
  shortfall = netIncome`, exactly, in øre.
- Every budget line, `unallocated` and `shortfall` is ≥ 0; `unallocated > 0` only when no category is
  unlocked; `shortfall > 0` only when every unlocked category is 0 and savings are 0 or edited.
- Every edited value appears unchanged in the result; adding or removing changes never alters it.
- With a fixed savings amount and no edits, raising `netIncome` never lowers the total of the
  categories or the savings.
- No changes and no edits: scenario equals baseline and the difference is zero.
- `Difference` fields equal scenario minus baseline for every field.
- `parseScenario(serialiseScenario(s))` deep-equals `s`.
- A lending check is `unknown` exactly when one of its needed facts is unknown; it is never `pass`
  or `fail` on an unknown fact.
- Pure and deterministic: no I/O, no clock, no randomness; inputs are not mutated.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

Every example and fixture carries `"_synthetic": true`. Amounts below are whole NOK for reading;
tests use øre (× 100). Debts at rate 0 keep the numbers independent of the loans conventions.

Shared baseline B: income `inc-001` net 40 000. Fixed costs `fc-housing` 10 000, `fc-insurance`
2 000 (total 12 000). Debt `debt-001` serial, balance 120 000, rate "0", 120 months, fee 0.
Categories (oldest first): `cat-food` [6 000, 6 000, 6 000, 6 000], `cat-transport` [9 000, 2 000,
2 000, 2 000], `cat-other` [2 000, 2 000, 2 000, 2 000]. Borrowers `b1` gross 600 000, other debt 0;
`b2` gross 400 000, other debt 100 000. Options: `pastMonths` 3, savings percent "10", income year of
the synthetic tax data. Change A = add-loan `loan-new` serial, 600 000, rate "0", 300 months, fee 0,
property value 750 000.

| # | Scenario | Expected |
|---|---|---|
| E1 | baseline B | debt-001 monthly cost 1 000, first-year principal 12 000, interest 0; available 27 000; savings 4 000; past averages 6 000 / 2 000 / 2 000 (the old 9 000 is not counted); food 13 800, transport 4 600, other 4 600 |
| E2 | A | debt costs 3 000; available 25 000; savings 4 000; 12 600 / 4 200 / 4 200; difference: debt costs +2 000, food −1 200, transport −400, other −400 |
| E3 | A, edit food 10 000 | food 10 000 (edited), transport 5 500, other 5 500 |
| E4 | A, edit food 25 000 | transport 0, other 0, shortfall 4 000 |
| E5 | A, edit savings 6 000 | 11 400 / 3 800 / 3 800 |
| E6 | A + add-fixed-cost `fc-new` 30 000 | available −5 000; savings 0; all categories 0; shortfall 5 000 |
| E7 | E6, edit savings 4 000 | savings 4 000 (edited); shortfall 9 000 |
| E8 | `suggestBudget`: net 101 øre, no costs, savings amount 0, weights as B | food 61 øre, transport 20 øre, other 20 øre |
| E9 | two categories with no history, rest 1 000 | 500 / 500 |
| E10 | no categories, rest 1 000 | `unallocated` 1 000 |
| E11 | remove-income `inc-001`, add-income `inc-new` gross 50 000, percent card "30" | withholding 15 000, net 35 000 |
| E12 | add-income with a table card and `withholdingRules` null | error `no-withholding-rules`, `inc-new` |
| E13 | set-rate `debt-999` | error `unknown-reference`, change 0 |

Lending and deduction, with synthetic facts (invented values, not the real rules): `rate_addition`
"2", `minimum_rate` "8", `max_factor` "4", `max_share` "80", text facts "synthetic", all label `V`;
synthetic tax year with ordinary rate "20". Interest figures in E14 and E18 use the loans convention
of annual rate ÷ 12 on the opening balance each month (decided in T012; the values involve no
rounding, so they hold for every interest rounding mode; loans criterion A14 checks them).

| # | Scenario | Expected |
|---|---|---|
| E14 | A | stressed rate 8 % for both debts; stressed cost debt-001 1 800, loan-new 6 000; surplus 40 000 − 12 000 − 7 800 − 10 000 = 10 200: pass, `limit` 0 |
| E15 | A + add-fixed-cost 20 000 | surplus −9 800: fail |
| E16 | A | debt to income: actual 820 000, limit 4 000 000: pass. With principal 3 780 000: actual 4 000 000: pass; 1 øre more: fail |
| E17 | A | loan to value: actual 600 000, limit 600 000: pass; principal 1 øre more: fail; property value null: `not-applicable` |
| E18 | set-rate `debt-001` "6" | debt-001 monthly interest 600, cost 1 600; first-year interest 6 870; deduction 6 870 × 20 % = 1 374 |
| E19 | set-rate `debt-001` "7" | stressed rate 9 % (7 + 2 is above 8) |
| E20 | baseline B, no borrowers | debt to income `not-applicable` |
| E21 | A with every lending fact `?` | stress test, debt to income and loan to value all `unknown` with null `limit` and `actual` |

## Config options

Planner options reach `evaluateScenario` as `PlannerOptions`. Follow-up task T014 adds a `planner`
section to the instance-config schema; the caller maps it. Owner values live in the private instance
config; the values below are synthetic.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `planner.savings.kind` | `"amount"` \| `"percent"` | required | How the monthly savings target is set | `"percent"` |
| `planner.savings.monthly_ore` | Money ≥ 0 | required iff kind is `amount` | Fixed monthly savings target | `400000` |
| `planner.savings.percent` | decimal string, percent ≥ 0 | required iff kind is `percent` | Savings target as a share of net income | `"10"` |
| `planner.past_spending_months` | integer ≥ 1 | `6` | How many recent months of spending set the category weights | `6` |
| `tax.income_year` (existing) | integer | required | Year of the ordinary-income rate for the deduction estimate | `2026` |
| `tax.finnmark_zone` (existing) | boolean | required | Use the Finnmark and Nord-Troms rate | `false` |

## Out of scope

- Building the baseline (reading incomes, balances, fixed costs and past spending from the store or
  Actual Budget): the page task T007 or a later task.
- The page, HTTP routes and saving scenarios to the store (T007, `src/store`).
- Month-by-month projections, holiday pay, the half-tax month and changes that start at a date.
- How a paid-off debt is paid, and transfers between savings and debt.
- Lending rules beyond the three checks: the banks' discretionary exception quota, residual-income
  standard budgets, and lender-specific policies.
- Withholding beyond a one-month period lookup; tax-card changes and the full yearly tax projection.
- Rounding suggestions to whole krone or larger steps.
- The optimiser (a separate app, ADR 0007).
- Any AI (ADR 0005). Any write to Actual Budget or real transactions.

## Open questions

- Lending-rule values and scope [?]: facts `lending.regulation.in_force`,
  `lending.stress_test.rate_addition`, `lending.stress_test.minimum_rate`, `lending.stress_test.scope`,
  `lending.debt_to_income.max_factor`, `lending.debt_to_income.debt_scope`,
  `lending.loan_to_value.max_share`. The owner runs `pnpm task facts <fact-id>` for each.
- Does the stress test apply to every debt, including student loans and fixed-payment debts, and is it
  checked against a residual-income budget rather than past spending [?]: fact
  `lending.stress_test.scope`. Using past spending as the living cost is the owner's choice [U].
- Does the debt-to-income cap count all debt of all borrowers, including student loans [?]: fact
  `lending.debt_to_income.debt_scope`.
- Does the loan-to-value limit count other debt secured on the same property [?]; this SPEC counts only
  the added loan [U].
- After a rate change, does a fixed-payment debt keep its payment (this SPEC) or its end date [U]?
  Lenders differ; it may become an option.
- Monthly-rate convention and rounding of the loans schedule: decided in T012 (annual ÷ 12 on the
  opening balance, rounded once; see `src/loans/SPEC.md` § Amortisation). Resolved.
- Core needs `Rate` addition, maximum and a canonical decimal string [V that they are missing]: T013.
