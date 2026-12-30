// Public types of src/loan-command (SPEC.md § Loan command, T146).

/** Everything the loan command takes from the process; injected so tests need no real one. */
export type LoanCommandIo = {
  /** The command-line arguments after the program, for example ["enter", "loan-c"]. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository; a secrets directory inside it is refused. */
  readonly repoDir: string;
  /** Absolute path of the facts file. Only read. */
  readonly factsPath: string;
  /** Whether stdout is a terminal. `show` prints amounts and days only when it is. */
  readonly stdoutIsTerminal: boolean;
  /** Whether stdin and stdout are both a terminal. `enter`, `withdraw` and `year-end` need it. */
  readonly interactive: boolean;
  /** Writes one line to stdout. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr. */
  readonly err: (line: string) => void;
  /** Shows `prompt` in the terminal and reads one line, which is visible while it is typed. Null: stop signal or end of input. */
  readonly ask: (prompt: string) => Promise<string | null>;
  /** True once a stop signal has come. */
  readonly stopped: () => boolean;
  readonly now: () => Date;
};
