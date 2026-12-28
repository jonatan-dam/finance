// Types of the backup command (SPEC.md § Backup command).

/** Everything the backup command takes from the process; injected so tests need no real one. */
export type BackupCommandIo = {
  /** The command-line arguments after the program. The command takes none, so anything here is refused. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository, no `..` segment; a secrets or backup directory inside it is refused. */
  readonly repoDir: string;
  /** The clock. Called once, directly before the backup is written; it gives the backup file its name. */
  readonly now: () => Date;
  /** Writes one line to stdout: the backup that was written. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals and errors. */
  readonly err: (line: string) => void;
};

/** Everything the restore command takes from the process; injected so tests need no real one (SPEC.md § Restore command). */
export type RestoreCommandIo = {
  /** The command-line arguments after the program: exactly one, the name of a backup in `backup.dir`. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository, no `..` segment; a secrets or backup directory inside it is refused. */
  readonly repoDir: string;
  /** Writes one line to stdout: the store that was restored, what it does not know, and the next steps. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals and errors. */
  readonly err: (line: string) => void;
};
