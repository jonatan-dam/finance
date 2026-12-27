// Compares what Actual held after a push with the bank's stored balances (SPEC.md § Balance in Actual). No I/O: the
// stored balances were read before the run. The rules of the comparison are in src/reconcile.
import type { PushRun } from "../actual-sync/index.js";
import type { AccountConfig } from "../config/index.js";
import type { IngestRecord } from "../ingest/index.js";
import { checkActualBalance, type StoredBalancesResult } from "../reconcile/index.js";
import type { BalanceResult } from "./output.js";

/** What was read for one account before the run. */
export type ReadForBalance = {
  readonly stored: StoredBalancesResult;
  /** The records given to the run, as `storedRecords` gave them. */
  readonly records: readonly IngestRecord[];
};

export type ComparedBalance = { readonly accountId: string; readonly result: BalanceResult };

/** One result for each account with `actual`, in config order. Only a `done` account is compared. */
export function compareBalancesInActual(
  accounts: readonly AccountConfig[],
  run: PushRun,
  read: ReadonlyMap<string, ReadForBalance>,
): ComparedBalance[] {
  return accounts.flatMap(({ id: accountId, actual }): ComparedBalance[] => {
    if (actual === undefined) return [];
    const outcome = run.accounts.find((a) => a.accountId === accountId);
    const before = read.get(accountId);
    if (outcome?.status !== "done" || before === undefined)
      return [{ accountId, result: "not-pushed" }];
    const result = checkActualBalance(before.stored, {
      accountId,
      startDate: actual.start_date,
      records: before.records,
      cleared: outcome.balance.cleared,
    });
    return [{ accountId, result }];
  });
}

/** True for a balance that needs attention: it gives exit code 2. */
export const needsAttention = (result: BalanceResult): boolean =>
  result !== "not-pushed" && (result.kind === "mismatch" || result.kind === "error");
