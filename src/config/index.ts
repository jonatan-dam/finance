// Public API of src/config (SPEC.md § Instance config, T002).
// Only re-exports: the implementation lives in the internal files of this module.

export type {
  AccountConfig,
  ActualConfig,
  AlertsConfig,
  BankConfig,
  BankProfile,
  ConfigIssue,
  ConfigLoadError,
  ConfigResult,
  HostingConfig,
  IngestConfig,
  InstanceConfig,
  IsoDate,
  LoanConfig,
  LoanDetection,
  LoanRate,
  PendingMatchOverride,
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
