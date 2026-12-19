// Public API of src/actual-sync (SPEC.md § Public API › Push and › Connection, T047 to T050).
// Only re-exports: the implementation lives in the internal files of this module.

import type {
  ActualClient,
  PushLogEntry,
  PushRun,
  PushRunAccount,
  PushRunOptions,
} from "./types.js";

export type {
  ActualAccount,
  ActualBalance,
  ActualClient,
  ActualClientErrorKind,
  ActualEntry,
  ClientResult,
  EntryCreate,
  EntryDelete,
  EntryUpdate,
  KeptEntry,
  PushAccountConfig,
  PushAccountIssue,
  PushAccountOutcome,
  PushCounts,
  PushError,
  PushLogEntry,
  PushPlan,
  PushRecord,
  PushResult,
  PushRun,
  PushRunAccount,
  PushRunOptions,
  PushStep,
  PushTarget,
} from "./types.js";

export { resolvePushTargets } from "./accounts.js";
export { actualBalance } from "./balance.js";
export { planPush } from "./plan.js";

// Interface stub (T050, tests phase): the implementation replaces it with a re-export.
/* eslint-disable @typescript-eslint/no-unused-vars -- the stub has no body that uses them */
/** Pushes or previews the given accounts, one at a time. Rejects only with RangeError, for a wrong argument. */
export function runPush(
  client: ActualClient,
  accounts: readonly PushRunAccount[],
  options: PushRunOptions,
  log?: (entry: PushLogEntry) => void,
): Promise<PushRun> {
  throw new Error("not implemented");
}
/* eslint-enable @typescript-eslint/no-unused-vars */
