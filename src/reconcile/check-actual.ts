// Reading the stored balances of one account, and checking what Actual held after a push (T113). The rules are in
// src/push-command/SPEC.md § Balance in Actual, "Reading and checking". Never passes on an error, a message or a cause:
// a failure is one of three fixed codes.
import type { AccountConfig, InstanceConfig } from "../config/index.js";
import type { ImportRepository } from "../store/index.js";
import { compareWithActual } from "./compare-actual.js";
import { readBalances } from "./read.js";
import { balanceCheckRules } from "./rules.js";
import { bookedAmounts } from "./stored.js";
import type {
  ActualCheckError,
  ActualComparison,
  ActualUnknown,
  PushedAccount,
  StoredBalancesResult,
} from "./types.js";

const failure = (code: ActualCheckError["code"]): ActualCheckError => ({ kind: "error", code });

/** Reads the balances and the imported day of one account. Called before its records are read when the two are compared. Only reads. Never rejects. */
export async function readStoredBalances(
  imports: ImportRepository,
  account: AccountConfig,
  config: InstanceConfig,
): Promise<StoredBalancesResult> {
  const rules = balanceCheckRules(account, config);
  if (!rules.ok) return { kind: "unknown", reason: rules.error };
  const stored = await readBalances(imports, account.id);
  if (!stored.ok) return failure(stored.error);
  return { kind: "read", value: { ...stored.value, rules: rules.value } };
}

/** The result for one account that was pushed. Pure; never throws. */
export function checkActualBalance(
  stored: StoredBalancesResult,
  { accountId, startDate, records, cleared }: PushedAccount,
): ActualComparison | ActualUnknown | ActualCheckError {
  if (stored.kind !== "read") return stored;
  const booked = bookedAmounts(records, accountId);
  if (booked === null) return failure("stored-invalid");
  try {
    return compareWithActual({ ...stored.value, records: booked, startDate, cleared });
  } catch {
    // The data is checked, so this can only be a `RangeError`. Its message is dropped.
    return failure("amount-out-of-range");
  }
}
