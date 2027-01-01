// The lines about the balance of a loan (SPEC.md § Show). What is printed without `--show-amounts` is kept apart from the
// amounts, days, rates and fact ids, so that a line without the option cannot hold one of them.
import { type Money, rateToPercentString, toDecimalString } from "../core/index.js";
import type { LoanBalanceComparison, RateStep, ResolvedRate } from "../loans/index.js";
import type { Comparison, ReadFailure } from "./balances.js";

export type LoanLines = {
  /** All that is printed without amounts: ids, fixed words, kinds and reasons. */
  readonly plain: string;
  /** Comes directly after `plain` with amounts. */
  readonly added: string;
  /** More lines with amounts: the rates of the forecast. */
  readonly rates: readonly string[];
};

type NoForecast = Extract<LoanBalanceComparison, { readonly kind: "no-forecast" }>;

export const amountText = (amount: Money): string => `${toDecimalString(amount)} kr`;

export const noBalanceLines = (loanId: string): LoanLines => ({
  plain: `${loanId}: no balance`,
  added: "",
  rates: [],
});

export const failureLines = (loanId: string, kind: ReadFailure): LoanLines => ({
  plain: `${loanId}: error, ${kind}`,
  added: "",
  rates: [],
});

export function comparisonLines(loanId: string, result: Comparison): LoanLines {
  const balance = `, balance ${amountText(result.balance.balance)} on ${result.balance.day}`;
  switch (result.kind) {
    case "first":
      return { plain: `${loanId}: first balance`, added: balance, rates: [] };
    case "out-of-range":
      return { plain: `${loanId}: error, out-of-range`, added: balance, rates: [] };
    case "no-forecast":
      return {
        plain: `${loanId}: no forecast, ${reasonText(result.error)}`,
        added: `${balance}, forecast from ${result.from.day}${missingRateText(result.error)}`,
        rates: [],
      };
    case "compared": {
      const { from, rows, expected, difference, large, rateSteps } = result;
      const forecast = `, forecast ${amountText(expected)} from ${from.day}, payments ${String(rows)}, difference ${amountText(difference)}`;
      return {
        plain: `${loanId}: compared, ${large ? "large difference" : "within tolerance"}`,
        added: `${balance}${forecast}`,
        rates: rateSteps.map((step) => rateLine(loanId, step)),
      };
    }
  }
}

/** The lines with amounts, in order. */
export const withAmounts = ({ plain, added, rates }: LoanLines): readonly string[] => [
  `${plain}${added}`,
  ...rates,
];

function reasonText(error: NoForecast["error"]): string {
  if ("reason" in error) return `${error.kind}, ${error.reason}`;
  if ("field" in error) return `${error.kind}, ${error.field}`;
  return error.kind;
}

/** The fact or the series of a rate that is not available. */
function missingRateText(error: NoForecast["error"]): string {
  if (error.kind !== "rate-unavailable") return "";
  return `, ${"factId" in error ? error.factId : error.prefix}`;
}

/** The rate and where it comes from; a fact with its label as it is stored. */
export function rateText(rate: ResolvedRate): string {
  const source = rate.source === "config" ? "config" : `fact ${rate.factId} [${rate.label}]`;
  return `${rateToPercentString(rate.annualRate)} %, ${source}`;
}

function rateLine(loanId: string, { fromRow, rate, carried }: RateStep): string {
  const line = `${loanId}: rate from payment ${String(fromRow)}: ${rateText(rate)}`;
  if (carried === null) return line;
  const fact = "factId" in carried ? `, ${carried.factId}` : "";
  return `${line}, carried on, ${carried.reason}${fact}`;
}
