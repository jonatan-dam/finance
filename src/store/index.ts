// Public API of src/store (SPEC.md). Withholding tables (T009); Scenarios (T015).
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
export { openStore } from "./open.js";
export { createBaselineSource } from "./baseline.js";
