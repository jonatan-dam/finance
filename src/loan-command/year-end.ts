// `year-end` (SPEC.md § Year-end check): the debt and the interest of one year next to the two figures that the user of the
// app reads in the pre-filled tax return. It stores nothing and computes no amount: the comparison is the work of src/loans.
import type { LoanConfig } from "../config/index.js";
import type { Money, MoneyResult } from "../core/index.js";
import {
  checkLoanYear,
  divideLoanPayments,
  type LoanBalance,
  type LoanPaymentMatches,
  type LoanYearCheck,
  type LoanYearFigures,
  type LoanYearInput,
  type LoanYearPayments,
} from "../loans/index.js";
import { parseKroner } from "./amount.js";
import { readStored } from "./balances.js";
import {
  AMOUNT_NOT_USABLE,
  ASK_YEAR_DEBT,
  ASK_YEAR_INTEREST,
  type CommandRun,
  type ExitCode,
  NOTHING_COMPARED,
  refused,
  unreadableLine,
} from "./output.js";
import { accountOf, type AccountRead, findPayments, readAccounts } from "./payment-accounts.js";
import { askUntilUsable } from "./questions.js";
import type { YearEndReady } from "./start.js";
import { yearEndLines, yearOutOfRangeLine } from "./year-end-lines.js";

/** A loan of the group with what was read for it before the first question. */
type GroupLoan = {
  readonly loan: LoanConfig;
  readonly balances: readonly LoanBalance[];
  readonly account: AccountRead;
};

/** `year` is the year as it was typed. */
export async function yearEnd(
  run: CommandRun,
  ready: YearEndReady,
  year: string,
): Promise<ExitCode> {
  const { loans, group, store } = ready;
  const stored: { readonly loan: LoanConfig; readonly balances: readonly LoanBalance[] }[] = [];
  for (const loan of group) {
    const read = await readStored(store, loan);
    if (!read.ok) return refused(run, [unreadableLine(loan.id, read.error)]);
    stored.push({ loan, balances: read.value.balances });
  }
  const accounts = await readAccounts(store, loans);

  const figures = await askFigures(run);
  if (figures === null) {
    run.err(NOTHING_COMPARED);
    return 2;
  }

  const matches = findPayments(loans, accounts);
  const read = stored.map((own) => ({ ...own, account: accountOf(accounts, own.loan) }));
  const check = compareOrNull(ready, year, read, matches, figures);
  if (check === null) {
    run.out(yearOutOfRangeLine(year));
    return 2;
  }
  // All lines are made before the first one is written.
  const lines = yearEndLines(year, check);
  for (const line of lines) run.out(line);
  const failed = check.interest.loans.some(
    (interest) => interest.kind === "unknown" && interest.reason === "not-readable",
  );
  return failed ? 2 : 0;
}

/** Both figures, always asked in this order; null when the command ends without a comparison. */
async function askFigures(run: CommandRun): Promise<LoanYearFigures | null> {
  const debt = await askFigure(run, ASK_YEAR_DEBT);
  if (debt === null) return null;
  const interest = await askFigure(run, ASK_YEAR_INTEREST);
  return interest === null ? null : { debt: debt.figure, interest: interest.figure };
}

/** `figure` is null when it is not in the tax return, which is never 0. A null result ends the command. */
type Answer = { readonly figure: Money | null };

const askFigure = (run: CommandRun, prompt: string): Promise<Answer | null> =>
  askUntilUsable(run, prompt, (answer): MoneyResult<Answer, string> => {
    if (answer === "") return { ok: true, value: { figure: null } };
    const figure = parseKroner(answer);
    return figure === null
      ? { ok: false, error: AMOUNT_NOT_USABLE }
      : { ok: true, value: { figure } };
  });

/** Null when an amount leaves the safe range. Any other exception is an unexpected error. */
function compareOrNull(
  { facts }: YearEndReady,
  year: string,
  group: readonly GroupLoan[],
  matches: LoanPaymentMatches,
  figures: LoanYearFigures,
): LoanYearCheck | null {
  const paymentsOf = ({ loan, balances, account }: GroupLoan): LoanYearPayments => {
    if (!account.ok) return { kind: "unknown", reason: "not-readable" };
    if (account.value === null) return { kind: "unknown", reason: "not-imported" };
    return {
      kind: "read",
      divisions: divideLoanPayments(loan, balances, matches.payments, facts),
      unclear: matches.unclear,
      days: account.value.covered,
    };
  };
  try {
    const inputs = group.map((own): LoanYearInput => {
      const { loan, balances } = own;
      return { loan, balances, payments: paymentsOf(own) };
    });
    const checked = checkLoanYear(Number(year), inputs, figures, facts);
    if (!checked.ok) throw new Error("a checked figure was refused");
    return checked.value;
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}
