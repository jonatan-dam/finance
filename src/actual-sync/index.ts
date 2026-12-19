// Public API of src/actual-sync (SPEC.md § Public API › Push, T047 and T048).
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs, replaced by the implementation */
import type {
  ActualAccount,
  ActualBalance,
  ActualEntry,
  PushAccountConfig,
  PushAccountIssue,
  PushPlan,
  PushRecord,
  PushResult,
  PushTarget,
} from "./types.js";

export type {
  ActualAccount,
  ActualBalance,
  ActualEntry,
  EntryCreate,
  EntryDelete,
  EntryUpdate,
  KeptEntry,
  PushAccountConfig,
  PushAccountIssue,
  PushError,
  PushPlan,
  PushRecord,
  PushResult,
  PushTarget,
} from "./types.js";

/** Splits the configured accounts into those to push and those left out, in input order. Pure. */
export function resolvePushTargets(
  accounts: readonly PushAccountConfig[],
  actualAccounts: readonly ActualAccount[],
): { readonly targets: readonly PushTarget[]; readonly issues: readonly PushAccountIssue[] } {
  throw new Error("not implemented");
}

/** Plans one account. `entries` is every entry in the Actual account; `pushed` is the last list saved for this target. Pure. */
export function planPush(
  target: PushTarget,
  records: readonly PushRecord[],
  entries: readonly ActualEntry[],
  pushed: readonly string[],
): PushResult<PushPlan> {
  throw new Error("not implemented");
}

/** Adds up all entries of one Actual account; a reconciled entry counts as cleared. Throws RangeError like core `sum`. Pure. */
export function actualBalance(entries: readonly ActualEntry[]): ActualBalance {
  throw new Error("not implemented");
}
