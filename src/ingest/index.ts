// Public API of src/ingest (SPEC.md § Public API › Dedup, T004 and T019 amendment).
// Interface stubs from the tests phase (T019): every function throws until the implement phase.
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs; parameters are used once implemented */
import type { BankProfile, IngestConfig, IsoDate } from "../config/index.js";
import type { FetchBatch, ImportPlan, IngestRecord, IngestResult, IngestRules } from "./types.js";

export type {
  FetchBatch,
  FetchedTransaction,
  ImportPlan,
  IngestError,
  IngestEvent,
  IngestRecord,
  IngestResult,
  IngestRules,
  IngestStatus,
  TransactionSnapshot,
} from "./types.js";

/** Merges a bank profile (or the adapter's default profile) with the `ingest` config section. */
export function ingestRules(_profile: BankProfile, _ingest: IngestConfig): IngestRules {
  throw new Error("not implemented");
}

/** Plans one batch against the stored records of the same account; `asOf` is today's date. Pure. */
export function planImport(
  _stored: readonly IngestRecord[],
  _batch: FetchBatch,
  _rules: IngestRules,
  _asOf: IsoDate,
): IngestResult<ImportPlan> {
  throw new Error("not implemented");
}

/** Applies a plan to records: replaces updated ids, appends inserts; result sorted by id. Pure. */
export function applyPlan(
  _stored: readonly IngestRecord[],
  _plan: ImportPlan,
): IngestResult<IngestRecord[]> {
  throw new Error("not implemented");
}
