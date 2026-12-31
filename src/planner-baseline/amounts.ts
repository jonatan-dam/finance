// Exact sums and monthly amounts (SPEC.md § Monthly amounts, T170). Internal: not exported from index.ts. All sums are
// `bigint`, so a partial sum outside the safe range does no harm and the order of the records never decides.
import { type Money, ore } from "../core/index.js";
import { calendarMonthOf } from "./months.js";
import type { DoubtReason, PlacedRecord, Rule } from "./places.js";
import type { BaselineNote, BaselineRest, Month, RecordTotals } from "./types.js";

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

export function isInRange(value: bigint): boolean {
  return value >= -MAX_SAFE && value <= MAX_SAFE;
}

/** Only for a value that `isInRange` accepted. */
function money(value: bigint): Money {
  return ore(Number(value));
}

// ---- Adding up ----

/** What the records of one month add up to. */
type MonthTotal = { readonly month: Month; readonly total: bigint; readonly records: number };

/** The sum of signed amounts. */
type Sum = { readonly records: number; readonly amount: bigint };

const NO_RECORDS: Sum = { records: 0, amount: 0n };

function plus({ records, amount }: Sum, more: Money): Sum {
  return { records: records + 1, amount: amount + BigInt(more) };
}

/** The records of one place, per month. */
type MonthlySums = Map<Month, Sum>;

function addTo(sums: MonthlySums, month: Month, amount: Money): void {
  sums.set(month, plus(sums.get(month) ?? NO_RECORDS, amount));
}

/** One total per month of `months`, with 0 for a month without records. */
function totalsOf(
  sums: MonthlySums,
  months: readonly Month[],
  counts: "money-in" | "money-out",
): readonly MonthTotal[] {
  return months.map((month) => {
    const { records, amount } = sums.get(month) ?? NO_RECORDS;
    return { month, records, total: counts === "money-in" ? amount : -amount };
  });
}

/** The totals of one rule or of `unsorted` in all counted months. `several`: another rule fitted one of its records. */
export type RuleTotals = { readonly months: readonly MonthTotal[]; readonly several: boolean };

export type RestSums = {
  readonly transfers: Sum;
  readonly fitsRule: number;
  readonly loanPayments: Sum;
  readonly moneyIn: readonly bigint[];
  readonly doubtful: readonly (Sum & { readonly reason: DoubtReason })[];
};

export type RecordSums = {
  readonly byRule: ReadonlyMap<Rule, RuleTotals>;
  readonly unsorted: RuleTotals;
  readonly rest: RestSums;
};

/** In the order of `rest.doubtful`. */
const DOUBT_REASONS: readonly DoubtReason[] = [
  "unclear-loan",
  "loan-without-debt",
  "ambiguous-transfer",
];

/** Adds up the records of every place. */
export function addUp(
  placed: readonly PlacedRecord[],
  months: readonly Month[],
  rules: readonly Rule[],
): RecordSums {
  const ruleSums = new Map<Rule, MonthlySums>();
  const several = new Set<Rule>();
  const unsorted: MonthlySums = new Map();
  const moneyIn: MonthlySums = new Map();
  const doubts = new Map<DoubtReason, Sum>();
  let transfers = NO_RECORDS;
  let fitsRule = 0;
  let loanPayments = NO_RECORDS;

  for (const { record, month, place } of placed) {
    const { amount } = record;
    if (place.kind === "loan-payment") {
      loanPayments = plus(loanPayments, amount);
      continue;
    }
    if (place.kind === "transfer") {
      transfers = plus(transfers, amount);
      if (place.fitsRule) fitsRule += 1;
      continue;
    }
    if (place.doubt !== null)
      doubts.set(place.doubt, plus(doubts.get(place.doubt) ?? NO_RECORDS, amount));
    if (place.kind === "rule") {
      const sums: MonthlySums = ruleSums.get(place.rule) ?? new Map<Month, Sum>();
      addTo(sums, month, amount);
      ruleSums.set(place.rule, sums);
      if (place.several) several.add(place.rule);
    } else {
      addTo(place.kind === "unsorted" ? unsorted : moneyIn, month, amount);
    }
  }

  const byRule = new Map<Rule, RuleTotals>();
  for (const rule of rules) {
    const sums: MonthlySums = ruleSums.get(rule) ?? new Map<Month, Sum>();
    const counts = rule.list === "incomes" ? "money-in" : "money-out";
    byRule.set(rule, { months: totalsOf(sums, months, counts), several: several.has(rule) });
  }
  return {
    byRule,
    unsorted: { months: totalsOf(unsorted, months, "money-out"), several: false },
    rest: {
      transfers,
      fitsRule,
      loanPayments,
      moneyIn: totalsOf(moneyIn, months, "money-in").map(({ total }) => total),
      doubtful: DOUBT_REASONS.flatMap((reason) => {
        const sum = doubts.get(reason);
        return sum === undefined ? [] : [{ reason, ...sum }];
      }),
    },
  };
}

// ---- One item ----

/** What the amount of one item is made of. */
export type ItemSums = {
  /** The months of `stored`. */
  readonly stored: readonly MonthTotal[];
  /** The months that the amount in the plan uses; at least one. */
  readonly used: readonly MonthTotal[];
  readonly notes: readonly BaselineNote[];
};

/** `all`: the months that `average` would use, also for `newest`. */
function notesOf(
  all: readonly MonthTotal[],
  used: readonly MonthTotal[],
  several: boolean,
): readonly BaselineNote[] {
  const notes: BaselineNote[] = [];
  if (all.every(({ records }) => records === 0)) notes.push("no-records");
  else if (all.at(-1)?.records === 0) notes.push("none-in-newest-month");
  if (used.some(({ total }) => total < 0n)) notes.push("raised-to-zero");
  if (several) notes.push("fits-several");
  return notes;
}

/** The months that a rule uses, with its notes; null for an income that has special months only. */
export function itemSums(
  rule: Rule,
  { months, several }: RuleTotals,
  specialMonths: readonly number[],
  historyMonths: number,
): ItemSums | null {
  const all = rule.leavesOutSpecial
    ? months.filter(({ month }) => !specialMonths.includes(calendarMonthOf(month)))
    : months;
  if (all.length === 0) return null;
  const stored = rule.monthly === "newest" ? all.slice(-1) : all;
  const used = rule.monthly === "each-month" ? all.slice(-historyMonths) : stored;
  return { stored, used, notes: notesOf(all, used, several) };
}

// ---- As money: only after every sum of the result was found to be in range ----

function raisedToZero(total: bigint): bigint {
  return total < 0n ? 0n : total;
}

/** The average of the used months, each raised to at least 0 first, rounded to whole øre in the named direction. */
export function averageAmount({ used }: ItemSums, rounding: "down" | "up"): Money {
  const sum = used.reduce((acc, { total }) => acc + raisedToZero(total), 0n);
  const count = BigInt(used.length);
  return money((rounding === "up" ? sum + count - 1n : sum) / count);
}

/** One amount per used month, each raised to at least 0. */
export function monthlyAmounts({ used }: ItemSums): readonly Money[] {
  return used.map(({ total }) => money(raisedToZero(total)));
}

export function recordTotals({ stored }: ItemSums): RecordTotals {
  return {
    months: stored.map(({ month }) => month),
    totals: stored.map(({ total }) => money(total)),
    records: stored.reduce((acc, { records }) => acc + records, 0),
  };
}

/** Every sum that `baselineRest` shows. */
export function restAmounts(rest: RestSums): readonly bigint[] {
  const { transfers, loanPayments, moneyIn, doubtful } = rest;
  return [
    transfers.amount,
    loanPayments.amount,
    ...moneyIn,
    ...doubtful.map(({ amount }) => amount),
  ];
}

export function baselineRest(rest: RestSums): BaselineRest {
  const { transfers, fitsRule, loanPayments, moneyIn, doubtful } = rest;
  return {
    transfers: { records: transfers.records, amount: money(transfers.amount), fitsRule },
    loanPayments: { records: loanPayments.records, amount: money(loanPayments.amount) },
    moneyIn: moneyIn.map(money),
    doubtful: doubtful.map(({ reason, records, amount }) => ({
      reason,
      records,
      amount: money(amount),
    })),
  };
}
