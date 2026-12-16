// Public API of src/store (SPEC.md). Withholding tables (T009); Scenarios (T015); Access link file (T032).
import type { AccessLinkFile } from "./types.js";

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
export { openStore } from "./open.js";
export { createBaselineSource } from "./baseline.js";

/** Returns the access-link file at `path` (absolute, no `..` segment); touches no disk until called. */
export function createAccessLinkFile(options: { readonly path: string }): AccessLinkFile {
  // eslint-disable-next-line @typescript-eslint/no-meaningless-void-operator -- interface stub
  void options;
  throw new Error("not implemented");
}
