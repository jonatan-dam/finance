// Public API of src/store (SPEC.md). Withholding tables (T009); Scenarios (T015); Access link file (T032);
// Pushed lists (T061); Import data (T065); Consents (T071); Sent alerts (T109); Backup (T115); Restore (T116);
// Loan balances (T128).

import type { MoneyResult } from "../core/index.js";
import { openStore as openStoreWithoutLoanBalances } from "./open.js";
import type {
  LoanBalanceRepository,
  OpenStoreOptions,
  StoreOpenError,
  Store as StoreWithoutLoanBalances,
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

// Interface stub of T128: `loanBalances` belongs in `Store` of types.ts and in `openStore` of open.ts, which the
// tests phase may not change. The implementation moves both there and exports them as before.

/** An open store. */
export type Store = StoreWithoutLoanBalances & {
  /** The entered balances of each loan (T128, SPEC § Loan balances). */
  readonly loanBalances: LoanBalanceRepository;
};

/** Opens (and if needed creates and migrates) the store database, checks the key and returns its repositories. */
export async function openStore(
  options: OpenStoreOptions,
): Promise<MoneyResult<Store, StoreOpenError>> {
  const opened = await openStoreWithoutLoanBalances(options);
  if (!opened.ok) return opened;
  const loanBalances: LoanBalanceRepository = {
    list() {
      throw new Error("not implemented");
    },
    add() {
      throw new Error("not implemented");
    },
  };
  return { ok: true, value: { ...opened.value, loanBalances } };
}
