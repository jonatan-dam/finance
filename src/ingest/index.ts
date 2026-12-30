// Public API of src/ingest (SPEC.md § Public API › Dedup, T004, T019 and T024 amendments; § Schedule, the
// parts of T067, T068, T069, T088 and T105; § SB1 route, T184).
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { AccountLink, Sb1ParseRules, Sb1Reader } from "../adapters/sb1/index.js";
import type { BankProfile, IngestConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import type { BankRoute, Sb1RouteAccess, Sb1RouteAccessError, Sb1RouteError } from "./types.js";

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
  Sb1RouteAccess,
  Sb1RouteAccessError,
  Sb1RouteError,
  ScheduleRules,
  SkipReason,
  StoredImportProgress,
  TransactionSnapshot,
  WindowRules,
} from "./types.js";

export { applyPlan } from "./apply.js";
export { storedImportProgress } from "./import-progress.js";
export { runImport } from "./import-run.js";
export { storedImportedTo } from "./imported-day.js";
export { planImport } from "./plan.js";
export { createEnableBankingRoute } from "./route.js";
export { ingestRules } from "./rules.js";
export { decideFetch, fetchWindow } from "./schedule.js";
export { storedRecords } from "./stored-records.js";

/** The route of one bank on the SB1 route, for one run. `RangeError` for wiring errors. Sends nothing itself. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub, not implemented yet
export function createSb1Route(input: {
  readonly reader: Pick<Sb1Reader, "fetchAccount">;
  /** Gets a new access token for the consent with this id. Every call can cost a refresh. */
  readonly access: (consentId: string) => Promise<MoneyResult<Sb1RouteAccess, Sb1RouteAccessError>>;
  readonly now: () => Date;
  /** The id of the consent that the links belong to, the same as in `ImportBank.consent`; null without a consent. */
  readonly consentId: string | null;
  /** The effective profile, from the adapter's `checkBank`. */
  readonly profile: BankProfile;
  readonly ingest: IngestConfig;
  readonly links: readonly AccountLink[];
  readonly parseRules: Sb1ParseRules;
  /** Config `ingest.fetch.overlap_days`, the same as in `ImportRunInput.window`. */
  readonly overlapDays: number;
}): MoneyResult<BankRoute, Sb1RouteError> {
  throw new Error("not implemented");
}
