// Public API of src/reconcile (SPEC.md § Public API › Balance check, T089).
export type {
  AccountBalanceCheck,
  BalanceCheckInput,
  BalanceCheckRules,
  BalanceComparison,
  BalanceGap,
  BalanceUnknown,
  BookedAmount,
  SavedBalance,
} from "./types.js";

export { checkBalances } from "./check.js";
export { compareBalances } from "./compare.js";
export { balanceCheckRules } from "./rules.js";
