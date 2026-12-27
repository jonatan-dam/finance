// Public API of src/ingest (SPEC.md § Public API › Dedup, T004, T019 and T024 amendments; § Schedule, the
// parts of T067, T068, T069 and T088).
import type { IsoDate, MoneyResult } from "../core/index.js";
import type { ImportRepository, RepositoryError } from "../store/index.js";

export type { FetchBatch, FetchedTransaction } from "../core/index.js";
export type {
  AccountOutcome,
  BankRoute,
  Consent,
  FetchDecision,
  FetchOutcome,
  FetchState,
  ImportBank,
  ImportDeps,
  ImportOutcome,
  ImportPlan,
  ImportRunError,
  ImportRunInput,
  IngestError,
  IngestEvent,
  IngestRecord,
  IngestResult,
  IngestRules,
  IngestStatus,
  LocalMinute,
  RawTransactionPages,
  RouteError,
  ScheduleRules,
  SkipReason,
  TransactionSnapshot,
  WindowRules,
} from "./types.js";

export { applyPlan } from "./apply.js";
export { runImport } from "./import-run.js";
export { planImport } from "./plan.js";
export { createEnableBankingRoute } from "./route.js";
export { ingestRules } from "./rules.js";
export { decideFetch, fetchWindow } from "./schedule.js";
export { storedRecords } from "./stored-records.js";

/** The day up to which the transactions of one account are imported, from its checked state; null when there is none. */
export const storedImportedTo: (
  imports: ImportRepository,
  accountId: string,
) => Promise<MoneyResult<IsoDate | null, RepositoryError | { readonly kind: "stored-invalid" }>> =
  () => {
    throw new Error("not implemented");
  };
