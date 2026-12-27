// Public API of src/reconcile (SPEC.md § Public API › Balance check, T089; › Transfer matching, T092).
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs until the implement phase */
import type { InstanceConfig } from "../config/index.js";
import type { ImportRepository } from "../store/index.js";
import type { TransferCheck, TransferMatches, TransferRecord } from "./types.js";

export type {
  AccountBalanceCheck,
  BalanceCheckInput,
  BalanceCheckRules,
  BalanceComparison,
  BalanceGap,
  BalanceUnknown,
  BookedAmount,
  SavedBalance,
  TransferCheck,
  TransferMatches,
  TransferPair,
  TransferRecord,
} from "./types.js";

export { checkBalances } from "./check.js";
export { compareBalances } from "./compare.js";
export { balanceCheckRules } from "./rules.js";

/** Finds the transfers among the records of all accounts. Pure. `RangeError` as in §Wrong input to matching. */
export function matchTransfers(
  records: readonly TransferRecord[],
  maxDays: number,
): TransferMatches {
  throw new Error("not implemented");
}

/** Matches the stored booked records of all configured accounts. Only reads the store. Never rejects. */
export function findTransfers(
  imports: ImportRepository,
  config: InstanceConfig,
): Promise<TransferCheck> {
  throw new Error("not implemented");
}
