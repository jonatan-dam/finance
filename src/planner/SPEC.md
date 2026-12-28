# Planner: specification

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

/** How a gross income is withheld; only what a one-month period lookup needs. `percent` is from 0 to 100. */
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
  /** The total limit of a credit line; null for any other debt. Used only by the lending checks. */
  readonly creditLimit: Money | null;
  /** Only for a loan added by a scenario; null otherwise. Used by the loan-to-value check. */
  readonly propertyValue: Money | null;
  /** Other debt secured on the same home as an added loan, shared housing debt included; 0 otherwise. */
  readonly otherSecuredDebt: Money;
};

/** A fixed monthly cost (housing, insurance, subscriptions); never suggested, never edited. */
export type FixedCost = { readonly id: string; readonly label: string; readonly monthly: Money };

/** A flexible spending category with past monthly totals, oldest first (amounts ≥ 0, money spent). */
export type Category = { readonly id: string; readonly label: string; readonly pastMonthly: readonly Money[] };

/**
 * One borrower in the household, for the lending checks. `grossYearlyIncome` is the yearly income that
 * counts under fact `lending.debt_to_income.debt_scope`. `otherDebt` is debt not listed in `debts`
 * (credit lines at their full limit); the stress test cannot pass while any is above 0.
 */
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
      readonly feePerPayment: Money; readonly propertyValue: Money | null; readonly otherSecuredDebt: Money }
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

/** A saved scenario (the JSON format is version 1, below). `name` follows the label rule. */
export type Scenario = {
  readonly id: string;
  readonly name: string;
  readonly changes: readonly Change[];
  readonly edits: BudgetEdits;
};

/** Planner settings; the caller maps them from the instance config (`planner` section, T014). */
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
  /** Next payment's cost at the stressed rate on the lending amount; null when a stress-test fact is unknown. */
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
  /** Why the status is `unknown`; null for every other status. `other-debt` only for the stress test. */
  readonly reason: "unknown-fact" | "other-debt" | null;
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
  /** Scenario minus baseline `budget.available` (T043). */
  readonly available: Money;
  readonly savings: Money;
  readonly categories: readonly { readonly id: string; readonly amount: Money }[];
  /** Scenario minus baseline `budget.unallocated` (T043). */
  readonly unallocated: Money;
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

- **`src/loans`** (amortisation; exists, T017; specified in `src/loans/SPEC.md` § Amortisation, which
  keeps these names and meanings and adds an optional last `conventions` argument to both functions;
  the planner omits it, so `DEFAULT_LOAN_CONVENTIONS` apply):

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
- **`src/core`**: `addRates` and `maxRate` for the stressed rate, `rateToPercentString` for
  `serialiseScenario`, and `rateSign` and `compareRates` for the card percent range (exist, T013)
  [V: `src/core/index.ts`].
- **`src/tax`**: `periodWithholding` (exists, T003).
- **`src/facts`**: `getFact`, `asRate`, `asDecimal`, `taxYear`, `known` (exist, T002).

#### Rules

Amounts are øre. "Rounded up" or "down" means to whole øre unless whole krone is stated.

**Plan validation**, first problem returned, in this order. Rules 1–6 apply to the baseline and to the
result of `applyChanges`; rule 7 applies only to the baseline passed to `evaluateScenario`:
1. Ids are non-empty and match `^[a-z0-9][a-z0-9-]*$` (at most 64 characters); labels are 1 to
   100 characters long: `invalid-plan` with the path (e.g. `debts[1].id`) and rule `id` or `label`.
   The length of a label is its number of UTF-16 code units (the string's `length`) [V: decision,
   T029]. A letter such as `å` (U+00E5) counts as 1, and a character above U+FFFF, such as most emoji,
   as 2. The text is counted as given: it is not trimmed, normalised or checked for valid Unicode.
2. Within each collection ids are unique: `duplicate-id` with the collection and id.
3. Every Money field is ≥ 0: `invalid-plan`, rule `non-negative`. Then every percentage card's
   `percent` is from 0 to 100, both ends included: rule `card-percent-range`, path
   `incomes[i].amount.card.percent` of the first such income. The exact value is compared, without
   rounding. The bounds define a share of the gross income; they are not rates, so they need no fact.
4. `term.months` is an integer ≥ 1 (rule `term-months`, path `debts[i].term.months`);
   `term.kind: "payment"` requires `amortisation: "annuity"` (rule `payment-term-annuity`, path
   `debts[i].amortisation`) and `payment` > 0 (rule `positive-payment`, path `debts[i].term.payment`).
5. A debt with a `creditLimit` has a months term (rule `credit-limit-months-term`, path
   `debts[i].creditLimit`): a fixed payment chosen for today's balance says nothing about repaying the
   full limit [U: decision].
6. All categories have the same number of past months (rule `same-history-length`, path
   `categories[i].pastMonthly` of the first category whose number differs from that of
   `categories[0]`).
7. For every baseline debt `propertyValue` is null (rule `baseline-property-value`) and
   `otherSecuredDebt` is 0 (rule `baseline-other-secured-debt`).

**Options validation**: `pastMonths` not an integer ≥ 1 gives `invalid-options` field `pastMonths`; a
negative `savings.monthly`, or a percent that makes the target negative, gives field `savings`.

**Changes** (`applyChanges`), in list order; `change` in errors is the 0-based index:
- `add-loan` appends a debt with `balance = principal`, `term = { kind: "months", months: termMonths }`,
  `creditLimit` null, and `propertyValue` and `otherSecuredDebt` from the change. It is always an
  instalment loan. `otherSecuredDebt` is used only by the loan-to-value check: it adds no debt cost
  and no debt to the other checks, because that debt may already be listed elsewhere in the plan.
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
field except `stressedMonthlyCost` 0 (a credit line with a zero balance still has a stressed cost).
`creditLimit` never changes a cost or the budget. `debtCostsTotal` and `firstYearInterestTotal` are
sums over all debts. `origin` is `scenario` exactly when an `add-loan` change of the scenario has the
debt's id, also when that id was first freed by `remove-debt`.

**Budget** (`suggestBudget`; `evaluateScenario` uses no edits for the baseline):
1. `available = netIncome − fixedCostsTotal − debtCostsTotal`.
2. Savings target: `amount` gives `monthly`; `percent` gives `multiply(netIncome, percent, "floor")`,
   or 0 when that is negative (a negative `netIncome`, possible only in a direct `suggestBudget`
   call). An edited savings value replaces the target and is kept as is.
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
`loan-to-value` per debt with origin `scenario`, in plan order). Each rule needs the facts below. If
any of them is unknown (label `?` or value "unknown"), the check's status is `unknown` with reason
`unknown-fact`, `limit` and `actual` are null, and the other checks still run. This comes before every
other outcome, `not-applicable` included. `sources` lists every needed fact with its stored label,
sorted.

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
amended before the code changes. T026 checked the rules against the facts read on 2026-12-12.

- **Lending amount** of a debt: its `balance`, or the larger of `balance` and `creditLimit` for a
  credit line. The stress test counts credit lines at full use of their limits [V: fact
  `lending.stress_test.scope`]. Debt to income does the same; the regulation does not say [U: the
  stricter reading].
- **Household**: all borrowers are checked together, with every listed debt counted in full, student
  loans and joint debt included. "Total debt" is the regulation's wording [V:
  `lending.stress_test.scope`, `lending.debt_to_income.debt_scope`]; counting student loans and not
  splitting joint debt is an assumption [U], see Open questions.
- **Stress test** [U: interpretation]: for every debt, stressed rate = the larger of (rate +
  `rate_addition`) and `minimum_rate`. Stressed cost = row 1 payment + fee of
  `amortisationSchedule` with the lending amount as principal and the stressed rate over the remaining
  months (for a payment term: the number of rows of its schedule at the current rate); 0 when the
  lending amount is 0. Surplus = `netIncome − fixedCostsTotal − Σ stressedMonthlyCost − Σ pastAverage`
  over all categories. With `otherDebt` = Σ `borrowers.otherDebt`:
  - surplus < 0: `fail` (other debt could only lower the surplus), `limit = 0`, `actual` = surplus;
  - surplus ≥ 0 and `otherDebt` = 0: `pass`, `limit = 0`, `actual` = surplus;
  - surplus ≥ 0 and `otherDebt` > 0: `unknown` with reason `other-debt`, `limit` and `actual` null. The
    regulation stresses total debt [V], but an amount without a rate and a term has no stressed cost.
    `stressedMonthlyCost` is still given per listed debt. Listing the debt in `debts` gives an answer.

  **Fixed-rate loans** are stressed like any other, on today's balance. The regulation uses the balance
  at the end of the fixed period [V: `lending.stress_test.scope`]. With the same income and expenses
  this SPEC's rule is the stricter one, so it can fail a loan that a lender would accept [U: own
  reasoning].
- **Debt to income**: `actual` = Σ lending amounts + Σ `borrowers.otherDebt`; `limit =
  multiply(Σ grossYearlyIncome, max_factor, "floor")`; `pass` iff actual ≤ limit. No borrowers gives
  `not-applicable`. The planner does not derive or check `grossYearlyIncome`: the user of the app enters
  the income that counts under `lending.debt_to_income.debt_scope`.
- **Loan to value**, per added loan: `actual = principal + otherSecuredDebt`; `limit =
  multiply(propertyValue, max_share, "floor")`; `pass` iff actual ≤ limit. `propertyValue` null gives
  `not-applicable`, whatever `otherSecuredDebt` is. All loans secured on the home count, shared
  housing debt included [V: notes of `lending.loan_to_value.max_share`]. When a scenario adds two loans
  on the same home, each one's `otherSecuredDebt` includes the other loan; the planner does not link
  them. `propertyValue` is the cautious market value the user of the app enters.

**Interest deduction**: with `Y = options.incomeYear`, the rate is `ordinary_income.rate` (or
`ordinary_income.rate_finnmark_nord_troms` when `finnmarkZone`) of `data/tax/Y.json`. `yearly` =
(scenario `firstYearInterestTotal` − baseline `firstYearInterestTotal`) × rate, rounded toward zero to
whole krone. Basis: fact `tax.interest_deduction.scope` [V] (ordinary income only). The status is
`unknown` when the data has no tax year Y, when the rate is unknown, or when the label of
`tax.interest_deduction.scope` is `?`; this also holds when the interest does not change. `sources`
has two entries for either status, in this order: `data/tax/Y.json#ordinary_income.<key>` with the
rate's stored label, or `?` when the tax year is missing; then `tax.interest_deduction.scope` with its
stored label.

**Evaluation order** (`evaluateScenario`), first error returned: options; baseline plan; changes;
baseline evaluation (incomes, debts, budget, lending); scenario evaluation (edits applied); then the
difference and the deduction. `Difference.categories` follows `Plan.categories` order.

**Thrown errors**: as in core and loans, data-dependent failures are results, while programmer errors
and out-of-range amounts throw and are not caught: `UnknownFactError` for a needed fact id that is
missing from the data, `TypeError` for a `Rate` not built by core, `RangeError` for an amount outside
the safe-integer range [U: decision].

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
      "amortisation": "serial", "term_months": 300, "fee_per_payment_ore": 0, "property_value_ore": 75000000,
      "other_secured_debt_ore": 0 },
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
  "<rate>" }`. `property_value_ore` is required and may be null; `other_secured_debt_ore` is required
  (0 when there is none). `edits` is required; both its keys are optional.
- The version stays 1 although T026 adds `other_secured_debt_ore` and T027 limits the card percent: no
  part of the app writes scenario documents yet [V: `src/planner-web` has no code].
- Ids and labels follow the plan rules. Amounts are safe integers ≥ 0; `term_months` an integer ≥ 1.
- `name` follows the label rule: 1 to 100 UTF-16 code units, counted as given, not trimmed. Only
  `parseScenario` checks it; `evaluateScenario` does not read the name.
- A card `percent` is from 0 to 100, both ends included, with the same exact comparison as plan
  validation. A value outside gives one issue at the card's `percent` path, e.g.
  `changes[3].card.percent`. The `rate` of a loan has no such range here.
- `serialiseScenario` does not validate: a `Scenario` built in code with a name or card percent outside
  these rules gives a document that `parseScenario` rejects.
- `serialiseScenario` writes the same shape without `_synthetic`, with rates as the shortest decimal
  string that parses back to the same `Rate` (core `rateToPercentString`, T013).

## Acceptance criteria

### Scenarios (T006, amended in T026)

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
      percent, "floor")`, or 0 when that is negative; when `available` is below the target, unedited
      savings equal `max(available, 0)`.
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

### Open questions settled (T027)

Only P27 and P28 change behaviour. The others state what the code already does.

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
- [ ] P33 The shortfall invariant below holds as a property test over generated totals, categories and
      edits, negative net incomes included.

### Name and label length (T029)

The code already does this; the criteria add tests and no behaviour change. 😀 is U+1F600: one code
point, two UTF-16 code units.

- [ ] P34 Plan validation: a label of 50 × 😀 (100 code units) is accepted, and the same text plus `x`
      (101 code units, 51 code points) gives `invalid-plan` with rule `label` and the label's path.
      This holds for incomes, debts, fixed costs and categories, from `evaluateScenario` for a baseline
      and from `applyChanges`.
- [ ] P35 Scenario document: with the same two texts, the `label` of `add-loan`, `add-income` and
      `add-fixed-cost`, and the `name`, each parse unchanged with the first and give exactly one issue,
      at that field's path, with the second.
- [ ] P36 The length invariant below holds as a property test over generated strings of 0 to 110 code
      units that mix characters of one and of two code units, for a plan label, a document label and
      the `name`.

### Differences of available and unallocated (T043)

The planner page shows a difference for these two amounts and does no money arithmetic itself
(`src/planner-web/SPEC.md` § Scenario page).

- [ ] P37 `difference.available` and `difference.unallocated` equal the scenario's minus the baseline's
      `budget.available` and `budget.unallocated`, in øre, for a rise, a fall and no change (examples
      E33 and E34). No other field of `ScenarioEvaluation` changes.
- [ ] P38 The two difference identities below hold as property tests over generated plans, scenarios
      and edits, shortfalls and plans without categories included.

## Invariants

Property tests over generated synthetic plans, scenarios, options and edits:

- Budget identity: `fixedCostsTotal + debtCostsTotal + savings + Σ categories + unallocated −
  shortfall = netIncome`, exactly, in øre.
- Every budget line, `unallocated` and `shortfall` is ≥ 0; `unallocated > 0` only when no category is
  unlocked; `shortfall > 0` only when every unlocked category is 0 and (savings are 0 or edited, or a
  category is edited).
- Every gross income line has 0 ≤ `withholding` ≤ `gross`, so in an `Evaluation` every `net` and
  `netIncome` is ≥ 0.
- Every edited value appears unchanged in the result; adding or removing changes never alters it.
- With a fixed savings amount and no edits, raising `netIncome` never lowers the total of the
  categories or the savings.
- No changes and no edits: scenario equals baseline and the difference is zero.
- `Difference` fields equal scenario minus baseline for every field.
- Difference identities (T043), exactly, in øre: `available = netIncome − fixedCostsTotal −
  debtCostsTotal`, and `available = savings + Σ categories + unallocated − shortfall`, where every term
  is the field of `Difference`.
- `parseScenario(serialiseScenario(s))` deep-equals `s` for every `s` that follows the document's rules.
- A label or a scenario `name` meets the label rule exactly when it has 1 to 100 UTF-16 code units.
- A lending check is `unknown` exactly when one of its needed facts is unknown, or, for the stress
  test only, when Σ `otherDebt` > 0 and the surplus is ≥ 0. It is never `pass` or `fail` on an unknown
  fact, and the stress test is never `pass` while Σ `otherDebt` > 0.
- Raising a `creditLimit`, an `otherDebt` or an `otherSecuredDebt` never turns a check that is not
  `pass` into `pass`.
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
`b2` gross 400 000, other debt 0. `creditLimit` is null for every debt unless stated. Options:
`pastMonths` 3, savings percent "10", income year of the synthetic tax data. Change A = add-loan `loan-new` serial, 600 000, rate "0", 300 months, fee 0,
property value 750 000, other secured debt 0. Change O = set-borrower `b2` gross 400 000, other debt
100 000.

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
| E27 | E11 with percent card "100" | withholding 50 000, net 0; available −13 000; savings 0; all categories 0; shortfall 13 000. With "0": withholding 0, net 50 000 |
| E28 | E11 with percent card "100.01" | `parseScenario`: one issue at `changes[1].card.percent`. `applyChanges`: `invalid-plan`, path `incomes[0].amount.card.percent`, rule `card-percent-range` |
| E29 | `suggestBudget`: net −25 000, no costs, savings percent "10", categories as B | available −25 000; savings 0; all categories 0; shortfall 25 000 |
| E31 | the scenario document example with `name` 50 × 😀 | parses, `name` unchanged. With 50 × 😀 plus `x`: one issue, at `name` |
| E32 | baseline B with 50 × 😀 as the label of `debt-001` | valid, same numbers as E1. With 50 × 😀 plus `x`: `invalid-plan`, path `debts[0].label`, rule `label` |
| E33 | baseline B without categories, change A | unallocated 23 000 in the baseline and 21 000 in the scenario; difference: available −2 000, unallocated −2 000, savings 0, shortfall 0 |
| E34 | E6 | difference: available −32 000, unallocated 0, shortfall +5 000 |

Lending and deduction, with synthetic facts (invented values, not the real rules): `rate_addition`
"2", `minimum_rate` "8", `max_factor` "4", `max_share` "80", text facts "synthetic", all label `V`;
synthetic tax year with ordinary rate "20". Interest figures in E14 and E18 use the loans convention
of annual rate ÷ 12 on the opening balance each month (decided in T012; the values involve no
rounding, so they hold for every interest rounding mode; loans criterion A14 checks them).

| # | Scenario | Expected |
|---|---|---|
| E14 | A | stressed rate 8 % for both debts; stressed cost debt-001 1 800, loan-new 6 000; surplus 40 000 − 12 000 − 7 800 − 10 000 = 10 200: pass, `limit` 0 |
| E15 | A + add-fixed-cost 20 000 | surplus −9 800: fail |
| E16 | A + O | debt to income: actual 820 000, limit 4 000 000: pass. With principal 3 780 000: actual 4 000 000: pass; 1 øre more: fail |
| E17 | A | loan to value: actual 600 000, limit 600 000: pass; principal 1 øre more: fail; property value null: `not-applicable` |
| E18 | set-rate `debt-001` "6" | debt-001 monthly interest 600, cost 1 600; first-year interest 6 870; deduction 6 870 × 20 % = 1 374 |
| E19 | set-rate `debt-001` "7" | stressed rate 9 % (7 + 2 is above 8) |
| E20 | baseline B, no borrowers | debt to income `not-applicable` |
| E21 | A with every lending fact `?` | stress test, debt to income and loan to value all `unknown`, reason `unknown-fact`, with null `limit` and `actual` |
| E22 | A + O | stress test `unknown`, reason `other-debt`, `limit` and `actual` null; stressed costs 1 800 and 6 000 still given (the surplus without the other debt would be 10 200) |
| E23 | A + O + add-fixed-cost 20 000 | stress test `fail`, `actual` −9 800, `reason` null |
| E24 | baseline B plus debt `debt-card` (serial, balance 0, rate "0", 100 months, fee 0, credit limit 30 000), no changes | `debt-card` monthly cost 0, stressed cost 500 (300 + 200); surplus 40 000 − 12 000 − 2 300 − 10 000 = 15 700: pass; debt to income `actual` 150 000; budget as E1 |
| E25 | A with other secured debt 100 000 | loan to value: actual 700 000, limit 600 000: fail. With property value 875 000: limit 700 000: pass; other secured debt 1 øre more: fail. Debt costs, stress test and debt to income as for A |
| E26 | remove-debt `debt-001`, then add-loan `debt-001` with A's terms | `debt-001` has origin `scenario` and one loan-to-value check (actual 600 000, limit 600 000: pass) |
| E30 | E18 with `tax.interest_deduction.scope` `?` | deduction `unknown`; sources: the ordinary rate with label `V`, then the scope fact with label `?`. With no data for the income year and the scope fact `V`: `unknown`, labels `?` and `V` |

## Config options

Planner options reach `evaluateScenario` as `PlannerOptions`. The instance-config schema has the
`planner` section (T014); the caller maps it. T026, T027 and T029 add no option: credit limits, other
debt, other secured debt and tax cards are part of the plan. Owner values live in the private instance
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
  Actual Budget): `src/planner-baseline/SPEC.md` (T130), from the store only.
- The page, HTTP routes and saving scenarios to the store (T007, `src/store`).
- Month-by-month projections, holiday pay, the half-tax month and changes that start at a date.
- How a paid-off debt is paid, and transfers between savings and debt.
- Lending rules beyond the three checks: the banks' discretionary exception quota, residual-income
  standard budgets, and lender-specific policies.
- Adding a credit line in a scenario, changing a credit limit, and the separate loan-to-value limit
  for credit lines without instalments. `add-loan` is always an instalment loan.
- Fixed-rate periods, and expected income and expenses at their end.
- Deriving `grossYearlyIncome` from the planned incomes; linking several loans to one home.
- Withholding beyond a one-month period lookup; tax-card changes and the full yearly tax projection.
- An upper bound for `tax.withholding_percent` in the instance config, or a range check in `src/tax`:
  the planner checks its own plan and scenario documents only.
- Counting what a reader sees as one character, Unicode normalisation, and rejecting invalid Unicode in
  labels and names. Ids are ASCII only, so the unit does not matter for them.
- Rounding suggestions to whole krone or larger steps.
- The optimiser (a separate app, ADR 0007).
- Any AI (ADR 0005). Any write to Actual Budget or real transactions.

## Open questions

- Lending-rule values and scope: resolved, the seven `lending.*` facts in the table above are verified
  [V: `data/facts.json`, checked 2026-12-12].
- Do student loans count as total debt, and how is joint debt split between co-borrowers [?]: the
  regulation does not say; placeholder fact `lending.total_debt.student_loans_and_joint_debt`. This
  SPEC counts everything in full for the household [U]. No check needs the fact, so it does not make
  any check `unknown`; a verified answer that contradicts this rule means amending the SPEC. Looked up
  on 2026-12-15: still unknown, because the supervisor's current guidance could not be read
  (`docs/facts-log.md`).
- Does debt to income count a credit line at its limit or its balance [?]: the regulation states the
  limit only for the stress test. This SPEC uses the limit, the stricter reading [U]. The same fact
  covers this question.
- What counts as normal living costs in the stress test: the regulation names them without an amount
  [V: `lending.stress_test.scope`]. Using past spending is the owner's choice [U]; a lender may use a
  standard budget [L].
- Does the loan-to-value limit count other debt secured on the same home: resolved, yes [V: notes of
  `lending.loan_to_value.max_share`]; `otherSecuredDebt` holds it.
- After a rate change, does a fixed-payment debt keep its payment (this SPEC) or its end date [U]?
  Lenders differ; it may become an option.
- Monthly-rate convention and rounding of the loans schedule: decided in T012 (annual ÷ 12 on the
  opening balance, rounded once; see `src/loans/SPEC.md` § Amortisation). Resolved.
- Core `Rate` addition, maximum and canonical percent string: added by T013 [V:
  `src/core/index.ts`]. Resolved.
