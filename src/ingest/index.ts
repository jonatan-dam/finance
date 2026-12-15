// Public API of src/ingest (SPEC.md § Public API › Dedup, T004, T019 and T024 amendments).
// Only re-exports: the implementation lives in the internal files of this module.

export type { FetchBatch, FetchedTransaction } from "../core/index.js";
export type {
  ImportPlan,
  IngestError,
  IngestEvent,
  IngestRecord,
  IngestResult,
  IngestRules,
  IngestStatus,
  TransactionSnapshot,
} from "./types.js";

export { applyPlan } from "./apply.js";
export { planImport } from "./plan.js";
export { ingestRules } from "./rules.js";
