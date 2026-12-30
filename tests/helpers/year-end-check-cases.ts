// Generators and reference functions for the property tests of the year-end check
// (src/loans/year-end-check.properties.test.ts, T165, criterion YC12): the loans, records and balances of
// LP12 as one group of 1 to 3 loans, with a year before, in or after the records and two figures. Half of the
// loans are paid regularly in the year or were paid off before it, so that whole groups have an estimate. The
// reference lists payment days and counts calendar days (tests/helpers/payment-detection.ts); it is a test
// oracle, not the implementation. Every value is synthetic. fast-check runs with the fixed seed of
// tests/helpers/money.ts.
import * as fc from "fast-check";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { IsoDate, LoanConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import type { FactIndex } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import { allFacts } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type {
  LoanBalance,
  LoanDays,
  LoanPayment,
  LoanPaymentDivision,
  LoanYearFigures,
  LoanYearGap,
  LoanYearInput,
} from "../../src/loans/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import {
  divideLoanPayments,
  findLoanPayments,
  missingLoanPayments,
  totalLoanPayments,
} from "../../src/loans/index.js";
import type { Json } from "./json.js";
import { m } from "./loans.js";
import { bal, deepFreeze } from "./monthly-balances.js";
import { firstPlannedDay, paid, plannedDaysNear, referenceDueDay } from "./payment-detection.js";
import { type DetectedLoan, detectionCaseArb } from "./payment-detection-cases.js";
import { indexOf } from "./schedule-from-config.js";
import { addDays, plannedPayment } from "./schedule-input.js";

const MAX_FIGURE = 1_000_000_000_000;

/** One call of `checkLoanYear`. */
export type YearCase = {
  readonly year: number;
  readonly loans: readonly LoanYearInput[];
  readonly figures: LoanYearFigures;
  readonly facts: FactIndex;
};

// ---- Generators ----

const figureArb = fc
  .oneof(
    { weight: 1, arbitrary: fc.constant(null) },
    { weight: 1, arbitrary: fc.constantFrom(0, 1, MAX_FIGURE) },
    { weight: 2, arbitrary: fc.integer({ min: 0, max: MAX_FIGURE }) },
  )
  .map((n) => (n === null ? null : m(n)));

/** The loans with a rate series of their own each, so that one index holds the facts of the whole group. */
function oneIndex(loans: readonly DetectedLoan[]): { loans: DetectedLoan[]; facts: FactIndex } {
  const all: Json[] = [];
  const own = loans.map((d, i): DetectedLoan => {
    const { rate } = d.loan;
    if (rate.source !== "fact") return d;
    const prefix = `example.group_rate_${String(i + 1)}`;
    for (const f of allFacts(d.facts))
      if (f.id.startsWith(`${rate.fact_prefix}.`))
        all.push({ ...f, id: f.id.replace(rate.fact_prefix, prefix) });
    return { ...d, loan: { ...d.loan, rate: { ...rate, fact_prefix: prefix } } };
  });
  return { loans: own, facts: indexOf(all) };
}

/** Which days the records of a loan cover: the range of the LP12 case, a wide one, or none. */
const coverArb = fc.oneof(
  { weight: 4, arbitrary: fc.constant("wide" as const) },
  { weight: 2, arbitrary: fc.constant("case" as const) },
  { weight: 1, arbitrary: fc.constant("none" as const) },
);
const knownArb = fc.oneof(
  { weight: 10, arbitrary: fc.constant("read" as const) },
  { weight: 1, arbitrary: fc.constantFrom("not-imported" as const, "not-readable" as const) },
);

/** Every record and balance is inside these days, with all the days that a year of them needs. */
const WIDE: LoanDays = { from: "1990-01-01", to: "2080-12-31" };

export const yearOf = (day: IsoDate): number => Number(day.slice(0, 4));

/** The balances of one loan and the payments and returns on it. */
type Entered = {
  readonly balances: readonly LoanBalance[];
  readonly payments: readonly LoanPayment[];
};

/** The most planned payment days after the first balance of a loan that is paid regularly. */
const MAX_PLANNED = 26;

/**
 * A loan that is paid regularly: a balance up to four months before 10 January of the year, a payment near
 * most of the planned payment days after it, into the next year, and mostly a balance on 31 December.
 */
function regularArb(loan: LoanConfig, year: number): fc.Arbitrary<Entered> {
  return fc
    .record({
      before: fc.integer({ min: 0, max: 120 }),
      balance: fc.integer({ min: 100_000, max: 1_000_000_000 }),
      parts: fc.integer({ min: 12, max: 120 }),
      months: fc.integer({ min: 1, max: MAX_PLANNED }),
      each: fc.array(
        fc.record({
          isPaid: fc.integer({ min: 0, max: 40 }).map((n) => n > 0),
          shift: fc.integer({ min: -5, max: 12 }),
        }),
        { minLength: MAX_PLANNED, maxLength: MAX_PLANNED },
      ),
      yearEnd: fc.option(fc.integer({ min: 0, max: 1_000_000_000 }), { freq: 4, nil: null }),
    })
    .map(({ before, balance, parts, months, each, yearEnd }) => {
      const start = addDays(`${String(year)}-01-10`, -before);
      const balances = [bal(start, balance, loan)];
      if (yearEnd !== null) balances.push(bal(yearDays(year).to, yearEnd, loan));
      const amount = Math.floor(balance / parts) + Math.floor(balance / 50) + 1;
      const payments = each.slice(0, months).flatMap(({ isPaid, shift }, n) => {
        const planned = plannedPayment(addDays(start, 1), loan.payment_day, n);
        const hasStarted = planned >= (firstPlannedDay(loan) ?? "");
        return isPaid && hasStarted ? [paid(loan, addDays(planned, shift), amount)] : [];
      });
      return { balances, payments: payments.sort((a, b) => (a.day < b.day ? -1 : 1)) };
    });
}

/** The records and balances of LP12 as they are (half), a loan that is paid regularly, or one that was paid off. */
function enteredArb(
  { loan, balances }: DetectedLoan,
  found: readonly LoanPayment[],
  year: number,
): fc.Arbitrary<Entered> {
  const payments = found.filter((p) => p.loanId === loan.id);
  const paidOff = [bal(yearDays(year - 1).to, 0, loan)];
  return fc.oneof(
    { weight: 4, arbitrary: fc.constant({ balances, payments }) },
    { weight: 3, arbitrary: regularArb(loan, year) },
    { weight: 1, arbitrary: fc.constant({ balances: paidOff, payments: [] }) },
  );
}

/** The cases of YC12. Every argument but the index is frozen, so a function that changes one throws. */
export const yearCaseArb: fc.Arbitrary<YearCase> = detectionCaseArb.chain((c) => {
  const { loans, facts } = oneIndex(c.loans);
  const { payments: found, unclear } = findLoanPayments(
    loans.map(({ loan }) => loan),
    c.records,
  );
  const years = [
    ...[...found, ...unclear].map(({ day }) => yearOf(day)),
    ...loans.map(({ around }) => yearOf(around)),
  ];
  const inputArb = (d: DetectedLoan, year: number): fc.Arbitrary<LoanYearInput> =>
    fc
      .record({ entered: enteredArb(d, found, year), cover: coverArb, known: knownArb })
      .map(({ entered: { balances, payments }, cover, known }) => {
        const { loan } = d;
        if (known !== "read")
          return { loan, balances, payments: { kind: "unknown", reason: known } };
        const divisions = divideLoanPayments(loan, balances, payments, facts);
        const days = cover === "wide" ? WIDE : cover === "case" ? c.days : null;
        return { loan, balances, payments: { kind: "read", divisions, unclear, days } };
      });
  return fc
    .tuple(fc.constantFrom(...years), fc.constantFrom(0, 0, 0, 0, -1, 1, 5))
    .chain(([near, by]) =>
      fc.record({
        year: fc.constant(near + by),
        loans: fc.tuple(...loans.map((d) => inputArb(d, near + by))),
        figures: fc.record({ debt: figureArb, interest: figureArb }),
        facts: fc.constant(facts),
      }),
    )
    .map((yearCase) => {
      deepFreeze([yearCase.loans, yearCase.figures]);
      return yearCase;
    });
});

/** The payments and returns of `input`; none when they are unknown. */
export const paymentsIn = ({ payments }: LoanYearInput): readonly LoanPayment[] =>
  payments.kind === "read" ? payments.divisions.map((d) => d.payment) : [];

/** `input` with other balances, and with the divisions that belong to them. */
export function withBalances(
  input: LoanYearInput,
  balances: readonly LoanBalance[],
  facts: FactIndex,
): LoanYearInput {
  const { loan, payments } = input;
  if (payments.kind === "unknown") return { ...input, balances };
  const divisions = divideLoanPayments(loan, balances, paymentsIn(input), facts);
  return { ...input, balances, payments: { ...payments, divisions } };
}

// ---- Reference ----

export const yearDays = (year: number): LoanDays => ({
  from: `${String(year)}-01-01`,
  to: `${String(year)}-12-31`,
});

/** The `estimated` divisions of `loan` that are dated in the year. */
export function estimatedIn(
  loan: LoanConfig,
  divisions: readonly LoanPaymentDivision[],
  year: number,
): Extract<LoanPaymentDivision, { kind: "estimated" }>[] {
  return divisions
    .filter((d) => d.kind === "estimated")
    .filter(({ payment: { loanId, day } }) => loanId === loan.id && yearOf(day) === year);
}

/** § Needed payment days: those in the year, and those before it and after the earliest `from.day`. */
export function referenceNeededDays(
  loan: LoanConfig,
  divisions: readonly LoanPaymentDivision[],
  year: number,
): IsoDate[] {
  const { from, to } = yearDays(year);
  const earliest = estimatedIn(loan, divisions, year)
    .map((d) => d.from.day)
    .reduce((a, b) => (a < b ? a : b), to);
  const first = firstPlannedDay(loan) ?? "";
  const start = earliest < from ? earliest : from;
  const months = (year - yearOf(start) + 1) * 12;
  return Array.from({ length: months }, (_, n) =>
    plannedPayment(`${start.slice(0, 4)}-01-01`, loan.payment_day, n),
  ).filter((d) => d >= first && d <= to && (d >= from || d > earliest));
}

/** The needed days: 1 January of this and the next year, and every day whose due day is in `needed`. */
export function referenceNeededRange(
  loan: LoanConfig,
  needed: readonly IsoDate[],
  year: number,
): LoanDays {
  const all = [`${String(year)}-01-01`, `${String(year + 1)}-01-01`];
  const first = firstPlannedDay(loan);
  // Payment days are at most 31 days apart, so no day is more than 16 days from its own.
  for (const due of [needed[0], needed.at(-1)])
    for (let by = -17; due !== undefined && by <= 17; by += 1) {
      const day = addDays(due, by);
      if (due === first && by < 0) continue;
      if (referenceDueDay(loan, day) === due) all.push(day);
    }
  all.sort();
  return { from: all[0] ?? "", to: all.at(-1) ?? "" };
}

/** The gaps of the table in § The interest, in its order. */
export function referenceGaps(input: LoanYearInput, year: number): LoanYearGap[] {
  const { loan, balances, payments } = input;
  if (payments.kind === "unknown") return [];
  const { divisions, unclear, days } = payments;
  const neededDays = referenceNeededDays(loan, divisions, year);
  const needed = referenceNeededRange(loan, neededDays, year);
  const totals = totalLoanPayments(loan, divisions, unclear, yearDays(year));
  const own = paymentsIn(input);
  const missing =
    days === null
      ? []
      : missingLoanPayments(loan, balances, own, days).filter((d) => neededDays.includes(d));
  const covered = days !== null && days.from <= needed.from && needed.to <= days.to;
  const gaps: (LoanYearGap | false)[] = [
    !covered && { kind: "not-covered", days, needed },
    missing.length > 0 && { kind: "missing", days: missing },
    totals.unclear > 0 && { kind: "unclear", records: totals.unclear },
    totals.undivided > 0 && { kind: "undivided", amount: totals.undivided },
    totals.returned > 0 && { kind: "returned", amount: totals.returned },
  ];
  return gaps.filter((gap) => gap !== false);
}

/** True when `day` is a planned payment day of `loan`. */
export const isPlannedDay = (loan: LoanConfig, day: IsoDate): boolean =>
  day >= (firstPlannedDay(loan) ?? "") && plannedDaysNear(loan, day).includes(day);
