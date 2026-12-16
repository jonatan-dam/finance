// T033 loans: the remaining months of a `term` result (src/loans/SPEC.md § Schedule input from config ›
// Payment days and Remaining months; acceptance criteria M5–M9, table R). Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { LoanConfig } from "../config/index.js";
import { amortisationSchedule, scheduleInputFromConfig } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, pct, unwrap } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  LOAN_A,
  LOAN_P,
  LOAN_S,
  remainingMonths,
  termInput,
} from "../../tests/helpers/schedule-input.js";

/** A serial loan of 12 months with the given start date and payment day. */
const loanR = (start_date: string, payment_day: number): LoanConfig => ({
  ...LOAN_S,
  term_months: 12,
  start_date,
  payment_day,
});

describe("M5: table R, term_months 12 and balance 100 000", () => {
  const tableR: [string, string, number, string, number | "term-ended"][] = [
    ["R1", "2026-01-01", 20, "2025-06-01", 12],
    ["R2", "2026-01-01", 20, "2026-01-19", 12],
    ["R3", "2026-01-01", 20, "2026-01-20", 11],
    ["R4", "2026-01-01", 20, "2026-01-25", 11],
    ["R5", "2026-01-01", 20, "2026-02-19", 11],
    ["R6", "2026-01-01", 20, "2026-02-20", 10],
    ["R7", "2026-01-01", 20, "2026-12-19", 1],
    ["R8", "2026-01-01", 20, "2026-12-20", "term-ended"],
    ["R8", "2026-01-01", 20, "2030-01-01", "term-ended"],
    ["R9", "2026-01-21", 20, "2026-02-19", 12],
    ["R10", "2026-12-21", 20, "2027-01-20", 11],
    ["R11", "2026-01-31", 31, "2026-02-27", 11],
    ["R12", "2026-01-31", 31, "2026-02-28", 10],
    ["R13", "2026-01-31", 31, "2026-04-29", 9],
    ["R14", "2026-01-31", 31, "2026-04-30", 8],
    ["R15", "2028-01-31", 31, "2028-02-28", 11],
    ["R16", "2028-01-31", 31, "2028-02-29", 10],
    ["R17", "2026-02-28", 30, "2026-02-28", 11],
  ];
  for (const [id, start, day, asOf, expected] of tableR) {
    it(`${id}: start ${start}, payment day ${String(day)}, as of ${asOf} → ${String(expected)}`, () => {
      expect(remainingMonths(loanR(start, day), asOf)).toBe(expected);
    });
  }

  it("an annuity without monthly_payment_ore counts the same way (R3, R8)", () => {
    const annuity: LoanConfig = { ...LOAN_A, term_months: 12 };
    expect(remainingMonths(annuity, "2026-01-20")).toBe(11);
    expect(remainingMonths(annuity, "2026-12-20")).toBe("term-ended");
  });

  it("term_months 1: one month before the only payment day, term-ended on it", () => {
    const loan: LoanConfig = { ...LOAN_S, term_months: 1 };
    expect(remainingMonths(loan, "2026-01-19")).toBe(1);
    expect(remainingMonths(loan, "2026-01-20")).toBe("term-ended");
  });
});

describe("M6: a payment on asOf counts as made", () => {
  const pairs: [string, string, string][] = [
    ["R2 and R3", "2026-01-19", "2026-01-20"],
    ["R5 and R6", "2026-02-19", "2026-02-20"],
    ["in December", "2026-11-19", "2026-11-20"],
  ];
  for (const [what, before, on] of pairs) {
    it(`${what}: ${before} gives one month more than ${on}`, () => {
      const loan = loanR("2026-01-01", 20);
      expect(Number(remainingMonths(loan, before)) - Number(remainingMonths(loan, on))).toBe(1);
    });
  }

  it("a start date on the payment day is itself the first payment", () => {
    expect(remainingMonths(loanR("2026-01-20", 20), "2026-01-19")).toBe(12);
    expect(remainingMonths(loanR("2026-01-20", 20), "2026-01-20")).toBe(11);
  });
});

describe("M7: payment_day 29–31 falls on the last day of a shorter month", () => {
  // start, payment day, the day before the moved payment day, the moved payment day, months left on it
  const cases: [string, string, number, string, string, number][] = [
    ["29 in February, not a leap year", "2027-01-01", 29, "2027-02-27", "2027-02-28", 10],
    ["29 in February, leap year", "2028-01-01", 29, "2028-02-28", "2028-02-29", 10],
    ["30 in February, not a leap year", "2027-01-01", 30, "2027-02-27", "2027-02-28", 10],
    ["30 in February, leap year", "2028-01-01", 30, "2028-02-28", "2028-02-29", 10],
    ["31 in February, 2000 is a leap year", "2000-01-01", 31, "2000-02-28", "2000-02-29", 10],
    ["31 in February, 2100 is not a leap year", "2100-01-01", 31, "2100-02-27", "2100-02-28", 10],
    ["31 in April", "2026-01-01", 31, "2026-04-29", "2026-04-30", 8],
    ["31 in March, after the shorter February", "2026-01-01", 31, "2026-03-30", "2026-03-31", 9],
    ["30 in March, after the shorter February", "2026-01-01", 30, "2026-03-29", "2026-03-30", 9],
  ];
  for (const [what, start, day, before, on, left] of cases) {
    it(`${what}: ${String(left + 1)} on ${before}, ${String(left)} on ${on}`, () => {
      expect(remainingMonths(loanR(start, day), before)).toBe(left + 1);
      expect(remainingMonths(loanR(start, day), on)).toBe(left);
    });
  }
});

describe("M8: before the first payment the full term remains", () => {
  it("asOf before start_date", () => {
    for (const asOf of ["2000-02-29", "2025-06-01", "2025-12-20", "2025-12-31"])
      expect(remainingMonths(loanR("2026-01-01", 20), asOf), asOf).toBe(12);
  });

  it("asOf between start_date and the first payment, also in the next month", () => {
    for (const asOf of ["2026-01-01", "2026-01-19"])
      expect(remainingMonths(loanR("2026-01-01", 20), asOf), asOf).toBe(12);
    for (const asOf of ["2026-01-20", "2026-01-21", "2026-01-31", "2026-02-19"])
      expect(remainingMonths(loanR("2026-01-21", 20), asOf), asOf).toBe(12);
  });
});

describe("M9: every payment day has passed (R8)", () => {
  const ended = loanR("2026-01-01", 20);
  const ENDED_DATES = ["2026-12-20", "2030-01-01"];
  const rate = pct("12");

  it("balance 100 000 gives the error term-ended", () => {
    for (const asOf of ENDED_DATES)
      expect(scheduleInputFromConfig(ended, m(100_000), rate, asOf), asOf).toEqual({
        ok: false,
        error: { kind: "term-ended" },
      });
  });

  it("balance 1 øre also gives term-ended", () => {
    expect(remainingMonths(ended, "2026-12-20", 1)).toBe("term-ended");
  });

  it("balance 0 gives ok with termMonths 1, and the schedule on it is ok with no rows", () => {
    for (const asOf of ENDED_DATES) {
      const { terms, conventions } = termInput(
        unwrap(scheduleInputFromConfig(ended, m(0), rate, asOf)),
      );
      expect(terms.principal, asOf).toBe(0);
      expect(terms.termMonths, asOf).toBe(1);
      expect(amortisationSchedule(terms, conventions), asOf).toEqual({ ok: true, value: [] });
    }
  });

  it("balance 0 before the end keeps the remaining months", () => {
    expect(remainingMonths(ended, "2026-01-20", 0)).toBe(11);
  });

  it("an annuity with monthly_payment_ore and the same dates gives ok with kind payment", () => {
    const loan: LoanConfig = {
      ...LOAN_P,
      principal_ore: m(10_000_000),
      term_months: 12,
      start_date: "2026-01-01",
      payment_day: 20,
    };
    for (const asOf of ENDED_DATES)
      for (const balance of [0, 100_000])
        expect(scheduleInputFromConfig(loan, m(balance), rate, asOf), asOf).toMatchObject({
          ok: true,
          value: { kind: "payment", balance },
        });
  });
});
