// Public API of src/actual-sync (SPEC.md § Public API › Push, › Connection and › The client, T047 to T052).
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
  WorkFolder,
  WorkFolderError,
  WorkFolderOptions,
  WorkFolderResult,
} from "./types.js";

import type { ActualClientOptions } from "./library-client.js";
import type { ActualClient } from "./types.js";

export type { ActualClientOptions } from "./library-client.js";

/** The client for one run, with the real library (SPEC § Library calls, "The client"; T058). Stub. */
export function createActualClient(options: ActualClientOptions): ActualClient {
  throw new Error("not implemented", { cause: options.stepTimeoutMs });
}

export { resolvePushTargets } from "./accounts.js";
export { actualBalance } from "./balance.js";
export { planPush } from "./plan.js";
export { runPush } from "./run.js";
export { openWorkFolder } from "./work-folder.js";
