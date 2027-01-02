// T212 loans: loanPaymentDays next to the other functions of the module (src/loans/SPEC.md § Planned payment
// days): the rows of a schedule (acceptance criterion DL3, example PL9) and the payment detection (DL4).
// Every value is synthetic. fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import {
  compareLoanBalances,
  findLoanPayments,
  loanPaymentDays,
  loanScheduleFromConfig,
  missingLoanPayments,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { holiday, withDated } from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { RATES, step } from "../../tests/helpers/index-fy.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, unwrap } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, balancesCaseArb } from "../../tests/helpers/monthly-balances.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { FIELDS_R, record } from "../../tests/helpers/payment-detection.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { detectionCaseArb } from "../../tests/helpers/payment-detection-cases.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { LOAN_T, range } from "../../tests/helpers/planned-payment-days.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyIndex, fxIndex, LOAN_F, LOAN_Q } from "../../tests/helpers/schedule-from-config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addDays } from "../../tests/helpers/schedule-input.js";

const PROPERTY_TIMEOUT_MS = 60_000;

const LOAN_T_HOLIDAY = withDated(LOAN_T, {
  holidays: [holiday("2030-07-01", "2030-08-31", "full")],
});

/** The planned payment days after `asOf`, up to and including `day`. */
const daysAfter = (loan: LoanConfig, asOf: IsoDate, day: IsoDate): readonly IsoDate[] =>
  loanPaymentDays(loan, range(addDays(asOf, 1), day));

describe("DL3 the number of days after asOf and up to d equals the rows that compareLoanBalances counts", () => {
  /** For each loan: days and balances to start from, with the number of rows of the whole schedule. */
  const examples: [string, LoanConfig, [asOf: IsoDate, balance: number, rows: number][]][] = [
    [
      "the loan of PL1, Loan Q with payment_day 31",
      { ...LOAN_Q, payment_day: 31 },
      [
        ["2030-01-15", 2_500_000, 10],
        ["2030-02-28", 2_500_000, 10],
      ],
    ],
    [
      "the loan of PL2, Loan Q with payment_day 30",
      { ...LOAN_Q, payment_day: 30 },
      [
        ["2028-02-01", 2_500_000, 10],
        ["2028-02-28", 1, 1],
      ],
    ],
    [
      "the loan of PL3, PL4 and PL6, Loan T",
      LOAN_T,
      [
        ["2028-12-01", 2_400_000, 24],
        ["2029-01-14", 2_400_000, 24],
        ["2029-01-15", 2_300_000, 23],
        ["2030-12-01", 100_000, 1],
      ],
    ],
    [
      "the loan of PL5, Loan T with a full holiday",
      LOAN_T_HOLIDAY,
      [
        ["2028-12-01", 2_400_000, 26],
        ["2030-07-15", 600_000, 7],
      ],
    ],
  ];
  for (const [name, loan, starts] of examples)
    it(name, { timeout: PROPERTY_TIMEOUT_MS }, () => {
      const facts = emptyIndex();
      for (const [asOf, balance, rows] of starts) {
        // Every day after asOf, up to and including the day on which the schedule ends.
        let ended = false;
        for (let day = addDays(asOf, 1); !ended; day = addDays(day, 1)) {
          const balances = [bal(asOf, balance, loan), bal(day, 1, loan)];
          const comparison = compareLoanBalances(loan, balances, facts)[1];
          if (comparison?.kind !== "compared") throw new Error(`no forecast from ${asOf}`);
          expect(daysAfter(loan, asOf, day).length, `${asOf} to ${day}`).toBe(comparison.rows);
          ended = comparison.expected === 0;
          if (ended) expect(comparison.rows).toBe(rows);
        }
      }
    });

  it("generated loans and balances: as many as the rows, until the schedule has ended", {
    timeout: PROPERTY_TIMEOUT_MS,
  }, () => {
    const counts = { term: 0, payment: 0, holiday: 0, "no row": 0, ended: 0 };
    fc.assert(
      fc.property(balancesCaseArb, ({ loan, balances, facts }) => {
        for (const c of compareLoanBalances(loan, balances, facts)) {
          if (c.kind !== "compared" || c.from.balance === 0) continue;
          const schedule = unwrap(loanScheduleFromConfig(loan, c.from.balance, c.from.day, facts));
          const { length } = daysAfter(loan, c.from.day, c.balance.day);
          expect(c.rows).toBe(Math.min(length, schedule.rows.length));
          if (length > schedule.rows.length) counts.ended += 1;
          else if (length === 0) counts["no row"] += 1;
          else counts[schedule.input.kind] += 1;
          if (schedule.rows.slice(0, c.rows).some((r) => r.holiday !== null)) counts.holiday += 1;
        }
      }),
    );
    for (const [what, n] of Object.entries(counts)) expect(n, what).toBeGreaterThanOrEqual(5);
  });
});

describe("DL3 a new rate starts on the row after the first day on or after the day before the new period", () => {
  /** The period of example.loan_rate.p2 starts on 2030-07-01. */
  const DAY_BEFORE_P2 = "2030-06-30";

  it("PL9 Loan F from 2030-01-01: the 20th of each month, and 5 % from row 8, the row after 2030-07-20", () => {
    const days = loanPaymentDays(LOAN_F, range("2030-01-02", "2030-12-31"));
    expect(days).toStrictEqual(
      ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].map(
        (month) => `2030-${month}-20`,
      ),
    );
    const schedule = unwrap(loanScheduleFromConfig(LOAN_F, m(1_200_000), "2030-01-01", fxIndex()));
    expect(schedule.rows).toHaveLength(12);
    expect(schedule.rateSteps).toEqual([step(1, RATES.p1), step(8, RATES.p2)]);
    expect(days.find((day) => day >= DAY_BEFORE_P2)).toBe("2030-07-20");
    // Row 7 is paid on that day: the seventh of the days.
    expect(days[6]).toBe("2030-07-20");
  });

  const others: [what: string, payment_day: number, asOf: IsoDate, row: number][] = [
    ["payment day 1, the first day of the period", 1, "2030-01-10", 7],
    ["payment day 29, two days before the period", 29, "2030-01-10", 8],
    ["payment day 30, the day before the period", 30, "2030-01-10", 7],
    ["payment day 31, in June the day before the period", 31, "2030-01-10", 7],
    ["a schedule from the day before that payment day", 30, "2030-06-29", 2],
    ["a schedule from that payment day: only days after asOf count", 30, "2030-06-30", 2],
  ];
  for (const [what, payment_day, asOf, row] of others)
    it(`${what}: row ${String(row)}`, () => {
      const loan: LoanConfig = { ...LOAN_F, payment_day };
      const schedule = unwrap(loanScheduleFromConfig(loan, m(600_000), asOf, fxIndex()));
      expect(schedule.rateSteps).toEqual([step(1, RATES.p1), step(row, RATES.p2)]);
      // The day at index i is that of row i + 1, so the row after it is row i + 2.
      const days = daysAfter(loan, asOf, "2030-12-31");
      expect(days.findIndex((day) => day >= DAY_BEFORE_P2) + 2).toBe(row);
    });
});

describe("DL4 the dueDay of every payment is among the days of a range that holds it", () => {
  it("before the first payment, late, early, a return, in a full holiday, and after the term", () => {
    const booked: [day: IsoDate, dueDay: IsoDate, amount: number][] = [
      ["2028-12-20", "2029-01-15", -100],
      ["2030-02-18", "2030-02-15", -100],
      ["2030-03-13", "2030-03-15", -100],
      ["2030-04-15", "2030-04-15", 100],
      ["2030-07-15", "2030-07-15", -100],
      ["2031-03-17", "2031-03-15", -100],
    ];
    const party = "SYNTHETIC-PAYEE";
    const fields = { ...FIELDS_R, creditor_account: party, debtor_account: party };
    const records = booked.map(([bookingDate, , amount], i) =>
      record({ id: `r${String(i)}`, bookingDate, amount: m(amount), fields }),
    );
    const { payments } = findLoanPayments([LOAN_T_HOLIDAY], records);
    expect(payments.map((p) => p.dueDay)).toEqual(booked.map(([, dueDay]) => dueDay));
    const all = loanPaymentDays(LOAN_T_HOLIDAY, range("2029-01-01", "2031-12-31"));
    for (const { dueDay } of payments) {
      expect(all).toContain(dueDay);
      expect(loanPaymentDays(LOAN_T_HOLIDAY, range(dueDay, dueDay))).toStrictEqual([dueDay]);
    }
  });

  it("generated loans and records: in a range of that day alone, and in one of a year around it", {
    timeout: PROPERTY_TIMEOUT_MS,
  }, () => {
    const counts = { payment: 0, return: 0 };
    fc.assert(
      fc.property(detectionCaseArb, ({ loans, records }) => {
        const configs = loans.map(({ loan }) => loan);
        for (const { loanId, dueDay, kind } of findLoanPayments(configs, records).payments) {
          const loan = configs.find(({ id }) => id === loanId);
          if (loan === undefined) throw new Error("a payment on a loan that was not passed");
          expect(loanPaymentDays(loan, range(dueDay, dueDay))).toStrictEqual([dueDay]);
          const year = range(addDays(dueDay, -182), addDays(dueDay, 182));
          expect(loanPaymentDays(loan, year)).toContain(dueDay);
          counts[kind] += 1;
        }
      }),
    );
    for (const [what, n] of Object.entries(counts)) expect(n, what).toBeGreaterThan(20);
  });
});

describe("DL4 every day that missingLoanPayments gives is among the days", () => {
  const YEAR_2030 = range("2030-01-01", "2030-12-31");
  const on15 = (...months: string[]) => months.map((month) => `2030-${month}-15`);
  const ALL = on15("01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12");

  it("Loan T in 2030: all but January, which could have been paid before the range", () => {
    expect(loanPaymentDays(LOAN_T, YEAR_2030)).toStrictEqual(ALL);
    expect(missingLoanPayments(LOAN_T, [], [], YEAR_2030)).toStrictEqual(ALL.slice(1));
  });

  it("with a full holiday: its days are payment days, but no payment is missing on them", () => {
    expect(loanPaymentDays(LOAN_T_HOLIDAY, YEAR_2030)).toStrictEqual(ALL);
    expect(missingLoanPayments(LOAN_T_HOLIDAY, [], [], YEAR_2030)).toStrictEqual(
      on15("02", "03", "04", "05", "06", "09", "10", "11", "12"),
    );
  });

  it("generated loans and ranges, without payments, balances and full holidays", {
    timeout: PROPERTY_TIMEOUT_MS,
  }, () => {
    let missing = 0;
    fc.assert(
      fc.property(detectionCaseArb, ({ loans, days }) => {
        for (const { loan: generated } of loans) {
          const loan: LoanConfig = {
            ...generated,
            payment_holidays: generated.payment_holidays.filter(({ kind }) => kind !== "full"),
          };
          const all = new Set(loanPaymentDays(loan, days));
          for (const day of missingLoanPayments(loan, [], [], days)) {
            expect(all.has(day), day).toBe(true);
            missing += 1;
          }
        }
      }),
    );
    expect(missing).toBeGreaterThan(200);
  });
});
