// Public API of src/store (SPEC.md). Withholding tables (T009); Scenarios (T015); Access link file (T032);
// Pushed lists (T061); Import data (T065); Consents (T071); Sent alerts (T109); Backup (T115).
import type { MoneyResult } from "../core/index.js";
import type { StoreBackup, StoreBackupError, StoreBackupOptions } from "./types.js";

export { withholdingTablesPath } from "./args.js";
export { fetchWithholdingTables } from "./fetch.js";
export { loadWithholdingTables } from "./load.js";
export type {
  AccessLinkFile,
  AccessLinkFileError,
  BaselineReadError,
  BaselineSource,
  BaselineSourceOptions,
  ConsentRecord,
  ConsentRepository,
  FetchLike,
  FetchTablesOptions,
  ImportAccountState,
  ImportChanges,
  ImportDocument,
  ImportRepository,
  OpenStoreOptions,
  PinnedTablesSource,
  PushedListRepository,
  RepositoryError,
  ScenarioRecord,
  ScenarioRepository,
  SentAlertRepository,
  SentAlerts,
  Store,
  StoreBackup,
  StoreBackupError,
  StoreBackupOptions,
  StoreOpenError,
  TablesError,
  TablesPart,
  TablesResult,
} from "./types.js";
export { verifyWithholdingZip } from "./verify.js";
export { createBaselineSource } from "./baseline.js";
export { openStore } from "./open.js";
export { createAccessLinkFile } from "./access-link-file.js";

/* eslint-disable @typescript-eslint/no-unused-vars -- stub of T115, until the function is built */

/** Writes one encrypted copy of the store file to `backupDir`. Never changes the store or an existing backup. */
export function writeStoreBackup(
  options: StoreBackupOptions,
): Promise<MoneyResult<StoreBackup, StoreBackupError>> {
  throw new Error("not implemented");
}
