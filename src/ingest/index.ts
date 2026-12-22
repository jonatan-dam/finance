// Public API of src/ingest (SPEC.md § Public API › Dedup, T004, T019 and T024 amendments; § Schedule, the
// parts of T067, T068 and T069).
import type { MoneyResult } from "../core/index.js";
import type { AccountOutcome, ImportDeps, ImportRunError, ImportRunInput } from "./types.js";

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
export { planImport } from "./plan.js";
export { createEnableBankingRoute } from "./route.js";
export { ingestRules } from "./rules.js";
export { decideFetch, fetchWindow } from "./schedule.js";
export { storedRecords } from "./stored-records.js";

/** Runs one import over all banks and accounts, in the order given (SPEC § Order of a run). */
export const runImport: (
  deps: ImportDeps,
  input: ImportRunInput,
) => Promise<MoneyResult<readonly AccountOutcome[], ImportRunError>> = () => {
  throw new Error("not implemented");
};
