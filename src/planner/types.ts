// Types of the planner Scenarios API (SPEC.md § Public API › Scenarios, T006, amended in T026).
import type { Money, Rate } from "../core/index.js";
import type { FactsData, Label } from "../facts/index.js";
import type { Amortisation, LoanTermsError } from "../loans/index.js";
import type { WithholdingError, WithholdingRules } from "../tax/index.js";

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
export type Category = {
  readonly id: string;
  readonly label: string;
  readonly pastMonthly: readonly Money[];
};

/**
 * One borrower in the household, for the lending checks. `grossYearlyIncome` is the yearly income that
 * counts under fact `lending.debt_to_income.debt_scope`. `otherDebt` is debt not listed in `debts`
 * (credit lines at their full limit); the stress test cannot pass while any is above 0.
 */
export type Borrower = {
  readonly id: string;
  readonly grossYearlyIncome: Money;
  readonly otherDebt: Money;
};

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
  | {
      readonly kind: "add-loan";
      readonly id: string;
      readonly label: string;
      readonly principal: Money;
      readonly annualRate: Rate;
      readonly amortisation: Amortisation;
      readonly termMonths: number;
      readonly feePerPayment: Money;
      readonly propertyValue: Money | null;
      readonly otherSecuredDebt: Money;
    }
  | { readonly kind: "set-rate"; readonly debtId: string; readonly annualRate: Rate }
  | { readonly kind: "remove-debt"; readonly debtId: string }
  | {
      readonly kind: "add-income";
      readonly id: string;
      readonly label: string;
      readonly grossMonthly: Money;
      readonly card: IncomeCard;
    }
  | { readonly kind: "remove-income"; readonly incomeId: string }
  | {
      readonly kind: "add-fixed-cost";
      readonly id: string;
      readonly label: string;
      readonly monthly: Money;
    }
  | { readonly kind: "set-fixed-cost"; readonly fixedCostId: string; readonly monthly: Money }
  | { readonly kind: "remove-fixed-cost"; readonly fixedCostId: string }
  | {
      readonly kind: "set-borrower";
      readonly id: string;
      readonly grossYearlyIncome: Money;
      readonly otherDebt: Money;
    }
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
  readonly savings:
    | { readonly kind: "amount"; readonly monthly: Money }
    | { readonly kind: "percent"; readonly percent: Rate };
  /** How many of the most recent months of past spending count; integer ≥ 1. */
  readonly pastMonths: number;
};

/** Read-only data the planner needs; `withholdingRules` may be null when no gross income is planned. */
export type PlannerContext = {
  readonly data: FactsData;
  readonly withholdingRules: WithholdingRules | null;
};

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
  /** Scenario minus baseline `budget.available` (T043). Optional in the stub only; the SPEC requires it. */
  readonly available?: Money;
  readonly savings: Money;
  readonly categories: readonly { readonly id: string; readonly amount: Money }[];
  /** Scenario minus baseline `budget.unallocated` (T043). Optional in the stub only; the SPEC requires it. */
  readonly unallocated?: Money;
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
  | {
      readonly kind: "duplicate-id";
      readonly collection: "incomes" | "debts" | "fixedCosts" | "categories" | "borrowers";
      readonly id: string;
    }
  | { readonly kind: "unknown-reference"; readonly change: number; readonly id: string }
  | { readonly kind: "invalid-edit"; readonly id: string }
  | { readonly kind: "no-withholding-rules"; readonly incomeId: string }
  | { readonly kind: "withholding"; readonly incomeId: string; readonly error: WithholdingError }
  | { readonly kind: "loan"; readonly debtId: string; readonly error: LoanTermsError };
