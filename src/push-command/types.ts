// Types of src/push-command (SPEC.md § Public API › Push command, T061). Exported through index.ts.
import type { ActualClient, ActualClientOptions } from "../actual-sync/index.js";

/** Everything the push command takes from the process; injected so tests need no real one. */
export type PushCommandIo = {
  /** The command-line arguments after the program, for example ["--preview", "--records", "/tmp/r.json"]. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository; a secrets directory or work directory inside it is refused. */
  readonly repoDir: string;
  /** Writes one line to stdout: the summary. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals, the log of client calls and problems of the run. */
  readonly err: (line: string) => void;
  /**
   * True only when stdout is a terminal; `--show-amounts` is refused without it.
   * Interface stub (T114): optional only until main.ts gives it. The SPEC requires the field, so the "?" goes.
   */
  readonly stdoutIsTerminal?: boolean;
  /** Resolves at the first stop signal (SIGINT, SIGTERM or SIGHUP); the entry file wires it. */
  readonly stopped: Promise<void>;
  /** Makes the client for one run; the entry file passes `createActualClient`, tests a fake. */
  readonly createClient: (options: ActualClientOptions) => ActualClient;
};
