// Public API of src/store (SPEC.md). Withholding tables (T009); Scenarios (T015); Access link file (T032);
// Pushed lists (T061); Import data (T065); Consents (T071); Sent alerts (T109); Backup (T115); Restore (T116);
// Loan balances (T128); Investment entries (T137).

import type { MoneyResult } from "../core/index.js";
import { openStore as openWithoutEntries } from "./open.js";
import type {
  InvestmentEntryRepository,
  OpenStoreOptions,
  Store as StoreWithoutEntries,
  StoreOpenError,
} from "./types.js";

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
  InvestmentEntryRepository,
  LoanBalanceRepository,
  OpenStoreOptions,
  PinnedTablesSource,
  PushedListRepository,
  RepositoryError,
  ScenarioRecord,
  ScenarioRepository,
  SentAlertRepository,
  SentAlerts,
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
export { createAccessLinkFile } from "./access-link-file.js";
export { writeStoreBackup } from "./backup.js";
export { restoreStoreBackup } from "./restore.js";

// Stub of T137: `Store` gets the required field `investmentEntries` (SPEC.md § Investment entries). The
// implementation puts the field in types.ts and open.ts, and exports both plainly again.

/** An open store, with the entries about all funds (T137). */
export type Store = StoreWithoutEntries & {
  readonly investmentEntries: InvestmentEntryRepository;
};

/** Opens (and if needed creates and migrates) the store database, checks the key and returns its repositories. */
export async function openStore(
  options: OpenStoreOptions,
): Promise<MoneyResult<Store, StoreOpenError>> {
  const opened = await openWithoutEntries(options);
  if (!opened.ok) return opened;
  const investmentEntries: InvestmentEntryRepository = {
    list() {
      throw new Error("not implemented");
    },
    add() {
      throw new Error("not implemented");
    },
  };
  return { ok: true, value: { ...opened.value, investmentEntries } };
}
