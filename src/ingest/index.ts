// Public API of src/ingest (SPEC.md § Public API › Dedup, T004, T019 and T024 amendments; § Schedule, the
// part of T067).

export type { FetchBatch, FetchedTransaction } from "../core/index.js";
export type {
  Consent,
  FetchDecision,
  FetchState,
  ImportPlan,
  IngestError,
  IngestEvent,
  IngestRecord,
  IngestResult,
  IngestRules,
  IngestStatus,
  LocalMinute,
  ScheduleRules,
  SkipReason,
  TransactionSnapshot,
  WindowRules,
} from "./types.js";

export { applyPlan } from "./apply.js";
export { planImport } from "./plan.js";
export { ingestRules } from "./rules.js";
export { decideFetch, fetchWindow } from "./schedule.js";
export { storedRecords } from "./stored-records.js";
