// Public API of the tables command (SPEC.md § Public API).
// Only re-exports: the implementation lives in the internal files of this module.
export type { TablesCommandIo } from "./types.js";
export { runTablesCommand } from "./command.js";
