// Public API of the tables command (SPEC.md § Public API).
import type { TablesCommandIo } from "./types.js";

export type { TablesCommandIo } from "./types.js";

/** Makes sure that the tables of `tax.income_year` are in `store.tables_dir`; resolves with the exit code. Never rejects. */
export const runTablesCommand: (io: TablesCommandIo) => Promise<0 | 1 | 2> = () => {
  throw new Error("not implemented");
};
