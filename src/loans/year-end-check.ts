// Year-end check (SPEC.md § Year-end check, T153, built in T165): the entered debt at the end of a year and
// the estimated interest of that year, next to the two figures of the pre-filled tax return. Every difference
// is app − tax return, and an unknown amount is null, never 0. Pure: no clock and no store; nothing is logged.
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import { isMoney, isNegative, subtract, sum } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import {
  checkedBalances,
  checkedYear,
  latestLoanBalance,
  yearEndLoanBalance,
} from "./monthly-balances.js";
import { checkedDays } from "./payment-detection.js";
import type { Day } from "./schedule-input.js";
import { compareDays, formatDay, validDay } from "./schedule-input.js";
import type {
  LoanYearCheck,
  LoanYearDebt,
  LoanYearFigures,
  LoanYearInput,
  LoanYearInputError,
} from "./types.js";
import { loanYearInterest } from "./year-end-interest.js";

// ---- Checks ----

/** Checks the arguments of every loan before anything is computed. Fixed messages: no value. */
function checkLoans(loans: readonly LoanYearInput[]): void {
  if (!Array.isArray(loans)) throw new TypeError("loans is not an array");
  if (loans.length === 0) throw new TypeError("loans is empty");
  const inputs = loans as readonly LoanYearInput[];
  if (new Set(inputs.map(({ loan }) => loan.id)).size !== inputs.length) {
    throw new TypeError("two loans have the same id");
  }
  for (const { loan, balances, payments } of inputs) {
    checkedBalances(balances, loan);
    if (payments.kind === "unknown") continue;
    if (!Array.isArray(payments.divisions)) throw new TypeError("divisions is not an array");
    if (!Array.isArray(payments.unclear)) throw new TypeError("unclear is not an array");
    if (payments.days !== null) checkedDays(payments.days);
  }
}

/** Null for a figure that the user does not have, else a Money of 0 or more. */
function isFigure(x: unknown): x is Money | null {
  return x === null || (isMoney(x) && !isNegative(x));
}

// ---- Debt ----

/** The number of payments, returns and unclear records of the loan after `after`, up to `yearEnd`. */
function recordsAfter(
  { loan, payments }: LoanYearInput,
  after: IsoDate,
  yearEnd: Day,
): number | null {
  if (payments.kind === "unknown") return null;
  const start = validDay(after);
  const counts = (day: IsoDate): boolean => {
    const at = validDay(day);
    return compareDays(at, start) > 0 && compareDays(at, yearEnd) <= 0;
  };
  const own = payments.divisions.filter(
    ({ payment }) => payment.loanId === loan.id && counts(payment.day),
  );
  const mayBelong = payments.unclear.filter(
    ({ day, candidates }) => candidates.some(({ loanId }) => loanId === loan.id) && counts(day),
  );
  return own.length + mayBelong.length;
}

/** The entered debt of one loan on `yearEnd`, or why none counts. */
function loanYearDebt(input: LoanYearInput, yearEnd: Day): LoanYearDebt {
  const { loan, balances } = input;
  const loanId = loan.id;
  const balance = yearEndLoanBalance(loan, balances, yearEnd.year);
  if (balance !== null) {
    const after = recordsAfter(input, balance.day, yearEnd);
    return { kind: "entered", loanId, balance, recordsAfter: after };
  }
  const newest = latestLoanBalance(balances, formatDay(yearEnd));
  if (newest === null) return { kind: "unknown", loanId, reason: "no-balance" };
  return { kind: "unknown", loanId, reason: "payment-after", newest };
}

// ---- Sums and differences ----

/** The sum, or null when one amount is unknown: a sum without it would look like a real one. */
function sumOfKnown(amounts: readonly (Money | null)[]): Money | null {
  const known = amounts.filter((amount) => amount !== null);
  return known.length === amounts.length ? sum(known) : null;
}

/** App − tax return, or null when either side is unknown. */
function differenceOf(app: Money | null, figure: Money | null): Money | null {
  return app === null || figure === null ? null : subtract(app, figure);
}

/** Compare the debt at the end of `year` and the interest of `year` on `loans` together with one pair of figures. */
export function checkLoanYear(
  year: number,
  loans: readonly LoanYearInput[],
  figures: LoanYearFigures,
  facts: FactIndex,
): MoneyResult<LoanYearCheck, LoanYearInputError> {
  const yearEnd = checkedYear(year);
  checkLoans(loans);
  const { debt: debtFigure, interest: interestFigure } = figures;
  if (!isFigure(debtFigure)) {
    return { ok: false, error: { kind: "invalid-input", field: "debt" } };
  }
  if (!isFigure(interestFigure)) {
    return { ok: false, error: { kind: "invalid-input", field: "interest" } };
  }

  const debts = loans.map((input) => loanYearDebt(input, yearEnd));
  const total = sumOfKnown(debts.map((x) => (x.kind === "entered" ? x.balance.balance : null)));
  const interests = loans.map((input) => loanYearInterest(input, yearEnd, facts));
  const estimate = sumOfKnown(interests.map((x) => (x.kind === "estimated" ? x.interest : null)));
  return {
    ok: true,
    value: {
      year,
      amountsOf: "whole-loans",
      debt: {
        loans: debts,
        total,
        figure: debtFigure,
        difference: differenceOf(total, debtFigure),
      },
      interest: {
        loans: interests,
        estimate,
        complete: interests.every((x) => x.kind === "estimated" && x.gaps.length === 0),
        figure: interestFigure,
        difference: differenceOf(estimate, interestFigure),
      },
    },
  };
}
