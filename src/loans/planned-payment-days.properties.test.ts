// T212 loans: property tests of loanPaymentDays (src/loans/SPEC.md § Invariants › Planned payment days;
// acceptance criterion DL6). The cases are in tests/helpers/planned-payment-days.ts, with frozen arguments.
// Each property counts the cases that it is about. Every value is synthetic. fast-check runs with the fixed
// seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import { loanPaymentDays } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  LAST_DAY,
  movedDay,
  paymentDaysCaseArb,
  range,
  referencePaymentDays,
  termStart,
  wholeMonthsOf,
} from "../../tests/helpers/planned-payment-days.js";

const PROPERTY_TIMEOUT_MS = 60_000;

/** Every counted kind of case was there at least 10 times. */
function expectCounts(counts: Readonly<Record<string, number>>): void {
  for (const [what, n] of Object.entries(counts)) expect(n, what).toBeGreaterThanOrEqual(10);
}

/** The month `YYYY-MM` of the first payment of a term that starts on `start`; null when it does not exist. */
function firstPaymentMonth(loan: LoanConfig, start: IsoDate): string | null {
  const [first] = referencePaymentDays(loan, range(start, movedDay(start, 62)));
  return first?.slice(0, 7) ?? null;
}

describe("DL6 loanPaymentDays over generated loans and ranges", () => {
  it("the days rise strictly and lie in the range", { timeout: PROPERTY_TIMEOUT_MS }, () => {
    const counts = { "no day": 0, "one day": 0, "more days": 0, "a range of one day": 0 };
    fc.assert(
      fc.property(paymentDaysCaseArb, ({ loan, days }) => {
        const result = loanPaymentDays(loan, days);
        result.forEach((day, i) => {
          expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
          expect(days.from <= day && day <= days.to, day).toBe(true);
          expect(day > (result[i - 1] ?? ""), day).toBe(true);
        });
        counts[result.length === 0 ? "no day" : result.length === 1 ? "one day" : "more days"] += 1;
        if (days.from === days.to) counts["a range of one day"] += 1;
      }),
    );
    expectCounts(counts);
  });

  it("each calendar month wholly in the range has exactly one day; for a term from the first payment on", {
    timeout: PROPERTY_TIMEOUT_MS,
  }, () => {
    const counts = { payment: 0, "before the first": 0, "the first": 0, "after the first": 0 };
    fc.assert(
      fc.property(paymentDaysCaseArb, ({ loan, days }) => {
        const result = loanPaymentDays(loan, days);
        const start = termStart(loan);
        const first = start === null ? null : firstPaymentMonth(loan, start);
        for (const { name } of wholeMonthsOf(days)) {
          const before = start !== null && (first === null || name < first);
          const inMonth = result.filter((day) => day.startsWith(name));
          expect(inMonth, name).toHaveLength(before ? 0 : 1);
          if (start === null) counts.payment += 1;
          else if (before) counts["before the first"] += 1;
          else counts[name === first ? "the first" : "after the first"] += 1;
        }
      }),
    );
    expectCounts(counts);
  });

  it("each day is the payment_day or the last day of its month, and none is left out at either end", {
    timeout: PROPERTY_TIMEOUT_MS,
  }, () => {
    const counts = {
      "a short month": 0,
      "on the first day of the range": 0,
      "on the last day of the range": 0,
      "a range to the end of the calendar": 0,
    };
    fc.assert(
      fc.property(paymentDaysCaseArb, ({ loan, days }) => {
        const result = loanPaymentDays(loan, days);
        expect(result).toStrictEqual(referencePaymentDays(loan, days));
        if (result.some((day) => Number(day.slice(8)) < loan.payment_day))
          counts["a short month"] += 1;
        if (result[0] === days.from) counts["on the first day of the range"] += 1;
        if (result.at(-1) === days.to) counts["on the last day of the range"] += 1;
        if (result.length > 0 && days.to === LAST_DAY)
          counts["a range to the end of the calendar"] += 1;
      }),
      { numRuns: 1000 },
    );
    expectCounts(counts);
  });

  it("the result for a range is that for its two parts joined", {
    timeout: PROPERTY_TIMEOUT_MS,
  }, () => {
    const counts = { "days in both parts": 0, "days in one part": 0 };
    fc.assert(
      fc.property(paymentDaysCaseArb, ({ loan, days, cut }) => {
        if (cut === null) return;
        const left = loanPaymentDays(loan, range(days.from, cut));
        const right = loanPaymentDays(loan, range(movedDay(cut, 1), days.to));
        expect([...left, ...right]).toStrictEqual(loanPaymentDays(loan, days));
        if (left.length > 0 && right.length > 0) counts["days in both parts"] += 1;
        else if (left.length + right.length > 0) counts["days in one part"] += 1;
      }),
    );
    expectCounts(counts);
  });

  it("a second call with the same frozen arguments gives the same days, and no argument is changed", {
    timeout: PROPERTY_TIMEOUT_MS,
  }, () => {
    const counts = { "with days": 0, "with a holiday": 0 };
    fc.assert(
      fc.property(paymentDaysCaseArb, ({ loan, days }) => {
        expect([loan, loan.payment_holidays, days].every(Object.isFrozen)).toBe(true);
        // A structured clone has no Rate, so toEqual compares the arguments: it skips the class.
        const before = structuredClone({ loan, days });
        const first = [...loanPaymentDays(loan, days)];
        expect(loanPaymentDays(loan, days)).toStrictEqual(first);
        expect({ loan, days }).toEqual(before);
        if (first.length > 0) counts["with days"] += 1;
        if (loan.payment_holidays.length > 0) counts["with a holiday"] += 1;
      }),
    );
    expectCounts(counts);
  });
});
