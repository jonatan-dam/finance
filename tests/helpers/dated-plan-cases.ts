// Generators for the T040 property tests (src/loans/schedule-from-config.dated-plan.properties.test.ts,
// criterion D18): the loans, series and dates of K18, with 0–4 dated extras and 0–4 payment holidays that
// config accepts. The series and loan generators repeat those of the approved file
// src/loans/schedule-from-config.rate-changes.properties.test.ts, which may not change (D17), in a shorter
// form. Every value is synthetic. fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type {
  ExtraPaymentConfig,
  IsoDate,
  LoanConfig,
  LoanRate,
  PaymentHolidayConfig,
} from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { Money } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import type { FactIndex, Label } from "../../src/facts/index.js";
import { fact, unknownFact } from "./facts.js";
import type { Json } from "./json.js";
import { bpArb, bpRate, feeArb, m, modeArb, principalArb, termArb } from "./loans.js";
import { formatScaled } from "./money.js";
import { OPTION_PAIRS } from "./planned.js";
import { indexOf } from "./schedule-from-config.js";
import { addDays, LOAN_S, plannedPayment } from "./schedule-input.js";

const PREFIX = "example.loan_rate";
const FIRST_DAY = "2000-01-01";
const DAY_COUNT = 22_280; // FIRST_DAY + DAY_COUNT days is 2060-12-31
/** 24 months, in days (D18: dates from 24 months before asOf to 24 months after the term). */
const MARGIN_DAYS = 730;
/** The longest holiday, 8 months, in days (D18). */
const MAX_HOLIDAY_DAYS = 243;

const dayArb = fc.integer({ min: 0, max: DAY_COUNT });
const dateArb: fc.Arbitrary<IsoDate> = fc.oneof(
  dayArb.map((n) => addDays(FIRST_DAY, n)),
  fc.constantFrom("2028-02-29", "2030-01-01", "2030-12-31"),
);

// ---- Series of K18: 1–6 periods with gaps, unknown and negative periods, now and then a wrong unit ----

type Series = { readonly from: readonly IsoDate[]; readonly index: FactIndex };

const periodArb = fc.record({
  length: fc.oneof(
    { weight: 3, arbitrary: fc.integer({ min: 1, max: 120 }) },
    { weight: 1, arbitrary: fc.integer({ min: 1, max: 6000 }) },
  ),
  gap: fc.oneof(
    { weight: 3, arbitrary: fc.constant(0) },
    { weight: 1, arbitrary: fc.integer({ min: 1, max: 200 }) },
  ),
  kind: fc.oneof(
    { weight: 8, arbitrary: fc.constant("rate" as const) },
    { weight: 1, arbitrary: fc.constant("unknown" as const) },
    { weight: 1, arbitrary: fc.constant("negative" as const) },
  ),
  bp: bpArb,
  label: fc.constantFrom<Exclude<Label, "?">>("V", "L", "U"),
});

const seriesArb: fc.Arbitrary<Series> = fc
  .record({
    start: dayArb,
    shapes: fc.array(periodArb, { minLength: 1, maxLength: 6 }),
    unit: fc.oneof(
      { weight: 20, arbitrary: fc.constant("percent_per_year") },
      { weight: 1, arbitrary: fc.constant("percent") },
    ),
    lastOpen: fc.boolean(),
  })
  .map(({ start, shapes, unit, lastOpen }) => {
    const from: IsoDate[] = [];
    const facts: Json[] = [];
    let day = start;
    shapes.forEach((s, i) => {
      if (day > DAY_COUNT) return;
      const end = Math.min(day + s.length - 1, DAY_COUNT);
      const last = i === shapes.length - 1 || end + 1 + s.gap > DAY_COUNT;
      const dates = {
        applies_from: addDays(FIRST_DAY, day),
        applies_to: last && lastOpen ? null : addDays(FIRST_DAY, end),
      };
      const id = `${PREFIX}.p${String(i + 1)}`;
      const value =
        s.kind === "negative"
          ? `-${formatScaled(BigInt(Math.max(1, s.bp)), 2)}`
          : formatScaled(BigInt(s.bp), 2);
      facts.push(
        s.kind === "unknown"
          ? { ...unknownFact(id, unit), ...dates }
          : fact(id, { value, unit, label: s.label, ...dates }),
      );
      from.push(dates.applies_from);
      day = end + 1 + s.gap;
    });
    return { from, index: indexOf(facts) };
  });

/** Mostly the first days of a period, so that the rate resolves and later rows meet later periods. */
function asOfArb(series: Series): fc.Arbitrary<IsoDate> {
  return fc.oneof(
    { weight: 1, arbitrary: dateArb },
    {
      weight: 4,
      arbitrary: fc
        .tuple(fc.constantFrom(...series.from), fc.integer({ min: -1, max: 20 }))
        .map(([d, n]) => addDays(d, n)),
    },
  );
}

// ---- Loans of K18 (the ranges of M14) ----

const paymentDayArb = fc.oneof(fc.integer({ min: 1, max: 31 }), fc.constantFrom(28, 29, 30, 31));

/** A loan that gives `term`: serial with or without monthly_payment_ore, or an annuity without it. */
function termLoanArb(asOf: IsoDate): fc.Arbitrary<LoanConfig> {
  return fc
    .record({
      form: fc.constantFrom("serial", "serial with payment", "annuity"),
      start_date: fc.oneof(
        { weight: 1, arbitrary: dateArb },
        {
          weight: 4,
          arbitrary: fc.integer({ min: -3000, max: 400 }).map((n) => addDays(asOf, n)),
        },
      ),
      payment_day: paymentDayArb,
      term_months: termArb,
      fee: feeArb,
      interest_rounding: modeArb,
      max_schedule_rows: fc.integer({ min: 1, max: 1200 }),
    })
    .map(({ form, fee, ...rest }) => ({
      ...LOAN_S,
      ...rest,
      amortisation: form === "annuity" ? "annuity" : "serial",
      fees_per_payment_ore: m(fee),
      ...(form === "serial with payment" ? { monthly_payment_ore: m(250_000) } : {}),
    }));
}

/**
 * An annuity with monthly_payment_ore, with or without the term set: it gives `payment`. The payment is
 * any amount, or one near balance ÷ 2…60, so that schedules of several rows are common.
 */
function paymentLoanArb(asOf: IsoDate, balance: number): fc.Arbitrary<LoanConfig> {
  const paymentArb = fc.oneof(
    fc.integer({ min: 1, max: 1_000_000_000 }),
    fc.integer({ min: 2, max: 60 }).map((n) => Math.floor(balance / n) + 1),
  );
  return fc.tuple(termLoanArb(asOf), paymentArb, fc.boolean()).map(([loan, payment, withTerm]) => {
    const { principal_ore, term_months, start_date, ...rest } = loan;
    return {
      ...rest,
      amortisation: "annuity",
      monthly_payment_ore: m(payment),
      ...(withTerm ? { principal_ore: principal_ore ?? m(1), term_months, start_date } : {}),
    };
  });
}

/** Both rate sources: the generated series (mostly), a prefix with no series, or a config rate. */
const loanRateArb: fc.Arbitrary<LoanRate> = fc.oneof(
  { weight: 10, arbitrary: fc.constant<LoanRate>({ source: "fact", fact_prefix: PREFIX }) },
  {
    weight: 1,
    arbitrary: fc.constant<LoanRate>({ source: "fact", fact_prefix: "example.missing" }),
  },
  { weight: 9, arbitrary: bpArb.map((bp): LoanRate => ({ source: "config", value: bpRate(bp) })) },
);

// ---- Dated entries (D18) ----

/**
 * A date from 24 months before `asOf` to 24 months after the last payment day of the term (after `asOf`
 * for the `payment` form, or when the term ended before it). A quarter of the dates are within 24 months
 * of `asOf`; half lie on, the day before or the day after a payment day, mostly in the year after `asOf`.
 */
function entryDateArb(loan: LoanConfig, asOf: IsoDate): fc.Arbitrary<IsoDate> {
  const low = addDays(asOf, -MARGIN_DAYS);
  const isPayment = loan.amortisation === "annuity" && loan.monthly_payment_ore !== undefined;
  const lastDay =
    isPayment || loan.start_date === undefined || loan.term_months === undefined
      ? asOf
      : plannedPayment(loan.start_date, loan.payment_day, loan.term_months - 1);
  const high = addDays(lastDay > asOf ? lastDay : asOf, MARGIN_DAYS);
  const days = (Date.parse(high) - Date.parse(low)) / 86_400_000;
  return fc.oneof(
    fc.integer({ min: 0, max: days }).map((n) => addDays(low, n)),
    fc.integer({ min: 0, max: 2 * MARGIN_DAYS }).map((n) => addDays(low, n)),
    fc
      .tuple(fc.integer({ min: 1, max: 46 }), fc.integer({ min: -1, max: 1 }))
      .map(([n, shift]) => addDays(plannedPayment(low, loan.payment_day, n), shift)),
    fc
      .tuple(fc.integer({ min: 0, max: 11 }), fc.integer({ min: -1, max: 1 }))
      .map(([n, shift]) => addDays(plannedPayment(asOf, loan.payment_day, n), shift)),
  );
}

/** 0–4 extras in strictly increasing date order, amounts 1 to 2 × balance + 1. */
function extrasArb(
  date: fc.Arbitrary<IsoDate>,
  balance: number,
): fc.Arbitrary<ExtraPaymentConfig[]> {
  const amount = fc.oneof(
    { weight: 1, arbitrary: fc.integer({ min: 1, max: 2 * balance + 1 }) },
    { weight: 4, arbitrary: fc.integer({ min: 1, max: Math.floor(balance / 10) + 1 }) },
  );
  return fc
    .uniqueArray(fc.record({ date, amount }), { maxLength: 4, selector: (e) => e.date })
    .map((list) =>
      [...list]
        .sort((a, b) => (a.date < b.date ? -1 : 1))
        .map((e) => ({ date: e.date, amount_ore: m(e.amount) })),
    );
}

/** 0–4 holidays of 1 day to 8 months, both kinds, in date order; one that overlaps the one before is left out. */
function holidaysArb(date: fc.Arbitrary<IsoDate>): fc.Arbitrary<PaymentHolidayConfig[]> {
  const entry = fc.record({
    from: date,
    days: fc.oneof(fc.integer({ min: 1, max: MAX_HOLIDAY_DAYS }), fc.integer({ min: 1, max: 31 })),
    kind: fc.constantFrom<PaymentHolidayConfig["kind"]>("principal", "full"),
  });
  return fc.uniqueArray(entry, { maxLength: 4, selector: (h) => h.from }).map((list) => {
    const holidays: PaymentHolidayConfig[] = [];
    for (const h of [...list].sort((a, b) => (a.from < b.from ? -1 : 1))) {
      const previous = holidays[holidays.length - 1];
      if (previous !== undefined && h.from <= previous.to) continue;
      holidays.push({ from: h.from, to: addDays(h.from, h.days - 1), kind: h.kind });
    }
    return holidays;
  });
}

// ---- Cases ----

/** One call of loanScheduleFromConfig. */
export type DatedCase = {
  readonly loan: LoanConfig;
  readonly balance: Money;
  readonly asOf: IsoDate;
  readonly facts: FactIndex;
};

/** Adds dated entries and one of the four option pairs to `loan`. */
function withEntriesArb(
  loan: LoanConfig,
  balance: number,
  asOf: IsoDate,
): fc.Arbitrary<LoanConfig> {
  const date = entryDateArb(loan, asOf);
  return fc
    .tuple(extrasArb(date, balance), holidaysArb(date), fc.constantFrom(...OPTION_PAIRS))
    .map(([extra_payments, payment_holidays, [after_extra_payment, after_payment_holiday]]) => ({
      ...loan,
      extra_payments,
      payment_holidays,
      after_extra_payment,
      after_payment_holiday,
    }));
}

/** A balance 0–10¹⁰ øre (M14), mostly large enough for a schedule of many rows. */
const validBalanceArb = fc.oneof(principalArb, fc.integer({ min: 100_000, max: 10_000_000_000 }));

/** The cases of D18. The balance is 0–10¹⁰ øre (M14), now and then an invalid one (−1, or 1.5 cast to Money). */
export const datedCaseArb: fc.Arbitrary<DatedCase> = seriesArb.chain((series) =>
  fc.tuple(asOfArb(series), validBalanceArb).chain(([asOf, valid]) =>
    fc
      .tuple(fc.oneof(termLoanArb(asOf), paymentLoanArb(asOf, valid)), loanRateArb)
      .chain(([loan, rate]) =>
        fc.record({
          loan: withEntriesArb({ ...loan, rate }, valid, asOf),
          balance: fc.oneof(
            { weight: 20, arbitrary: fc.constant(m(valid)) },
            { weight: 1, arbitrary: fc.constantFrom(m(-1), 1.5 as Money) },
          ),
          asOf: fc.constant(asOf),
          facts: fc.constant(series.index),
        }),
      ),
  ),
);

/** A loan with a term of any kind, with dated entries, and an `asOf` (remaining months). */
export const datedTermLoanArb: fc.Arbitrary<{ readonly loan: LoanConfig; readonly asOf: IsoDate }> =
  dateArb.chain((asOf) =>
    termLoanArb(asOf).chain((loan) =>
      fc.record({ loan: withEntriesArb(loan, 1_000_000, asOf), asOf: fc.constant(asOf) }),
    ),
  );

/**
 * The cases of the rolling-forward invariant: a serial loan with a config rate, "keep-term" and "extend",
 * a term that has not ended, and room for the rows that holidays add.
 */
export const rollingCaseArb: fc.Arbitrary<Omit<DatedCase, "facts">> = fc
  .tuple(dateArb, principalArb, fc.integer({ min: 2, max: 120 }), bpArb)
  .chain(([asOf, balance, term_months, bp]) =>
    fc
      .tuple(
        termLoanArb(asOf),
        fc.integer({ min: -(term_months - 1) * 28, max: 400 }).map((n) => addDays(asOf, n)),
      )
      .chain(([loan, start_date]) =>
        withEntriesArb(
          {
            ...loan,
            amortisation: "serial",
            rate: { source: "config", value: bpRate(bp) },
            term_months,
            start_date,
            max_schedule_rows: 1200,
          },
          balance,
          asOf,
        ).map((dated) => ({
          loan: {
            ...dated,
            after_extra_payment: "keep-term" as const,
            after_payment_holiday: "extend" as const,
          },
          balance: m(balance),
          asOf,
        })),
      ),
  );
