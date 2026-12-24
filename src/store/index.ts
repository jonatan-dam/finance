// Public API of src/store (SPEC.md). Withholding tables (T009); Scenarios (T015); Access link file (T032);
// Pushed lists (T061); Import data (T065); Consents (T071).
import type { MoneyResult } from "../core/index.js";
import { openStore as openStoreWithoutConsents } from "./open.js";
import type {
  ConsentRepository,
  OpenStoreOptions,
  StoreOpenError,
  Store as StoreWithoutConsents,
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

// ---- Stub of the tests phase (T071) ----
// The implement phase moves `consents` into `Store` (types.ts) and `openStore` (open.ts), and makes this
// file plain exports again.

/** An open store. Later tasks add more repositories next to `scenarios`. */
export type Store = StoreWithoutConsents & {
  /** One sealed document per bank (T070, SPEC § Consents). */
  readonly consents: ConsentRepository;
};

const consents: ConsentRepository = {
  get() {
    throw new Error("not implemented");
  },
  save() {
    throw new Error("not implemented");
  },
  bankIds() {
    throw new Error("not implemented");
  },
};

/** Opens (and if needed creates and migrates) the store database, checks the key and returns its repositories. */
export async function openStore(
  options: OpenStoreOptions,
): Promise<MoneyResult<Store, StoreOpenError>> {
  const opened = await openStoreWithoutConsents(options);
  return opened.ok ? { ok: true, value: { ...opened.value, consents } } : opened;
}
