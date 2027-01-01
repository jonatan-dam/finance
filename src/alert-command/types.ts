// Types of the alert command (SPEC.md § Alert command).
import type { MailIo } from "../alerts/index.js";

/** Everything the alert command takes from the process; injected so tests need no real one. */
export type AlertCommandIo = {
  /** The command-line arguments after the program; the command takes none. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository; a secrets directory inside it is refused. */
  readonly repoDir: string;
  /** Absolute path of the repository's `data` directory, with the facts and the tax files. Only read. */
  readonly dataDir: string;
  /** Writes one line to stdout: the outcome. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals, and what could not be read, sent or saved. */
  readonly err: (line: string) => void;
  /** The current time. Read once per command. */
  readonly now: () => Date;
  /** Opens the connection to the mail server; the entry file passes `connect` of `node:tls`, unchanged. */
  readonly connect: MailIo["connect"];
  /** Cryptographically secure random bytes; the entry file passes `randomBytes` of `node:crypto`, unchanged. */
  readonly randomBytes: MailIo["randomBytes"];
};
