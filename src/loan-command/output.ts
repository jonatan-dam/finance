// The prompts and the fixed lines of the loan command (SPEC.md § Questions, § Messages), and how lines are written.
// Lines about a balance are in lines.ts. No function for a line on stderr takes an amount, a day or an answer, because
// stderr can go to a file.
import type { LoanBalance } from "../loans/index.js";
import type { LoanCommandIo } from "./types.js";
import { amountText } from "./lines.js";

export type ExitCode = 0 | 1 | 2;

export type WriteLine = (line: string) => void;

/** One run of the command. */
export type CommandRun = {
  readonly io: LoanCommandIo;
  /** Both ignore an exception from the injected function. */
  readonly out: WriteLine;
  readonly err: WriteLine;
  /** True from just before `add` is called: from then on an entry may have been stored. */
  adding: boolean;
};

/** Start of every line on stderr. */
export const ERR_PREFIX = "finance loans: ";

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

/** Writes the lines of a refusal and gives its exit code. */
export function refused({ err }: CommandRun, lines: readonly string[]): 1 {
  for (const line of lines) err(line);
  return 1;
}

// ---- Prompts ----

export const ASK_DAY_TO_ENTER = "day of the balance, YYYY-MM-DD, or Enter for today: ";
export const ASK_DAY_TO_WITHDRAW = "day to withdraw, YYYY-MM-DD: ";
export const ASK_AMOUNT = "debt in kroner, for example 1234567,89: ";
export const ASK_CONFIRMATION = "type yes to store this: ";
export const ASK_YEAR_DEBT =
  "tax return, debt of these loans at the end of the year, in kroner, or Enter if it is not there: ";
export const ASK_YEAR_INTEREST =
  "tax return, interest of these loans in the year, in kroner, or Enter if it is not there: ";

// ---- Lines on stderr ----

export const USAGE =
  "usage: show [--show-amounts] | payments [--show-amounts] | enter <loan> | withdraw <loan> | year-end <year> <loan> ...";
export const AMOUNTS_NEED_TERMINAL = "--show-amounts needs a terminal as standard output";
export const UNKNOWN_LOAN = "the loan is not in the config";
export const FACTS_UNREADABLE = "facts: cannot be read";
export const UNEXPECTED = "unexpected error";
export const YEAR_NOT_OVER = "the year is not over";
export const NOTHING_COMPARED = "nothing was compared";
export const AMOUNT_NOT_USABLE =
  "the amount is not usable: write kroner without a sign, for example 1234567,89 or 1 234 567,89";

export const needsTerminalLine = (command: "enter" | "withdraw" | "year-end"): string =>
  `${command} needs a terminal`;
export const storeLine = (kind: string): string => `store: ${kind}`;
export const unreadableLine = (loanId: string, kind: "storage" | "stored-invalid"): string =>
  `${loanId}: the stored balances cannot be read: ${kind}`;
export const nothingToWithdrawLine = (loanId: string): string =>
  `${loanId}: no balance to withdraw`;

const DAY_PROBLEMS = {
  form: "write it as YYYY-MM-DD",
  future: "it is after today",
  none: "no balance counts for it",
} as const;
export const dayLine = (loanId: string, problem: keyof typeof DAY_PROBLEMS): string =>
  `${loanId}: the day is not usable: ${DAY_PROBLEMS[problem]}`;
export const amountLine = (loanId: string): string => `${loanId}: ${AMOUNT_NOT_USABLE}`;

export const nothingStoredLine = (loanId: string): string => `${loanId}: nothing was stored`;
export const notStoredLine = (loanId: string, kind: string): string =>
  `${loanId}: not stored: ${kind}`;

// ---- Lines on stdout ----

export const NO_LOAN = "no loan is configured";
export const storedLine = (loanId: string): string => `${loanId}: stored`;
export const replacesLine = ({ loanId, balance }: LoanBalance): string =>
  `${loanId}: replaces ${amountText(balance)} for this day; the older entry stays in the store`;
export const newerLine = ({ loanId, day }: LoanBalance): string =>
  `${loanId}: a newer balance is stored, for ${day}`;
export const withdrawsLine = ({ loanId, day, balance }: LoanBalance): string =>
  `${loanId}: withdraws the balance ${amountText(balance)} on ${day}; the older entry stays in the store`;
