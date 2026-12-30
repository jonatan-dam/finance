// Types of the import command (SPEC.md § Import command).
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { HttpClient } from "../adapters/enable-banking/index.js";

/** Everything the import command takes from the process; injected so tests need no real one. */
export type ImportCommandIo = {
  /** The command-line arguments after the program; the command takes none. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository; a secrets directory inside it is refused. */
  readonly repoDir: string;
  /** Absolute path of the facts file. */
  readonly factsPath: string;
  /** Writes one line to stdout: the outcome of an account. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals, problems of a bank and the log of requests. */
  readonly err: (line: string) => void;
  /** True once a stop signal has come. */
  readonly stopped: () => boolean;
  readonly now: () => Date;
  readonly sleep: (ms: number) => Promise<void>;
  readonly http: HttpClient;
  /**
   * Cryptographically secure random bytes; only the refresh of an SB1 bank uses them. Optional in this interface stub
   * only, until `main.ts` passes it: the SPEC and the tests want it required (T186).
   */
  readonly randomBytes?: (count: number) => Uint8Array;
};
