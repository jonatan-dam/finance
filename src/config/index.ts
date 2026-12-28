// Public API of src/config (SPEC.md § Instance config, T002).
// Only re-exports: the implementation lives in the internal files of this module.

export type { IsoDate } from "../core/index.js";
export type {
  AccountActualConfig,
  AccountConfig,
  ActualConfig,
  AdaptersConfig,
  AlertsConfig,
  AspspConfig,
  BackupConfig,
  BalanceCheckConfig,
  BankConfig,
  BankProfile,
  ConfigIssue,
  ConfigLoadError,
  ConfigResult,
  EnableBankingConfig,
  ExtraPaymentConfig,
  HostingConfig,
  IngestConfig,
  IngestFetchConfig,
  InstanceConfig,
  LoanConfig,
  LoanDetection,
  LoanRate,
  PaymentHolidayConfig,
  PendingMatchOverride,
  PlannerConfig,
  PlannerWebConfig,
  ReconcileConfig,
  SavingsTargetConfig,
  SecretRef,
  StoreConfig,
  SyncConfig,
  TaxConfig,
} from "./types.js";

export {
  CONFIG_PATH_ENV,
  configPathFromEnv,
  formatConfigIssues,
  loadConfig,
  parseConfig,
} from "./load.js";
