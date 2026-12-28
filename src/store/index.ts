// Public API of src/store (SPEC.md). Withholding tables (T009); Scenarios (T015); Access link file (T032);
// Pushed lists (T061); Import data (T065); Consents (T071); Sent alerts (T109); Backup (T115); Restore (T116).

import type { MoneyResult } from "../core/index.js";
import type { StoreRestore, StoreRestoreError, StoreRestoreOptions } from "./types.js";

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
  StoreRestore,
  StoreRestoreError,
  StoreRestoreOptions,
  TablesError,
  TablesPart,
  TablesResult,
} from "./types.js";
export { verifyWithholdingZip } from "./verify.js";
export { createBaselineSource } from "./baseline.js";
export { openStore } from "./open.js";
export { createAccessLinkFile } from "./access-link-file.js";
export { writeStoreBackup } from "./backup.js";

/** Makes the store file `storePath` from a backup. Never replaces a file and never changes the backup. */
export function restoreStoreBackup(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub (T116, tests phase)
  options: StoreRestoreOptions,
): Promise<MoneyResult<StoreRestore, StoreRestoreError>> {
  throw new Error("not implemented");
}
