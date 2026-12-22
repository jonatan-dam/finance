// Public API of src/ingest (SPEC.md § Public API › Dedup, T004, T019 and T024 amendments; § Schedule, the
// parts of T067 and T068).
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { AccountLink, EnableBankingAdapter } from "../adapters/enable-banking/index.js";
import type { BankProfile, IngestConfig } from "../config/index.js";
import type { BankRoute } from "./types.js";

export type { FetchBatch, FetchedTransaction } from "../core/index.js";
export type {
  BankRoute,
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
  RawTransactionPages,
  RouteError,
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

/** The route of one bank on the aggregator (SPEC § Aggregator route, T068). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub
export function createEnableBankingRoute(input: {
  readonly adapter: Pick<EnableBankingAdapter, "fetchAccounts">;
  /** The effective profile, from the adapter's `checkBank`. */
  readonly profile: BankProfile;
  readonly ingest: IngestConfig;
  readonly links: readonly AccountLink[];
}): BankRoute {
  throw new Error("not implemented");
}
