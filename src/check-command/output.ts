// Every line of the check command (SPEC.md § Output, § Messages), and what a result means for the exit code. No other
// file builds a line. Without the three options, a line on `out` holds account ids, kinds, reasons, codes and counts
// only: never an amount or a day, and of the tax card never the size or direction of the gap, the income year or the
// source of an unknown value. `importLine` holds a day, and is used only for `--show-imports`.
import { type IsoDate, type Money, toDecimalString } from "../core/index.js";
import type { StoredImportProgress } from "../ingest/index.js";
import type { AccountBalanceCheck, TransferCheck, TransferRecord } from "../reconcile/index.js";
import type { TaxCardGap } from "../tax/index.js";

export type WriteLine = (line: string) => void;

/** Start of every line on stderr. */
export const ERR_PREFIX = "finance check: ";

/** A line writer that ignores an exception from the injected function (SPEC § Failures). */
export function safeWriter(write: WriteLine, prefix = ""): WriteLine {
  return (line) => {
    try {
      write(`${prefix}${line}`);
    } catch {
      // the command goes on with the next line
    }
  };
}

// ---- Accounts (§ Output, on `out`) ----

export const NO_ACCOUNT = "no account is configured";

type Period = { readonly from: IsoDate; readonly to: IsoDate; readonly difference: Money };

/** The days and the difference of an account or of a gap; only for `--show-amounts`. */
const periodText = ({ from, to, difference }: Period): string =>
  `from ${from} to ${to}, difference ${toDecimalString(difference)} kr`;

/** The lines of one account (§Output): one, and with `showAmounts` one more for each gap. Pure. */
export function accountLines(
  { accountId, result }: AccountBalanceCheck,
  showAmounts: boolean,
): readonly string[] {
  switch (result.kind) {
    case "equal":
    case "mismatch":
    case "unconfirmed": {
      const { kind, compared, newerNotCompared, gaps } = result;
      const line =
        `${accountId}: ${kind}, compared ${String(compared)}, ` +
        `newer not compared ${String(newerNotCompared)}, gaps ${String(gaps.length)}`;
      if (!showAmounts) return [line];
      return [
        `${line}, ${periodText(result)}`,
        ...gaps.map(
          (gap) =>
            `${accountId}: gap ${periodText(gap)}, ${gap.confirmed ? "confirmed" : "not confirmed"}`,
        ),
      ];
    }
    case "unknown":
      return [`${accountId}: unknown, ${result.reason}`];
    case "error":
      return [`${accountId}: error, ${result.code}`];
  }
}

// ---- Imports (§ Output, on `out`) ----

/** How far the import of one account has come, or why that could not be read. */
export type AccountImportCheck = {
  readonly accountId: string;
  readonly result:
    | StoredImportProgress
    | { readonly kind: "error"; readonly code: "storage" | "stored-invalid" };
};

/** The one line of the import of an account (§Output); only for `--show-imports`. Pure. */
export function importLine({ accountId, result }: AccountImportCheck): string {
  const start = `import of ${accountId}:`;
  switch (result.kind) {
    case "imported":
      return `${start} transactions up to ${result.to}`;
    case "never-imported":
      return `${start} never imported, last tried on ${result.lastTried}`;
    case "never-tried":
      return `${start} never tried`;
    case "error":
      return `${start} error, ${result.code}`;
  }
}

// ---- Transfers (§ Output, on `out`) ----

/** Where and when a record was booked; only for `--show-transfers`. Its `id` is never read: it can hold its text. */
const bookedText = ({ accountId, bookingDate }: TransferRecord): string =>
  `${accountId} on ${bookingDate}`;

/** The lines of the transfers (§Output): one, and with `showTransfers` those of the pairs and the groups. Pure. */
export function transferLines(check: TransferCheck, showTransfers: boolean): readonly string[] {
  switch (check.kind) {
    case "matched": {
      const { pairs, ambiguous } = check.matches;
      const line = `transfers: matched, pairs ${String(pairs.length)}, ambiguous groups ${String(ambiguous.length)}`;
      if (!showTransfers) return [line];
      return [
        line,
        // The amount of `to` is the positive one of the two.
        ...pairs.map(
          ({ from, to }) =>
            `transfer from ${bookedText(from)} to ${bookedText(to)}, ${toDecimalString(to.amount)} kr`,
        ),
        ...ambiguous.flatMap((group, index) =>
          group.map(
            (record) =>
              `ambiguous group ${String(index + 1)}: ${bookedText(record)}, ${toDecimalString(record.amount)} kr`,
          ),
        ),
      ];
    }
    case "not-configured":
      return ["transfers: not-configured"];
    case "error":
      return [`transfers: error, ${check.accountId}, ${check.code}`];
  }
}

// ---- Tax card (§ Output, on `out`) ----

/** The result of `taxCardGap`, or that `data/` could not be loaded. */
export type TaxCardCheck =
  TaxCardGap | { readonly kind: "error"; readonly code: "data-not-loaded" };

/** What the sign of the gap means, in yearly tax; nothing for 0. Only for `--show-amounts`. */
function directionText(gap: Money): string {
  if (gap > 0) return ", too much is withheld";
  if (gap < 0) return ", too little is withheld";
  return "";
}

/** The one line of the tax card (§Output). Pure. */
export function taxCardLine(check: TaxCardCheck, showAmounts: boolean): string {
  switch (check.kind) {
    case "gap": {
      const line = "tax card: gap computed";
      if (!showAmounts) return line;
      const { year, cardInterest, expectedInterest, gap } = check;
      return (
        `${line}, income year ${String(year)}, ` +
        `interest on the card ${toDecimalString(cardInterest)} kr, ` +
        `expected interest ${toDecimalString(expectedInterest)} kr, ` +
        `gap ${toDecimalString(gap)} kr in yearly tax${directionText(gap)}`
      );
    }
    case "unknown": {
      const { reason } = check;
      const line = `tax card: unknown, ${reason.kind}`;
      // The source names the income year and the zone.
      return showAmounts && reason.kind === "unknown-value" ? `${line}, ${reason.source}` : line;
    }
    case "error":
      return `tax card: error, ${check.code}`;
  }
}

// ---- Exit code (§ Exit codes) ----

/** Whether the result gives exit code 2 (§Exit codes). Pure. */
export function needsAttention({ result }: AccountBalanceCheck): boolean {
  switch (result.kind) {
    case "mismatch":
    case "error":
      return true;
    case "equal":
    case "unconfirmed":
    case "unknown":
      return false;
  }
}

// ---- Refusals and exceptions (§ Messages, on `err`) ----

/** The only arguments of the command. */
export type ShowOption = "--show-amounts" | "--show-transfers" | "--show-imports";

/** Fixed text: it never repeats an argument, which could be a pasted secret. */
export const USAGE = "usage: [--show-amounts] [--show-transfers] [--show-imports]";
/** Takes only one of the fixed names, so no other argument can come into the message. */
export const needsTerminal = (option: ShowOption): string =>
  `${option} needs a terminal as standard output`;
export const UNEXPECTED = "unexpected error";

/** Takes the kind and never the error itself. */
export const storeLine = (kind: string): string => `store: ${kind}`;
