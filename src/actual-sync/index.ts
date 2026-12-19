// Public API of src/actual-sync (SPEC.md § Public API › Push, › Connection and › The client, T047 to T052).
// Only re-exports: the implementation lives in the internal files of this module.
import type { WorkFolder, WorkFolderOptions, WorkFolderResult } from "./types.js";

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
  WorkFolder,
  WorkFolderError,
  WorkFolderOptions,
  WorkFolderResult,
} from "./types.js";

export { resolvePushTargets } from "./accounts.js";
export { actualBalance } from "./balance.js";
export { planPush } from "./plan.js";
export { runPush } from "./run.js";

// Interface stub (T052 tests phase); the implementation moves it to work-folder.ts and re-exports it here.
/** Locks the work directory, deletes what crashed runs left, and creates an empty private folder. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub
export function openWorkFolder(options: WorkFolderOptions): WorkFolderResult<WorkFolder> {
  throw new Error("not implemented");
}
