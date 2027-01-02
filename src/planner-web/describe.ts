// Changes and errors in words (SPEC § Pages). Plain text: the pages escape it.

import type { Money } from "../core/index.js";
import type { Change, IncomeCard } from "../planner/index.js";
import { formatMoney, formatPercent } from "./format.js";
import type { BaselineProblem, PlannerProblem } from "./state.js";
import type { StoredBaselineProblem } from "./types.js";

const describeCard = (card: IncomeCard): string =>
  card.method === "table"
    ? `withholding table ${card.tableNumber}`
    : `${formatPercent(card.percent)} withholding`;

/** One change in a short line. */
export function describeChange(change: Change): string {
  switch (change.kind) {
    case "add-loan": {
      const { propertyValue } = change;
      return [
        `Add loan ${change.label} (${change.id}): ${formatMoney(change.principal)}`,
        formatPercent(change.annualRate),
        `${change.amortisation} over ${String(change.termMonths)} months`,
        `fee ${formatMoney(change.feePerPayment)}`,
        ...(propertyValue === null ? [] : [`property value ${formatMoney(propertyValue)}`]),
        `other secured debt ${formatMoney(change.otherSecuredDebt)}`,
      ].join(", ");
    }
    case "set-rate":
      return `Set the rate of ${change.debtId} to ${formatPercent(change.annualRate)}`;
    case "remove-debt":
      return `Remove debt ${change.debtId}`;
    case "add-income":
      return `Add income ${change.label} (${change.id}): ${formatMoney(change.grossMonthly)} gross a month, ${describeCard(change.card)}`;
    case "remove-income":
      return `Remove income ${change.incomeId}`;
    case "add-fixed-cost":
      return `Add fixed cost ${change.label} (${change.id}): ${formatMoney(change.monthly)} a month`;
    case "set-fixed-cost":
      return `Set fixed cost ${change.fixedCostId} to ${formatMoney(change.monthly)} a month`;
    case "remove-fixed-cost":
      return `Remove fixed cost ${change.fixedCostId}`;
    case "set-borrower":
      return `Set borrower ${change.id}: ${formatMoney(change.grossYearlyIncome)} gross a year, other debt ${formatMoney(change.otherDebt)}`;
    case "remove-borrower":
      return `Remove borrower ${change.borrowerId}`;
  }
}

const READ_ERRORS = {
  missing: "Baseline file not found",
  unreadable: "Baseline file could not be read",
  "invalid-json": "Baseline file is not valid JSON",
} as const;

type StoredPart = Extract<StoredBaselineProblem, { readonly part: unknown }>["part"];

const STORED_PARTS: Readonly<Record<StoredPart, string>> = {
  "imported-day": "imported day",
  records: "records",
  "loan-balances": "loan balances",
  "card-balance": "card balance",
};

export const TOO_LARGE = "Amounts are too large to calculate";

/** One line for a baseline that could not be read or built, or one for each issue in the file. */
export function describeBaselineProblem(problem: BaselineProblem): readonly string[] {
  switch (problem.kind) {
    case "invalid":
      return problem.issues.map(({ path, message }) => `${path}: ${message}`);
    case "missing":
    case "unreadable":
    case "invalid-json":
      return [READ_ERRORS[problem.kind]];
    case "storage":
      return [
        `Stored data could not be read (${STORED_PARTS[problem.part]} of ${problem.id}). Reload the page to try again.`,
      ];
    case "stored-invalid":
      return [`Stored data is not valid (${STORED_PARTS[problem.part]} of ${problem.id})`];
    case "reserved-id":
      return ["Baseline file: the category id unsorted is reserved"];
    case "manual-history-empty":
      return [`Baseline file: the category ${problem.id} has no past months`];
    case "amount-out-of-range":
      return [TOO_LARGE];
  }
}

/** The kind and everything else an error carries, nested errors included, e.g. "change: 0". */
function errorParts(error: object): readonly string[] {
  return Object.entries(error).flatMap(([key, value]: [string, unknown]) => {
    if (typeof value === "object" && value !== null) return errorParts(value);
    if (key === "kind") return [String(value)];
    // The one amount in a planner error: the top of a withholding table.
    return [`${key}: ${key === "highestBasis" ? formatMoney(value as Money) : String(value)}`];
  });
}

export function describePlannerProblem(problem: PlannerProblem): string {
  return problem.kind === "too-large" ? TOO_LARGE : errorParts(problem).join(", ");
}
