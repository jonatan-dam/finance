// What the two kinds of bank share while the banks of a run are prepared (SPEC.md § One bank, § One SB1 bank). Types
// only, in a file of their own, so that banks.ts and sb1-bank.ts do not import each other.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { HttpClient } from "../adapters/enable-banking/index.js";
import type { BankConfig, IngestFetchConfig, InstanceConfig } from "../config/index.js";
import type { AccountOutcome, ImportBank } from "../ingest/index.js";
import type { WriteLine } from "./output.js";
import type { Ready } from "./start.js";
import type { ImportCommandIo } from "./types.js";

/** What the banks share. */
export type BankSetup = {
  readonly io: Pick<ImportCommandIo, "now" | "sleep" | "randomBytes">;
  /** Serves both routes. It is `io.http`, wrapped so that the command knows that a request was sent. */
  readonly http: HttpClient;
  readonly err: WriteLine;
  readonly config: InstanceConfig;
  /** `config.ingest.fetch`, which is there. */
  readonly fetch: IngestFetchConfig;
  readonly ready: Ready;
};

/** A configured bank, with its configured accounts in config order; at least one. */
export type BankAccounts = { readonly bank: BankConfig; readonly accountIds: readonly string[] };

/** A bank that goes to the run. */
export type PreparedBank = {
  readonly bank: ImportBank;
  /** Its accounts get `bank-problem` in place of `no-consent`, and nothing is sent for it. */
  readonly hasProblem: boolean;
  /** The line about a new login, from the outcomes of this bank's accounts after the run; null when there is none. */
  readonly loginLine: (outcomes: readonly AccountOutcome[]) => string | null;
};
