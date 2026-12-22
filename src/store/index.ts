// Public API of src/store (SPEC.md). Withholding tables (T009); Scenarios (T015); Access link file (T032);
// Pushed lists (T061); Import data (T065).
import type { MoneyResult } from "../core/index.js";
import { openStore as openStoreWithoutImports } from "./open.js";
import type {
  ImportRepository,
  OpenStoreOptions,
  StoreOpenError,
  Store as StoreWithoutImports,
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
  StoreOpenError,
  TablesError,
  TablesPart,
  TablesResult,
} from "./types.js";
export { verifyWithholdingZip } from "./verify.js";
export { createBaselineSource } from "./baseline.js";
export { createAccessLinkFile } from "./access-link-file.js";

// Interface stub (T065, tests phase). The implement phase moves `imports` into `Store` (types.ts) and
// into `openStore` (open.ts), and exports both from there again, as before.

/** An open store. */
export type Store = StoreWithoutImports & { readonly imports: ImportRepository };

function notImplemented(): never {
  throw new Error("not implemented");
}

/** Opens (and if needed creates and migrates) the store database, checks the key and returns its repositories. */
export async function openStore(
  options: OpenStoreOptions,
): Promise<MoneyResult<Store, StoreOpenError>> {
  const opened = await openStoreWithoutImports(options);
  if (!opened.ok) return opened;
  const imports: ImportRepository = {
    state: notImplemented,
    records: notImplemented,
    raw: notImplemented,
    events: notImplemented,
    balances: notImplemented,
    commit: notImplemented,
  };
  return { ok: true, value: { ...opened.value, imports } };
}
