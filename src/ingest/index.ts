// Public API of src/ingest (SPEC.md § Public API › Dedup, T004, T019 and T024 amendments; § Schedule, the
// parts of T067, T068, T069, T088 and T105).
import type { MoneyResult } from "../core/index.js";
import type { ImportRepository, RepositoryError } from "../store/index.js";
import type { StoredImportProgress } from "./types.js";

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
  StoredImportProgress,
  TransactionSnapshot,
  WindowRules,
} from "./types.js";

export { applyPlan } from "./apply.js";
export { runImport } from "./import-run.js";
export { storedImportedTo } from "./imported-day.js";
export { planImport } from "./plan.js";
export { createEnableBankingRoute } from "./route.js";
export { ingestRules } from "./rules.js";
export { decideFetch, fetchWindow } from "./schedule.js";
export { storedRecords } from "./stored-records.js";

/** How far the import of one account has come, from its checked state. */
export const storedImportProgress: (
  imports: ImportRepository,
  accountId: string,
) => Promise<
  MoneyResult<StoredImportProgress, RepositoryError | { readonly kind: "stored-invalid" }>
> = () => {
  throw new Error("not implemented");
};
