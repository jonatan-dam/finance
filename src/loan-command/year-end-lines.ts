// The lines of `year-end` (SPEC.md § Lines of `year-end`). The only file that turns the result of the year-end check into
// text. It gets only that result, which holds no record and no account. An unknown amount is never shown as 0.
import type { Money } from "../core/index.js";
import type { LoanYearCheck, LoanYearDebt, LoanYearGap, LoanYearInterest } from "../loans/index.js";
import { amountText, rateText } from "./lines.js";

/** All lines, in order. `year` is the year as it was typed. */
export function yearEndLines(year: string, { debt, interest }: LoanYearCheck): readonly string[] {
  const group = debt.loans.map(({ loanId }) => loanId).join(", ");
  const estimate = appText("estimated interest", "interest", interest.estimate);
  // An unknown estimate is already called that, so only an amount is marked.
  const gaps = interest.estimate !== null && !interest.complete ? " with gaps" : "";
  return [
    `year ${year}: ${group}, amounts of whole loans`,
    ...debt.loans.flatMap((loan, index) => {
      const own = interest.loans[index];
      if (own?.loanId !== loan.loanId) throw new Error("a loan has no interest in the result");
      return [debtLine(loan), ...interestLines(own)];
    }),
    `year ${year}: ${appText("debt", "debt", debt.total)}, ${comparedText(debt)}`,
    `year ${year}: ${estimate}${gaps}, ${comparedText(interest)}`,
  ];
}

/** The only line when an amount left the safe range. */
export const yearOutOfRangeLine = (year: string): string => `year ${year}: error, out-of-range`;

const appText = (name: string, unknownName: string, amount: Money | null): string =>
  amount === null ? `${unknownName} unknown` : `${name} ${amountText(amount)}`;

function comparedText({
  figure,
  difference,
}: {
  readonly figure: Money | null;
  readonly difference: Money | null;
}): string {
  const given = figure === null ? "not given" : amountText(figure);
  const compared =
    difference === null ? "no difference" : `app minus tax return ${amountText(difference)}`;
  return `tax return ${given}, ${compared}`;
}

function debtLine(debt: LoanYearDebt): string {
  if (debt.kind === "entered") {
    const { loanId, balance, recordsAfter } = debt;
    const later = recordsAfter === null ? "unknown" : String(recordsAfter);
    return `${loanId}: debt ${amountText(balance.balance)}, balance on ${balance.day}, later records up to 31 December ${later}`;
  }
  const unknown = `${debt.loanId}: debt unknown, ${debt.reason}`;
  switch (debt.reason) {
    case "no-balance":
      return unknown;
    case "payment-after":
      return `${unknown}, newest balance ${amountText(debt.newest.balance)} on ${debt.newest.day}`;
  }
}

/** The interest, then its gaps, then its rates. */
function interestLines(interest: LoanYearInterest): readonly string[] {
  const { loanId } = interest;
  if (interest.kind === "estimated") {
    const { fee, gaps, rates } = interest;
    return [
      `${loanId}: estimated interest ${amountText(interest.interest)}, fees not in it ${amountText(fee)}, gaps ${String(gaps.length)}`,
      ...gapLines(loanId, gaps),
      ...rates.map((rate) => `${loanId}: rate ${rateText(rate)}`),
    ];
  }
  switch (interest.reason) {
    case "no-estimate":
      return [
        `${loanId}: interest unknown, no-estimate, gaps ${String(interest.gaps.length)}`,
        ...gapLines(loanId, interest.gaps),
      ];
    case "not-imported":
      return [`${loanId}: interest unknown, not imported`];
    case "not-readable":
      return [`${loanId}: error, interest unknown, not readable`];
  }
}

const gapLines = (loanId: string, gaps: readonly LoanYearGap[]): readonly string[] =>
  gaps.map((gap) => `${loanId}: gap, ${gapText(gap)}`);

function gapText(gap: LoanYearGap): string {
  switch (gap.kind) {
    case "not-covered": {
      const { days, needed } = gap;
      const records =
        days === null ? "no booked record" : `records from ${days.from} to ${days.to}`;
      return `${records}, needed from ${needed.from} to ${needed.to}`;
    }
    case "missing":
      return `no payment for ${gap.days.join(", ")}`;
    case "unclear":
      return `unclear records ${String(gap.records)}`;
    case "undivided":
      return `payments without an estimate ${amountText(gap.amount)}`;
    case "returned":
      return `returned ${amountText(gap.amount)}`;
  }
}
