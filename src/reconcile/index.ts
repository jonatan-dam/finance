// Public API of src/reconcile (SPEC.md § Public API › Balance check, T089; › Transfer matching, T092; › Balance in
// Actual, T113).
import type { AccountConfig, InstanceConfig } from "../config/index.js";
import type { ImportRepository } from "../store/index.js";
import type {
  ActualCheckError,
  ActualComparison,
  ActualComparisonInput,
  ActualUnknown,
  PushedAccount,
  StoredBalancesResult,
} from "./types.js";

export type {
  AccountBalanceCheck,
  ActualCheckError,
  ActualComparison,
  ActualComparisonInput,
  ActualUnknown,
  BalanceCheckInput,
  BalanceCheckRules,
  BalanceComparison,
  BalanceGap,
  BalanceUnknown,
  BookedAmount,
  PushedAccount,
  SavedBalance,
  StoredBalances,
  StoredBalancesResult,
  TransferCheck,
  TransferMatches,
  TransferPair,
  TransferRecord,
} from "./types.js";

export { checkBalances } from "./check.js";
export { compareBalances } from "./compare.js";
export { matchTransfers } from "./match.js";
export { balanceCheckRules } from "./rules.js";
export { findTransfers } from "./transfers.js";

/* eslint-disable @typescript-eslint/no-unused-vars -- stubs of T113, until the functions are built */

/** Compares Actual's cleared balance of one account with the newest usable balance of the bank. Pure. `RangeError` as in "Wrong input". */
export function compareWithActual(input: ActualComparisonInput): ActualComparison | ActualUnknown {
  throw new Error("not implemented");
}

/** Reads the balances and the imported day of one account. Called before its records are read. Only reads. Never rejects. */
export function readStoredBalances(
  imports: ImportRepository,
  account: AccountConfig,
  config: InstanceConfig,
): Promise<StoredBalancesResult> {
  throw new Error("not implemented");
}

/** The result for one account that was pushed. Pure; never throws. */
export function checkActualBalance(
  stored: StoredBalancesResult,
  pushed: PushedAccount,
): ActualComparison | ActualUnknown | ActualCheckError {
  throw new Error("not implemented");
}
