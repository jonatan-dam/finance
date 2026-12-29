// Public types of src/tables-command (SPEC.md § Tables command, T159).
import type { FetchLike } from "../store/index.js";

/** Everything the tables command takes from the process; injected so tests need no real one. */
export type TablesCommandIo = {
  /** The command-line arguments after the program. The command takes none, so anything here is refused. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG is read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository, no `..` segment; a tables directory inside it is refused. */
  readonly repoDir: string;
  /** Absolute path of the facts file. Only read. */
  readonly factsPath: string;
  /** The network. Only passed on to `fetchWithholdingTables`; the command never calls it itself. */
  readonly fetch: FetchLike;
  /** Writes one line to stdout: the tables that are there. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals and errors. */
  readonly err: (line: string) => void;
};
