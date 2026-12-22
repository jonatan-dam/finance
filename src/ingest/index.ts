// Public API of src/ingest (SPEC.md § Public API › Dedup, T004, T019 and T024 amendments; § Schedule, the
// part of T067).
import type { MoneyResult } from "../core/index.js";
import type { ImportRepository, RepositoryError } from "../store/index.js";
import type { IngestRecord } from "./types.js";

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

// ---- Interface stubs (T067): the implementation replaces them with re-exports of internal files ----
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs */

/** The stored records of one account, checked; for the modules that read them (SPEC § Stored records). */
export function storedRecords(
  imports: ImportRepository,
  accountId: string,
): Promise<
  MoneyResult<readonly IngestRecord[], RepositoryError | { readonly kind: "stored-invalid" }>
> {
  throw new Error("not implemented");
}
