// The one place of each record (SPEC.md § Which item a record belongs to, T170). Internal: not exported from index.ts.
// Payments on loans come from `src/loans` and transfers from `src/reconcile`; no rule of theirs is repeated here.
import type { LoanConfig, PlannerBaselineConfig, RecordMatcherConfig } from "../config/index.js";
import { isPositive, isZero } from "../core/index.js";
import { findLoanPayments } from "../loans/index.js";
import { matchTransfers } from "../reconcile/index.js";
import { ruleFits } from "./matchers.js";
import { type BookedRecord, monthOf } from "./months.js";
import type { BaselineRest, Month } from "./types.js";

// ---- Rules ----

export type RuleList = "incomes" | "fixedCosts" | "categories";

/** One rule of the config, in the same shape for the three lists. */
export type Rule = {
  readonly list: RuleList;
  readonly id: string;
  readonly label: string;
  readonly match: readonly RecordMatcherConfig[];
  readonly monthly: "average" | "newest" | "each-month";
  /** True for an income that does not use the special months. */
  readonly leavesOutSpecial: boolean;
};

/** All rules in the order in which they are tried: incomes, fixed costs, categories, each in config order. */
export function rulesInOrder(config: PlannerBaselineConfig): readonly Rule[] {
  return [
    ...config.incomes.map(({ id, label, match, monthly, special_months }): Rule => {
      const leavesOutSpecial = special_months === "leave-out";
      return { list: "incomes", id, label, match, monthly, leavesOutSpecial };
    }),
    ...config.fixed_costs.map(({ id, label, match, monthly }): Rule => {
      return { list: "fixedCosts", id, label, match, monthly, leavesOutSpecial: false };
    }),
    ...config.categories.map(({ id, label, match }): Rule => {
      const monthly = "each-month";
      return { list: "categories", id, label, match, monthly, leavesOutSpecial: false };
    }),
  ];
}

/** The rules that fit, in their order. An income rule takes money in only. */
function rulesFor(rules: readonly Rule[], record: BookedRecord): readonly Rule[] {
  const moneyIn = isPositive(record.amount);
  return rules.filter(
    ({ list, match }) => (moneyIn || list !== "incomes") && ruleFits(match, record),
  );
}

// ---- Places ----

export type DoubtReason = BaselineRest["doubtful"][number]["reason"];

export type Place =
  | { readonly kind: "loan-payment" }
  /** `fitsRule`: a rule would have taken the record. */
  | { readonly kind: "transfer"; readonly fitsRule: boolean }
  /** `several`: another rule would also have taken it. */
  | {
      readonly kind: "rule";
      readonly rule: Rule;
      readonly several: boolean;
      readonly doubt: DoubtReason | null;
    }
  | { readonly kind: "unsorted"; readonly doubt: DoubtReason | null }
  | { readonly kind: "money-in"; readonly doubt: DoubtReason | null };

export type PlacedRecord = {
  readonly record: BookedRecord;
  readonly month: Month;
  readonly place: Place;
};

/** An id is unique within its account only. */
function recordKey(accountId: string, id: string): string {
  return JSON.stringify([accountId, id]);
}

/** What the search for loan payments and transfers says about the records, by `recordKey`. */
type Findings = {
  readonly settledPayments: ReadonlySet<string>;
  readonly transfers: ReadonlySet<string>;
  readonly doubts: ReadonlyMap<string, DoubtReason>;
};

function findingsOf(
  booked: readonly BookedRecord[],
  loans: readonly LoanConfig[],
  settledLoans: ReadonlySet<string>,
  transferMatchDays: number,
): Findings {
  const { payments, unclear } = findLoanPayments(loans, booked);
  const { pairs, ambiguous } = matchTransfers(booked, transferMatchDays);

  const settledPayments = new Set<string>();
  // Set from the last reason to the first, so that the first one that applies stays.
  const doubts = new Map<string, DoubtReason>();
  for (const { accountId, id } of ambiguous.flat())
    doubts.set(recordKey(accountId, id), "ambiguous-transfer");
  for (const { loanId, accountId, recordId } of payments) {
    const key = recordKey(accountId, recordId);
    if (settledLoans.has(loanId)) settledPayments.add(key);
    else doubts.set(key, "loan-without-debt");
  }
  for (const { accountId, recordId } of unclear)
    doubts.set(recordKey(accountId, recordId), "unclear-loan");

  const sides = pairs.flatMap(({ from, to }) => [from, to]);
  const transfers = new Set(sides.map(({ accountId, id }) => recordKey(accountId, id)));
  return { settledPayments, transfers, doubts };
}

/** The first line of the table in the SPEC that applies. */
function placeOf(record: BookedRecord, rules: readonly Rule[], findings: Findings): Place {
  const key = recordKey(record.accountId, record.id);
  if (findings.settledPayments.has(key)) return { kind: "loan-payment" };
  const [rule, ...others] = rulesFor(rules, record);
  if (findings.transfers.has(key)) return { kind: "transfer", fitsRule: rule !== undefined };
  const doubt = findings.doubts.get(key) ?? null;
  const moneyIn = isPositive(record.amount);
  if (moneyIn && doubt !== null) return { kind: "money-in", doubt };
  if (rule !== undefined) return { kind: "rule", rule, several: others.length > 0, doubt };
  return { kind: moneyIn ? "money-in" : "unsorted", doubt };
}

export type PlacingInput = {
  /** The booked records of all configured accounts and all days. */
  readonly booked: readonly BookedRecord[];
  readonly countedAccounts: ReadonlySet<string>;
  readonly months: readonly Month[];
  readonly rules: readonly Rule[];
  readonly loans: readonly LoanConfig[];
  /** The loans whose payments are in no item: they have a debt or are paid off. */
  readonly settledLoans: ReadonlySet<string>;
  readonly transferMatchDays: number;
};

/** Every record of the counted accounts and months with an amount other than 0, each with its one place. */
export function placeRecords(input: PlacingInput): readonly PlacedRecord[] {
  const { booked, countedAccounts, rules, loans, settledLoans, transferMatchDays } = input;
  const findings = findingsOf(booked, loans, settledLoans, transferMatchDays);
  const months = new Set(input.months);
  const placed: PlacedRecord[] = [];
  for (const record of booked) {
    const month = monthOf(record.bookingDate);
    if (!countedAccounts.has(record.accountId) || !months.has(month) || isZero(record.amount))
      continue;
    placed.push({ record, month, place: placeOf(record, rules, findings) });
  }
  return placed;
}
