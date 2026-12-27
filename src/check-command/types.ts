// Types of the check command (SPEC.md § Check command).

/** Everything the check command takes from the process; injected so tests need no real one. */
export type CheckCommandIo = {
  /** The command-line arguments after the program, for example ["--show-amounts"]. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository; a secrets directory inside it is refused. */
  readonly repoDir: string;
  /**
   * Absolute path of the repository's `data` directory, with the facts and the tax files. Only read.
   * Interface stub (T102): optional only until main.ts gives it. The SPEC requires the field, so the "?" goes.
   */
  readonly dataDir?: string;
  /** Whether stdout is a terminal. Amounts and single transfers are printed only when it is. */
  readonly stdoutIsTerminal: boolean;
  /** Writes one line to stdout: the result of an account, of the transfers or of the tax card. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals. */
  readonly err: (line: string) => void;
};
