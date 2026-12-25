// Public types of src/consent-command (SPEC.md § Consent command; T073, T074).

// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { AccountLink, HttpClient } from "../adapters/enable-banking/index.js";

/** Everything the command takes from the process; injected so tests need no real one. */
export type ConsentCommandIo = {
  /** The command-line arguments after the program, for example ["give", "bank-b"]. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository; a secrets directory inside it is refused. */
  readonly repoDir: string;
  /** Absolute path of the facts file. */
  readonly factsPath: string;
  /** Writes one line to stdout. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr. */
  readonly err: (line: string) => void;
  /** True when standard input and standard output are both a terminal. */
  readonly interactive: boolean;
  /** Shows `prompt` in the terminal and reads one line; `hidden` shows nothing of what is typed. Null: stop signal or end of input. */
  readonly ask: (prompt: string, options: { readonly hidden: boolean }) => Promise<string | null>;
  /** True once a stop signal has come. */
  readonly stopped: () => boolean;
  readonly now: () => Date;
  readonly sleep: (ms: number) => Promise<void>;
  /** Cryptographically secure random bytes. */
  readonly randomBytes: (count: number) => Uint8Array;
  readonly http: HttpClient;
};

/** One bank's consent and links, as an import run takes them. Holds no session id. */
export type BankConsent = {
  /** `id` changes at every renewal, is not the session id and is not secret. */
  readonly consent: { readonly id: string; readonly validUntil: Date } | null;
  /** Links of the accounts asked for, in the order of `accountIds`. */
  readonly links: readonly AccountLink[];
};
