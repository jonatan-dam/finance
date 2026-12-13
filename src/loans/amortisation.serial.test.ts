// T017 loans Amortisation: serial schedules (src/loans/SPEC.md § Amortisation › Rules › Serial, Row;
// acceptance criteria A2, A9, A14; examples X1, X2).
import { describe, expect, it } from "vitest";
import type { Money, Rate } from "../core/index.js";
import { allocate } from "../core/index.js";
import type { LoanTerms, ScheduleRow } from "./index.js";
import { amortisationSchedule } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, pct, row, unwrap, withoutFees } from "../../tests/helpers/loans.js";

function serial(principal: number, annualRate: Rate, termMonths: number, fee: number): LoanTerms {
  return {
    principal: m(principal),
    annualRate,
    termMonths,
    amortisation: "serial",
    feePerPayment: m(fee),
  };
}

function totalInterest(rows: readonly ScheduleRow[]): number {
  return rows.reduce((s, r) => s + r.interest, 0);
}

describe("A2 serial: principal parts are core allocate(principal, termMonths) in order, interest per A1", () => {
  it("X1: 1 200 000 at 12 % over 12 months, fee 5 000: the full schedule", () => {
    const rows = unwrap(amortisationSchedule(serial(1_200_000, pct("12"), 12, 5_000)));
    const expected = Array.from({ length: 12 }, (_, i) => {
      const opening = 1_200_000 - i * 100_000;
      const interest = 12_000 - i * 1_000; // 1 % of the opening balance
      return row(i + 1, 100_000 + interest, interest, 100_000, 5_000, opening - 100_000);
    });
    expect(rows).toEqual(expected);
  });

  it("X1: row 1 pays 112 000 to balance 1 100 000; row 12 pays 101 000 to balance 0; total interest 78 000", () => {
    const rows = unwrap(amortisationSchedule(serial(1_200_000, pct("12"), 12, 5_000)));
    expect(rows).toHaveLength(12);
    expect(rows[0]).toMatchObject({ payment: 112_000, balanceAfter: 1_100_000 });
    expect(rows[11]).toMatchObject({ payment: 101_000, balanceAfter: 0 });
    expect(totalInterest(rows)).toBe(78_000);
  });

  it("X2: 1 000 at rate 0 over 3 months: principal 334, 333, 333 (extra øre first), interest 0", () => {
    const rows = unwrap(amortisationSchedule(serial(1_000, pct("0"), 3, 0)));
    expect(rows).toEqual([
      row(1, 334, 0, 334, 0, 666),
      row(2, 333, 0, 333, 0, 333),
      row(3, 333, 0, 333, 0, 0),
    ]);
  });

  it("the principal parts equal allocate(principal, termMonths) for an uneven split", () => {
    const rows = unwrap(amortisationSchedule(serial(1_000_003, pct("4.5"), 7, 0)));
    expect(rows.map((r) => r.principal)).toEqual(allocate(m(1_000_003), 7));
  });

  it("a principal under termMonths øre gives min(termMonths, principal) rows of 1 øre", () => {
    const rows = unwrap(amortisationSchedule(serial(3, pct("0"), 12, 0)));
    expect(rows).toEqual([row(1, 1, 0, 1, 0, 2), row(2, 1, 0, 1, 0, 1), row(3, 1, 0, 1, 0, 0)]);
  });

  it("termMonths 1 repays the whole principal plus one month's interest in one row", () => {
    const rows = unwrap(amortisationSchedule(serial(100_000, pct("12"), 1, 0)));
    expect(rows).toEqual([row(1, 101_000, 1_000, 100_000, 0, 0)]);
  });
});

describe("A9 feePerPayment appears as fee on every row and changes nothing else (X1)", () => {
  it("X1 with fee 5 000: every row, including the last, has fee 5 000", () => {
    const rows = unwrap(amortisationSchedule(serial(1_200_000, pct("12"), 12, 5_000)));
    expect(rows.map((r) => r.fee)).toEqual(Array<Money>(12).fill(m(5_000)));
  });

  it("X1 with fee 5 000 and with fee 0 differ only in fee", () => {
    const withFee = unwrap(amortisationSchedule(serial(1_200_000, pct("12"), 12, 5_000)));
    const noFee = unwrap(amortisationSchedule(serial(1_200_000, pct("12"), 12, 0)));
    expect(withoutFees(withFee)).toEqual(noFee);
    expect(noFee.every((r) => r.fee === 0)).toBe(true);
  });
});

describe("A14 the planner's expectations hold (planner E14, E18)", () => {
  it("E14: serial 12 000 000 at 8 % over 120 months: row 1 interest 80 000, payment 180 000", () => {
    const rows = unwrap(amortisationSchedule(serial(12_000_000, pct("8"), 120, 0)));
    expect(rows).toHaveLength(120);
    expect(rows[0]).toMatchObject({ interest: 80_000, principal: 100_000, payment: 180_000 });
  });

  it("E18: serial 12 000 000 at 6 % over 120 months: row 1 interest 60 000, first 12 rows 687 000", () => {
    const rows = unwrap(amortisationSchedule(serial(12_000_000, pct("6"), 120, 0)));
    expect(rows[0]?.interest).toBe(60_000);
    expect(totalInterest(rows.slice(0, 12))).toBe(687_000);
  });
});
