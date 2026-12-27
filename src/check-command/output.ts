// Every line of the check command (SPEC.md § Output, § Messages), and what a result means for the exit code. No other
// file builds a line. Without `showAmounts`, a line of an account holds its id, kinds, reasons, codes and counts only.
import { type IsoDate, type Money, toDecimalString } from "../core/index.js";
import type { AccountBalanceCheck } from "../reconcile/index.js";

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

/** Fixed text: it never repeats an argument, which could be a pasted secret. */
export const USAGE = "usage: [--show-amounts]";
export const NEEDS_TERMINAL = "--show-amounts needs a terminal as standard output";
export const UNEXPECTED = "unexpected error";

/** Takes the kind and never the error itself. */
export const storeLine = (kind: string): string => `store: ${kind}`;
