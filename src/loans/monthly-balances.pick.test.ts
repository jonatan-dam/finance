// T143 loans: latestLoanBalance and yearEndLoanBalance (src/loans/SPEC.md § Picking a balance; acceptance
// criteria MB6 and MB7, examples ML1 to ML4 and MY1 to MY8). Loan C has payment day 20. Every value is
// synthetic.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { LoanBalance } from "./index.js";
import { latestLoanBalance, yearEndLoanBalance } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { extra, holiday, withDated } from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, LOAN_C, LOAN_C31 } from "../../tests/helpers/monthly-balances.js";

describe("MB6 latestLoanBalance gives the newest balance on or before the day", () => {
  const JANUARY = bal("2030-01-31", 1_100_000);
  const FEBRUARY = bal("2030-02-28", 1_000_000);
  const cases: [string, IsoDate, LoanBalance | null][] = [
    ["ML1 after the last one", "2030-03-15", FEBRUARY],
    ["ML2 on the day of the last one", "2030-02-28", FEBRUARY],
    ["ML3 the day before the last one", "2030-02-27", JANUARY],
    ["ML4 before the first one", "2030-01-30", null],
  ];
  for (const [name, day, expected] of cases)
    it(name, () => {
      expect(latestLoanBalance([JANUARY, FEBRUARY], day)).toStrictEqual(expected);
    });

  it("ML4 no balances give null", () => {
    expect(latestLoanBalance([], "2030-03-15")).toBeNull();
  });

  it("a balance of 0 is a balance", () => {
    const paidOff = bal("2030-03-31", 0);
    expect(latestLoanBalance([JANUARY, paidOff], "2030-04-01")).toStrictEqual(paidOff);
  });
});

describe("MB7 yearEndLoanBalance gives the balance that counts for 31 December, or null", () => {
  const withExtra = (date: IsoDate) => withDated(LOAN_C, { extras: [extra(date, 50_000)] });
  const PAYMENT_DAY = bal("2030-12-20", 100_000);
  const LATE = bal("2030-12-22", 100_000);
  const PAID_OFF = bal("2030-06-30", 0);
  const LAST_DAY = bal("2030-12-31", 100_000);

  const cases: [string, LoanConfig, LoanBalance[], LoanBalance | null][] = [
    ["MY1 31 December", LOAN_C, [bal("2030-11-30", 200_000), LAST_DAY], LAST_DAY],
    ["MY2 on the payment day in December", LOAN_C, [PAYMENT_DAY], PAYMENT_DAY],
    ["MY3 the day before that payment day", LOAN_C, [bal("2030-12-19", 200_000)], null],
    [
      "MY4 a balance in November, and one in January that is never used",
      LOAN_C,
      [bal("2030-11-30", 200_000), bal("2031-01-05", 100_000)],
      null,
    ],
    ["MY5 paid off earlier in the year", LOAN_C, [PAID_OFF], PAID_OFF],
    ["MY6 an extra after the balance", withExtra("2030-12-28"), [LATE], null],
    ["MY6 an extra on the day of the balance", withExtra("2030-12-22"), [LATE], LATE],
    ["MY6 an extra in January", withExtra("2031-01-02"), [LATE], LATE],
    ["MY7 Loan C31, 30 December", LOAN_C31, [bal("2030-12-30", 200_000)], null],
    ["MY7 Loan C31, 31 December", LOAN_C31, [LAST_DAY], LAST_DAY],
    ["MY8 no balances", LOAN_C, [], null],
    ["an extra on 31 December", withExtra("2030-12-31"), [LATE], null],
    ["an extra on 1 January", withExtra("2031-01-01"), [LATE], LATE],
    ["paid off, with an extra after it", withExtra("2030-12-28"), [PAID_OFF], PAID_OFF],
    ["paid off in an earlier year", LOAN_C, [bal("2028-06-30", 0)], bal("2028-06-30", 0)],
    ["a debt from December of the year before", LOAN_C, [bal("2029-12-31", 5)], null],
    [
      "payment_holidays are not read: null also when December is a holiday",
      withDated(LOAN_C, { holidays: [holiday("2030-12-01", "2030-12-31", "full")] }),
      [bal("2030-12-19", 200_000)],
      null,
    ],
    [
      "start_date is not read: null also before the first payment",
      { ...LOAN_C, start_date: "2031-06-01" },
      [bal("2030-12-19", 200_000)],
      null,
    ],
    [
      "term_months is not read: null also after the term",
      { ...LOAN_C, term_months: 2 },
      [bal("2030-12-19", 200_000)],
      null,
    ],
  ];
  for (const [name, loan, balances, expected] of cases)
    it(name, () => {
      expect(yearEndLoanBalance(loan, balances, 2030)).toStrictEqual(expected);
    });

  it("the first and the last year that are allowed, 1 and 9999", () => {
    const first = bal("0001-12-31", 100_000);
    const last = bal("9999-12-31", 200_000);
    expect(yearEndLoanBalance(LOAN_C, [first, last], 1)).toStrictEqual(first);
    expect(yearEndLoanBalance(LOAN_C, [first, last], 9999)).toStrictEqual(last);
  });
});
