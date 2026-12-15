// Public API of src/planner (SPEC.md § Public API › Scenarios, T026).
// Only re-exports: the implementation lives in the internal files of this module.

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

export { suggestBudget } from "./budget.js";
export { applyChanges } from "./changes.js";
export { parseScenario, serialiseScenario } from "./document.js";
export { evaluateScenario } from "./evaluate.js";
