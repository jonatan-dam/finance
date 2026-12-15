// Public API of src/planner (SPEC.md § Public API › Scenarios, T026).
// Interface stubs from the tests phase: the implement phase replaces the function bodies.
/* eslint-disable @typescript-eslint/no-unused-vars -- stub parameters, until implemented */
import type { Money, MoneyResult } from "../core/index.js";
import type {
  Budget,
  BudgetEdits,
  Category,
  Change,
  Plan,
  PlannerContext,
  PlannerError,
  PlannerOptions,
  Scenario,
  ScenarioEvaluation,
  ScenarioIssue,
} from "./types.js";

export type {
  Borrower,
  Budget,
  BudgetEdits,
  BudgetLine,
  Category,
  Change,
  CheckStatus,
  Debt,
  DebtCost,
  DebtTerm,
  DeductionEstimate,
  Difference,
  Evaluation,
  FixedCost,
  Income,
  IncomeCard,
  IncomeLine,
  LendingCheck,
  Plan,
  PlannerContext,
  PlannerError,
  PlannerOptions,
  Scenario,
  ScenarioEvaluation,
  ScenarioIssue,
  Source,
} from "./types.js";

/** Validates a version-1 scenario document (parsed JSON); every issue is reported, never just the first. */
export function parseScenario(input: unknown): MoneyResult<Scenario, readonly ScenarioIssue[]> {
  throw new Error("not implemented");
}

/** The version-1 JSON value of a scenario; `parseScenario(serialiseScenario(s))` gives `s` back. */
export function serialiseScenario(scenario: Scenario): unknown {
  throw new Error("not implemented");
}

/** Applies the changes in order to a validated plan; never mutates its input. */
export function applyChanges(
  plan: Plan,
  changes: readonly Change[],
): MoneyResult<Plan, PlannerError> {
  throw new Error("not implemented");
}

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
): MoneyResult<Budget, PlannerError> {
  throw new Error("not implemented");
}

/** Evaluates baseline and scenario (edits apply to the scenario only), their difference and the deduction estimate. */
export function evaluateScenario(
  context: PlannerContext,
  baseline: Plan,
  scenario: Scenario,
  options: PlannerOptions,
): MoneyResult<ScenarioEvaluation, PlannerError> {
  throw new Error("not implemented");
}
