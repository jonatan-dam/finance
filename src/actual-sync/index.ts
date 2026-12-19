// Public API of src/actual-sync (SPEC.md § Public API › Push, T047 and T048).
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stub, replaced by the implementation */
import type { ActualEntry, PushPlan, PushRecord, PushResult, PushTarget } from "./types.js";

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

export { resolvePushTargets } from "./accounts.js";
export { actualBalance } from "./balance.js";

/** Plans one account. `entries` is every entry in the Actual account; `pushed` is the last list saved for this target. Pure. */
export function planPush(
  target: PushTarget,
  records: readonly PushRecord[],
  entries: readonly ActualEntry[],
  pushed: readonly string[],
): PushResult<PushPlan> {
  throw new Error("not implemented");
}
