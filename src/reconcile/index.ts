// Public API of src/reconcile (SPEC.md § Public API › Balance check, T089).
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs until the implement phase */
import type { AccountConfig, InstanceConfig } from "../config/index.js";
import type { ImportRepository } from "../store/index.js";
import type {
  AccountBalanceCheck,
  BalanceCheckInput,
  BalanceCheckRules,
  BalanceComparison,
  BalanceUnknown,
} from "./types.js";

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

/** Compares the saved balances of one account with its booked records. Pure. `RangeError` as in §Wrong input. */
export function compareBalances(input: BalanceCheckInput): BalanceComparison | BalanceUnknown {
  throw new Error("not implemented");
}

/** The rules for one account from the config, or the reason why it cannot be checked. Pure. */
export function balanceCheckRules(
  account: AccountConfig,
  config: InstanceConfig,
):
  | { readonly ok: true; readonly value: BalanceCheckRules }
  | { readonly ok: false; readonly error: "not-configured" | "balance-includes-pending" } {
  throw new Error("not implemented");
}

/** Checks every configured account, in config order. Only reads the store. Never rejects. */
export function checkBalances(
  imports: ImportRepository,
  config: InstanceConfig,
): Promise<readonly AccountBalanceCheck[]> {
  throw new Error("not implemented");
}
