// Every line of the import command (SPEC.md § Output, § Messages), and what an outcome means for the exit code. No
// other file builds a line. Lines hold ids from the config, counts, kinds and codes only. A function for a problem
// takes its kind and never the error itself, because some errors hold text from outside.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { EbError, EbLogEntry } from "../adapters/enable-banking/index.js";
import type {
  AccountOutcome,
  FetchOutcome,
  ImportOutcome,
  ImportRunError,
  SkipReason,
} from "../ingest/index.js";

export type WriteLine = (line: string) => void;

/** Start of every line on stderr. */
export const ERR_PREFIX = "finance import: ";

/** A line writer that ignores an exception from the injected function (SPEC § Failures). */
export function safeWriter(write: WriteLine, prefix = ""): WriteLine {
  return (line) => {
    try {
      write(`${prefix}${line}`);
    } catch {
      // the command goes on
    }
  };
}

// ---- Accounts (§ Output, on `out`) ----

export const NO_ACCOUNT = "no account is configured";

function fetchText(fetch: FetchOutcome, bankProblem: boolean): string {
  switch (fetch.kind) {
    case "skipped":
      // The consent can be fine: the line about the bank tells the cause.
      return `skipped, ${bankProblem && fetch.reason === "no-consent" ? "bank-problem" : fetch.reason}`;
    case "attempted":
      return `fetched, transactions ${fetch.transactions}, balance ${fetch.balances}`;
    case "error":
      return `error, ${fetch.code}`;
  }
}

function transactionsText(part: ImportOutcome["transactions"]): string {
  switch (part.kind) {
    case "none":
      return "none";
    case "imported":
      return (
        `inserted ${String(part.inserted)} updated ${String(part.updated)} ` +
        `events ${String(part.events)} left out ${String(part.leftOut)}`
      );
    case "failed":
      return `failed ${part.code}`;
  }
}

/** `<parts>` of a leftover and of an import. */
function partsText({ transactions, balance }: ImportOutcome): string {
  const balanceText = balance.kind === "failed" ? `failed ${balance.code}` : balance.kind;
  return `transactions ${transactionsText(transactions)}, balance ${balanceText}`;
}

/** The line of one account (§Output). `bankProblem`: its bank had a problem in step 2 or 3 of §One bank. Pure. */
export function accountLine(outcome: AccountOutcome, bankProblem: boolean): string {
  const { accountId, fetch, retried, imported } = outcome;
  const leftoverText = retried === null ? "" : `; leftover: ${partsText(retried)}`;
  const importText = imported === null ? "" : `; import: ${partsText(imported)}`;
  return `${accountId}: ${fetchText(fetch, bankProblem)}${leftoverText}${importText}`;
}

/** The line of an account that is not in the run (§ Accounts without a route). */
export const withoutRouteLine = (accountId: string, reason: "no-route" | "bank-problem"): string =>
  `${accountId}: skipped, ${reason}`;

// ---- Exit code (§ Exit codes) ----

/** The reasons that mean that there was nothing to do. */
const NOTHING_TO_DO: ReadonlySet<SkipReason> = new Set<SkipReason>([
  "not-due",
  "daily-limit",
  "paused",
  "busy",
]);

function fetchNeedsAttention(fetch: FetchOutcome): boolean {
  switch (fetch.kind) {
    case "skipped":
      return !NOTHING_TO_DO.has(fetch.reason);
    case "attempted":
      return fetch.transactions !== "ok" || fetch.balances !== "ok";
    case "error":
      return true;
  }
}

const hasFailedPart = (outcome: ImportOutcome | null): boolean =>
  outcome !== null && (outcome.transactions.kind === "failed" || outcome.balance.kind === "failed");

/** Whether the outcome gives exit code 2 (§Exit codes). Pure. */
export function needsAttention(outcome: AccountOutcome): boolean {
  return (
    fetchNeedsAttention(outcome.fetch) ||
    hasFailedPart(outcome.retried) ||
    hasFailedPart(outcome.imported)
  );
}

// ---- While the command runs (§ Output, on `err`) ----

/** One line of the adapter's log. */
export const callLine = ({ op, status, attempt }: EbLogEntry): string =>
  `call ${op}, status ${status === null ? "-" : String(status)}, attempt ${String(attempt)}`;

export const setupLine = (bankId: string, kind: EbError["kind"]): string => `${bankId}: ${kind}`;
export const credentialsLine = (bankId: string, kind: string): string =>
  `${bankId}: the credentials cannot be used: ${kind}`;
export const unreadableLine = (bankId: string, kind: "storage" | "stored-invalid"): string =>
  `${bankId}: the stored consent cannot be read: ${kind}`;
export const STOPPED = "stopped by a signal";

// ---- Refusals and exceptions (§ Messages) ----

export const NO_ARGUMENTS = "the command takes no arguments";
export const NO_FETCH_CONFIG = "ingest.fetch is not in the config";
export const FACTS_UNREADABLE = "facts: cannot be read";
export const STOPPED_BEFORE = "stopped by a signal before the run";
export const UNEXPECTED = "unexpected error";

export const factLine = (id: string, problem: "unknown" | "invalid"): string =>
  `fact ${id}: ${problem}`;
export const storeLine = (kind: string): string => `store: ${kind}`;

export function runErrorLine(error: ImportRunError): string {
  switch (error.kind) {
    case "limit-above-fact":
      return "sync.max_fetches_per_day is above the fact enable_banking.background_fetches_per_day";
    case "too-many-sync-times":
      return `sync.times has ${String(error.times)} times, but the daily limit is ${String(error.maxPerDay)}`;
  }
}
