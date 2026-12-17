// Shared reference functions for the tests of rate changes within a schedule
// (src/loans/*.rate-changes*.test.ts and the amended composeReference, T035). They follow
// src/loans/SPEC.md § Rate changes within a schedule directly and are test oracles, not the
// implementation: the schedule reference rebuilds every row with exact bigint interest, and the row-rate
// reference calls facts `factOn` once for every row's rate date. Index FY and loans G and A are in
// tests/helpers/index-fy.ts. Every value is invented.
import { isDeepStrictEqual } from "node:util";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { IsoDate, LoanConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { RoundingMode } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { allocate, rateEquals, rateSign } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import type { FactIndex } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import { asRate, factOn } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type {
  Amortisation,
  CarriedRate,
  RateChange,
  RateStep,
  ResolvedRate,
  ScheduleInput,
  ScheduleRow,
} from "../../src/loans/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import { amortisationSchedule } from "../../src/loans/index.js";
import { bpRate, m, referenceInterest, row } from "./loans.js";
import { addDays, plannedPayment } from "./schedule-input.js";

// ---- Rate-change schedule reference (SPEC § Rate-change rules), rates in basis points ----

/** A change written in basis points: `{ fromRow: 2, bp: 1200 }` is 12 % from row 2. */
export type BpChange = { readonly fromRow: number; readonly bp: number };

/** The RateChange list of BpChanges. */
export function toChanges(changes: readonly BpChange[]): RateChange[] {
  return changes.map((c) => ({ fromRow: c.fromRow, annualRate: bpRate(c.bp) }));
}

/** The rate of row i: that of the last change with fromRow ≤ i, else the base rate. */
export function bpOfRow(base: number, changes: readonly BpChange[], i: number): number {
  let bp = base;
  for (const c of changes) if (c.fromRow <= i) bp = c.bp;
  return bp;
}

/**
 * The T012 annuity payment for (balance, bp, rows): the payment of row 1 of the approved
 * `amortisationSchedule` (an annuity's first row always pays the full payment, which is at most
 * balance + interest). The SPEC defines the recomputed payment as exactly this T012 payment.
 */
export function referenceAnnuityPayment(
  balance: number,
  bp: number,
  rows: number,
  mode: RoundingMode,
): number {
  const terms = {
    principal: m(balance),
    annualRate: bpRate(bp),
    termMonths: rows,
    amortisation: "annuity",
    feePerPayment: m(0),
  } as const;
  const schedule = amortisationSchedule(terms, { interestRounding: mode, maxRows: rows });
  if (!schedule.ok || schedule.value[0] === undefined)
    throw new Error("reference: no T012 annuity payment");
  return schedule.value[0].payment;
}

/**
 * `amortisationScheduleWithRateChanges` for valid terms (termMonths ≤ maxRows): serial keeps
 * allocate(principal, termMonths); an annuity gets the T012 payment for (opening balance, new rate,
 * remaining rows) at each row whose rate differs from the previous row's.
 */
export function referenceTermWithChanges(
  principal: number,
  bp: number,
  termMonths: number,
  amortisation: Amortisation,
  fee: number,
  changes: readonly BpChange[],
  mode: RoundingMode,
): ScheduleRow[] {
  const rows: ScheduleRow[] = [];
  const parts = amortisation === "serial" ? allocate(m(principal), termMonths) : [];
  let b = principal;
  let payment = 0;
  for (let i = 1; b > 0; i += 1) {
    if (i > termMonths) throw new Error("reference: an annuity with a term ran past its term");
    const rate = bpOfRow(bp, changes, i);
    const interest = referenceInterest(b, rate, mode);
    let principalPart: number;
    if (amortisation === "serial") {
      principalPart = parts[i - 1] ?? 0;
    } else {
      if (i === 1 || rate !== bpOfRow(bp, changes, i - 1))
        payment = referenceAnnuityPayment(b, rate, termMonths - i + 1, mode);
      principalPart = Math.min(payment - interest, b);
    }
    b -= principalPart;
    rows.push(row(i, interest + principalPart, interest, principalPart, fee, b));
  }
  return rows;
}

/**
 * `scheduleFromPaymentWithRateChanges` for valid input: the payment never changes; payment-too-low when
 * a row's interest reaches the payment or more than maxRows rows would be needed. Loops at most maxRows
 * times, so keep maxRows small.
 */
export function referenceFixedPaymentWithChanges(
  balance: number,
  bp: number,
  payment: number,
  fee: number,
  changes: readonly BpChange[],
  mode: RoundingMode,
  maxRows: number,
): ScheduleRow[] | "payment-too-low" {
  const rows: ScheduleRow[] = [];
  let b = balance;
  for (let i = 1; b > 0; i += 1) {
    if (i > maxRows) return "payment-too-low";
    const interest = referenceInterest(b, bpOfRow(bp, changes, i), mode);
    if (payment <= interest) return "payment-too-low";
    const principalPart = Math.min(payment - interest, b);
    b -= principalPart;
    rows.push(row(i, interest + principalPart, interest, principalPart, fee, b));
  }
  return rows;
}

// ---- Row rates of a configured loan (SPEC § Row rate rules), one factOn call per row ----

/** The rate of one row and why it was carried (null when found). */
export type RowRate = { readonly rate: ResolvedRate; readonly carried: CarriedRate | null };

/**
 * Row k's payment day: the k-th planned payment day after `asOf`. For a `term` input the planned days
 * start at the first payment on or after start_date; for a `payment` input every month has one.
 */
export function rowPaymentDay(
  loan: LoanConfig,
  input: ScheduleInput,
  asOf: IsoDate,
  k: number,
): IsoDate {
  const dayAfter = addDays(asOf, 1);
  const start = input.kind === "term" && loan.start_date !== undefined ? loan.start_date : dayAfter;
  return plannedPayment(start > dayAfter ? start : dayAfter, loan.payment_day, k - 1);
}

/** The rates of rows 1…count: row 1 is `row1`; row k ≥ 2 follows the lookup table for its rate date. */
export function referenceRowRates(
  loan: LoanConfig,
  input: ScheduleInput,
  asOf: IsoDate,
  facts: FactIndex,
  row1: ResolvedRate,
  count: number,
): RowRate[] {
  const rates: RowRate[] = [{ rate: row1, carried: null }];
  let previousPaymentDay = rowPaymentDay(loan, input, asOf, 1);
  for (let k = 2; k <= count; k += 1) {
    const previous = rates[k - 2] as RowRate;
    if (loan.rate.source === "config") {
      rates.push({ rate: previous.rate, carried: null });
      continue;
    }
    const rateDate = addDays(previousPaymentDay, 1);
    previousPaymentDay = rowPaymentDay(loan, input, asOf, k);
    rates.push(lookupRowRate(facts, loan.rate.fact_prefix, rateDate, previous.rate));
  }
  return rates;
}

/** One row of the lookup table: a covering period, then "unknown", then the unit, then the sign. */
function lookupRowRate(
  facts: FactIndex,
  prefix: string,
  rateDate: IsoDate,
  previous: ResolvedRate,
): RowRate {
  const found = factOn(facts, prefix, rateDate);
  if (!found.ok) return { rate: previous, carried: { reason: "no-period" } };
  const fact = found.value;
  const value = asRate(fact);
  if (!value.ok) {
    const reason = value.error.kind === "unknown-value" ? "unknown-value" : "unit-mismatch";
    return { rate: previous, carried: { reason, factId: fact.id } };
  }
  if (fact.unit !== "percent_per_year")
    return { rate: previous, carried: { reason: "unit-mismatch", factId: fact.id } };
  if (rateSign(value.value) < 0)
    return { rate: previous, carried: { reason: "negative-value", factId: fact.id } };
  return {
    rate: { source: "fact", annualRate: value.value, factId: fact.id, label: fact.label },
    carried: null,
  };
}

/** Composition step 4: a change at every row k ≥ 2 whose annualRate is not rateEquals to row k − 1's. */
export function changesOf(rates: readonly RowRate[]): RateChange[] {
  const changes: RateChange[] = [];
  rates.forEach((r, i) => {
    const previous = rates[i - 1];
    if (previous !== undefined && !rateEquals(r.rate.annualRate, previous.rate.annualRate))
      changes.push({ fromRow: i + 1, annualRate: r.rate.annualRate });
  });
  return changes;
}

/** `rateSteps` of the rows built: step 1, then a step wherever rate or carried is not deep-equal to the row before. */
export function stepsOf(rates: readonly RowRate[], rowCount: number): RateStep[] {
  const steps: RateStep[] = [];
  rates.slice(0, Math.max(1, rowCount)).forEach((r, i) => {
    const previous = rates[i - 1];
    if (
      previous === undefined ||
      !isDeepStrictEqual(r.rate, previous.rate) ||
      !isDeepStrictEqual(r.carried, previous.carried)
    )
      steps.push({ fromRow: i + 1, rate: r.rate, carried: r.carried });
  });
  return steps;
}
