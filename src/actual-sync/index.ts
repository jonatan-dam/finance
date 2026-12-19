// Public API of src/actual-sync (SPEC.md § Public API › Push and › Connection, T047 to T050).
// Only re-exports: the implementation lives in the internal files of this module.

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
export { runPush } from "./run.js";
