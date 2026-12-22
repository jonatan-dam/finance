// Public API of src/ingest (SPEC.md § Public API › Dedup, T004, T019 and T024 amendments; § Schedule, the
// part of T067).
import type { IsoDate, MoneyResult } from "../core/index.js";
import type { ImportRepository, RepositoryError } from "../store/index.js";
import type {
  Consent,
  FetchDecision,
  FetchState,
  IngestRecord,
  ScheduleRules,
  WindowRules,
} from "./types.js";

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

// ---- Interface stubs (T067): the implementation replaces them with re-exports of internal files ----
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs */

/** Whether an account may be fetched now. Pure. `RangeError` for wiring errors (SPEC § When a fetch is due). */
export function decideFetch(
  state: FetchState | null,
  consent: Consent | null,
  rules: ScheduleRules,
  now: Date,
): FetchDecision {
  throw new Error("not implemented");
}

/** The days to ask for, both included. Pure. `RangeError` for arguments that are not valid (SPEC § Which dates). */
export function fetchWindow(
  importedTo: IsoDate | null,
  today: IsoDate,
  rules: WindowRules,
): { readonly from: IsoDate; readonly to: IsoDate } {
  throw new Error("not implemented");
}

/** The stored records of one account, checked; for the modules that read them (SPEC § Stored records). */
export function storedRecords(
  imports: ImportRepository,
  accountId: string,
): Promise<
  MoneyResult<readonly IngestRecord[], RepositoryError | { readonly kind: "stored-invalid" }>
> {
  throw new Error("not implemented");
}
