// Public API of src/store (SPEC.md). Withholding tables (T009); Scenarios (T015).
import type { MoneyResult } from "../core/index.js";
import type {
  BaselineSource,
  BaselineSourceOptions,
  OpenStoreOptions,
  Store,
  StoreOpenError,
} from "./types.js";

export { withholdingTablesPath } from "./args.js";
export { fetchWithholdingTables } from "./fetch.js";
export { loadWithholdingTables } from "./load.js";
export type {
  BaselineReadError,
  BaselineSource,
  BaselineSourceOptions,
  FetchLike,
  FetchTablesOptions,
  OpenStoreOptions,
  PinnedTablesSource,
  RepositoryError,
  ScenarioRecord,
  ScenarioRepository,
  Store,
  StoreOpenError,
  TablesError,
  TablesPart,
  TablesResult,
} from "./types.js";
export { verifyWithholdingZip } from "./verify.js";

/** Opens (and if needed creates and migrates) the store database, checks the key and returns its repositories. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub (T015 tests phase)
export function openStore(options: OpenStoreOptions): Promise<MoneyResult<Store, StoreOpenError>> {
  throw new Error("not implemented");
}

/** Returns a read-only baseline source for a plain JSON file; touches no disk until called. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub (T015 tests phase)
export function createBaselineSource(options: BaselineSourceOptions): BaselineSource {
  throw new Error("not implemented");
}
