// Public API of src/store (SPEC.md). Withholding tables (T009); Scenarios (T015); Access link file (T032);
// Pushed lists (T061); Import data (T065); Consents (T071); Sent alerts (T109).
import type { MoneyResult } from "../core/index.js";
import { openStore as openStoreWithoutSentAlerts } from "./open.js";
import type {
  OpenStoreOptions,
  SentAlertRepository,
  StoreOpenError,
  Store as StoreWithoutSentAlerts,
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
  SentAlertRepository,
  SentAlerts,
  StoreOpenError,
  TablesError,
  TablesPart,
  TablesResult,
} from "./types.js";
export { verifyWithholdingZip } from "./verify.js";
export { createBaselineSource } from "./baseline.js";
export { createAccessLinkFile } from "./access-link-file.js";

// ---- Interface stub of T109 (SPEC § Sent alerts) ----
// `sentAlerts` belongs in `Store` (types.ts) and is set by `openStore` (open.ts). The implementer puts it there,
// exports both names as plainly as the others, and removes everything below this line.

/** An open store. */
export type Store = StoreWithoutSentAlerts & {
  /** The keys of the alerts that were sent (T109, SPEC § Sent alerts). */
  readonly sentAlerts: SentAlertRepository;
};

/** Opens (and if needed creates and migrates) the store database, checks the key and returns its repositories. */
export async function openStore(
  options: OpenStoreOptions,
): Promise<MoneyResult<Store, StoreOpenError>> {
  const opened = await openStoreWithoutSentAlerts(options);
  if (!opened.ok) return opened;
  const sentAlerts: SentAlertRepository = {
    get() {
      throw new Error("not implemented");
    },
    save() {
      throw new Error("not implemented");
    },
  };
  return { ok: true, value: { ...opened.value, sentAlerts } };
}
