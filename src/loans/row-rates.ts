// Row rates of a configured loan (SPEC.md § Rate changes within a schedule, Row rate rules, T035).
// Internal: not exported from index.ts. Instead of one lookup per row, the series' period boundaries
// are mapped to row numbers (SPEC § Lookups). Between two such candidate rows every rate date is
// covered by the same facts, so each lookup gives the same result as the per-row rule. The work grows
// with the size of the series, never with `max_schedule_rows` (K15). Pure: no clock, no file read.
import type { LoanConfig } from "../config/index.js";
import type { IsoDate } from "../core/index.js";
import { rateEquals, rateSign } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import { allFacts, asRate, factOn } from "../facts/index.js";
import type { Day } from "./schedule-input.js";
import {
  compareDays,
  formatDay,
  nextDay,
  parseDay,
  rowOneMonth,
  rowPaymentDay,
} from "./schedule-input.js";
import type { CarriedRate, RateChange, RateStep, ResolvedRate, ScheduleInput } from "./types.js";

/** The only fact unit that counts as a yearly loan rate (Rate rules, as in T034). */
const YEARLY_RATE_UNIT = "percent_per_year";
/** The last year an ISO date string can hold; a later rate date is `no-period` (plan, step 5). */
const LAST_ISO_YEAR = 9999;
/** The first day after the last ISO date: a boundary, so rows from there on are `no-period`. */
const AFTER_LAST_ISO_DAY: Day = { year: LAST_ISO_YEAR + 1, month: 1, day: 1 };
/** Row 1 has the rate on `asOf`; looked-up rows start at row 2 (SPEC § Row rate rules). */
const FIRST_LOOKUP_ROW = 2;
/** Months per year, to turn a day into a month index (calendar, not a rate). */
const MONTHS_PER_YEAR = 12;

/** The rate of one row and why it was carried (null when found). */
export type RowRate = { readonly rate: ResolvedRate; readonly carried: CarriedRate | null };

/** A candidate row (≥ 2) with its rate. Rows between two candidates have the earlier one's rate. */
export type CandidateRow = { readonly row: number } & RowRate;

/**
 * The candidate rows of a loan with their rates, in increasing row order, up to `cap` rows. A config
 * rate gives none. The series is known to exist (Composition step 2), so `factOn` does not throw.
 */
export function rowRatesFromSeries(
  loan: LoanConfig,
  input: ScheduleInput,
  asOf: IsoDate,
  facts: FactIndex,
  row1Rate: ResolvedRate,
  cap: number,
): CandidateRow[] {
  if (loan.rate.source === "config") return [];
  const asOfDay = parseDay(asOf);
  if (asOfDay === null) return [];
  const prefix = loan.rate.fact_prefix;
  const rowOne = rowOneMonth(loan, input.kind, asOfDay);
  const rateDate = (k: number): Day => nextDay(rowPaymentDay(rowOne, loan.payment_day, k - 1));

  /** The smallest row k ≥ 2 whose rate date is on or after `d`. */
  const rowOf = (d: Day): number => {
    const dMonth = d.year * MONTHS_PER_YEAR + d.month;
    // Row k's rate date follows the payment day of month rowOne + k − 2. Start at the month before d's
    // (whose rate date is at most d's month's first day); at most two steps forward.
    let k = Math.max(FIRST_LOOKUP_ROW, dMonth - 1 - rowOne + FIRST_LOOKUP_ROW);
    while (compareDays(rateDate(k), d) < 0) k += 1;
    return k;
  };

  const boundaries: Day[] = [AFTER_LAST_ISO_DAY];
  const head = `${prefix}.`;
  for (const f of allFacts(facts)) {
    // The same series filter as facts `factOn`.
    if (f.applies_from === null || !f.id.startsWith(head) || f.id.slice(head.length).includes("."))
      continue;
    const from = parseDay(f.applies_from);
    if (from !== null) boundaries.push(from);
    const to = f.applies_to === null ? null : parseDay(f.applies_to);
    if (to !== null) boundaries.push(nextDay(to));
  }

  const rows = new Set<number>([FIRST_LOOKUP_ROW]);
  for (const d of boundaries) rows.add(rowOf(d));
  const candidates = [...rows].filter((k) => k <= cap).sort((a, b) => a - b);

  const result: CandidateRow[] = [];
  let previous = row1Rate;
  for (const k of candidates) {
    const found = lookupRowRate(facts, prefix, rateDate(k), previous);
    result.push({ row: k, ...found });
    previous = found.rate;
  }
  return result;
}

/** One row of the lookup table: a covering period, then "unknown", then the unit, then the sign. */
function lookupRowRate(
  facts: FactIndex,
  prefix: string,
  date: Day,
  previous: ResolvedRate,
): RowRate {
  // factOn compares ISO strings, so a five-digit year would sort wrongly: decide here (plan, step 5).
  if (date.year > LAST_ISO_YEAR) return { rate: previous, carried: { reason: "no-period" } };
  const found = factOn(facts, prefix, formatDay(date));
  if (!found.ok) return { rate: previous, carried: { reason: "no-period" } };
  const fact = found.value;
  // asRate reports an unknown value before a wrong unit, which is the SPEC's order.
  const value = asRate(fact);
  if (!value.ok) return { rate: previous, carried: { reason: value.error.kind, factId: fact.id } };
  if (fact.unit !== YEARLY_RATE_UNIT)
    return { rate: previous, carried: { reason: "unit-mismatch", factId: fact.id } };
  if (rateSign(value.value) < 0)
    return { rate: previous, carried: { reason: "negative-value", factId: fact.id } };
  return {
    rate: { source: "fact", annualRate: value.value, factId: fact.id, label: fact.label },
    carried: null,
  };
}

/** Composition step 4: a change at each candidate whose value differs from the row before (row 1 first). */
export function changesOf(
  row1Rate: ResolvedRate,
  candidates: readonly CandidateRow[],
): RateChange[] {
  const changes: RateChange[] = [];
  let previous = row1Rate.annualRate;
  for (const c of candidates) {
    if (!rateEquals(c.rate.annualRate, previous))
      changes.push({ fromRow: c.row, annualRate: c.rate.annualRate });
    previous = c.rate.annualRate;
  }
  return changes;
}

function sameRate(a: ResolvedRate, b: ResolvedRate): boolean {
  if (a.source === "config" || b.source === "config")
    return a.source === b.source && rateEquals(a.annualRate, b.annualRate);
  // Two rates from the same fact are built from the same string (task Decisions, implement phase).
  return a.factId === b.factId && a.label === b.label && rateEquals(a.annualRate, b.annualRate);
}

function sameCarried(a: CarriedRate | null, b: CarriedRate | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.reason !== b.reason) return false;
  return a.reason === "no-period" || b.reason === "no-period" || a.factId === b.factId;
}

/** `rateSteps`: step 1, then a step at each candidate row ≤ `rowCount` that differs from the row before. */
export function stepsOf(
  row1Rate: ResolvedRate,
  candidates: readonly CandidateRow[],
  rowCount: number,
): RateStep[] {
  const steps: RateStep[] = [{ fromRow: 1, rate: row1Rate, carried: null }];
  let previous: RowRate = { rate: row1Rate, carried: null };
  for (const c of candidates) {
    if (c.row > rowCount) break;
    if (!sameRate(c.rate, previous.rate) || !sameCarried(c.carried, previous.carried))
      steps.push({ fromRow: c.row, rate: c.rate, carried: c.carried });
    previous = c;
  }
  return steps;
}
