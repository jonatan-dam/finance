// T212 loans: the days that loanPaymentDays gives (src/loans/SPEC.md § Planned payment days; acceptance
// criterion DL2, examples PL1 to PL8), more cases of the same rules, and days that are not valid (criterion
// DL5). PL9 is in planned-payment-days.agreement.test.ts. Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import { loanPaymentDays } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { extra, holiday, withDated } from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectTypeError } from "../../tests/helpers/monthly-balances.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { LOAN_T, range } from "../../tests/helpers/planned-payment-days.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { LOAN_Q } from "../../tests/helpers/schedule-from-config.js";

type Example = [
  name: string,
  loan: LoanConfig,
  from: IsoDate,
  to: IsoDate,
  expected: readonly IsoDate[],
];

/** Loan Q (maps to a `payment`) with another payment day. */
const loanQOn = (payment_day: number): LoanConfig => ({ ...LOAN_Q, payment_day });
/** Loan T (maps to a `term`) with another start and payment day. */
const loanTFrom = (start_date: IsoDate, payment_day = 15): LoanConfig => ({
  ...LOAN_T,
  start_date,
  payment_day,
});

/** Runs each example as a test of its own. */
function runExamples(examples: readonly Example[]): void {
  for (const [name, loan, from, to, expected] of examples)
    it(name, () => {
      expect(loanPaymentDays(loan, range(from, to))).toStrictEqual(expected);
    });
}

describe("DL2 the examples PL1 to PL8", () => {
  const inHoliday = withDated(LOAN_T, { holidays: [holiday("2030-07-01", "2030-08-31", "full")] });
  const tooLate = loanTFrom("9999-12-20");
  runExamples([
    [
      "PL1 payment day 31: a shorter month has its last day",
      loanQOn(31),
      "2030-01-15",
      "2030-04-30",
      ["2030-01-31", "2030-02-28", "2030-03-31", "2030-04-30"],
    ],
    [
      "PL2 payment day 30 in February of a leap year",
      loanQOn(30),
      "2028-02-01",
      "2028-02-29",
      ["2028-02-29"],
    ],
    [
      "PL3 no day before the first payment of a term",
      LOAN_T,
      "2028-12-01",
      "2029-02-15",
      ["2029-01-15", "2029-02-15"],
    ],
    [
      "PL4 the days go on after the term",
      LOAN_T,
      "2030-12-01",
      "2031-02-28",
      ["2030-12-15", "2031-01-15", "2031-02-15"],
    ],
    [
      "PL5 a full holiday removes no day",
      inHoliday,
      "2030-07-01",
      "2030-08-31",
      ["2030-07-15", "2030-08-15"],
    ],
    ["PL6 a range of one payment day", LOAN_T, "2030-01-15", "2030-01-15", ["2030-01-15"]],
    ["PL7 no payment day in the range", LOAN_T, "2030-01-16", "2030-02-14", []],
    ["PL8 a first payment after 9999-12-31", tooLate, "9999-01-01", "9999-12-31", []],
  ]);
});

describe("DL2 more cases: short months and leap years", () => {
  runExamples([
    ["28 February of a leap year is not its last day", loanQOn(31), "2028-02-01", "2028-02-28", []],
    ["payment day 29, leap year", loanQOn(29), "2028-02-01", "2028-02-29", ["2028-02-29"]],
    [
      "payment day 29, another year",
      loanQOn(29),
      "2030-02-01",
      "2030-03-31",
      ["2030-02-28", "2030-03-29"],
    ],
    ["2100 is not a leap year", loanQOn(31), "2100-02-01", "2100-02-28", ["2100-02-28"]],
    ["2400 is a leap year", loanQOn(31), "2400-02-01", "2400-02-29", ["2400-02-29"]],
    [
      "payment day 30 is the 30th in a month of 31 days",
      loanQOn(30),
      "2030-03-01",
      "2030-03-31",
      ["2030-03-30"],
    ],
    [
      "payment day 1, over the end of a year",
      loanQOn(1),
      "2030-12-01",
      "2031-01-01",
      ["2030-12-01", "2031-01-01"],
    ],
  ]);
});

describe("DL2 more cases: both ends of the range", () => {
  runExamples([
    [
      "both ends are payment days",
      LOAN_T,
      "2030-01-15",
      "2030-03-15",
      ["2030-01-15", "2030-02-15", "2030-03-15"],
    ],
    [
      "from the day after one to the day before one",
      LOAN_T,
      "2030-01-16",
      "2030-03-14",
      ["2030-02-15"],
    ],
    ["the day before a payment day alone", LOAN_T, "2030-01-14", "2030-01-14", []],
    ["the day after a payment day alone", LOAN_T, "2030-01-16", "2030-01-16", []],
  ]);
});

describe("DL2 more cases: a loan that maps to a term has no day before its first payment", () => {
  const annuity: LoanConfig = { ...LOAN_T, amortisation: "annuity" };
  const serialWithPayment: LoanConfig = { ...LOAN_T, monthly_payment_ore: m(150_000) };
  const JAN_AND_FEB = ["2029-01-15", "2029-02-15"];
  runExamples([
    ["a range that ends the day before it", LOAN_T, "2028-01-01", "2029-01-14", []],
    ["a range that ends on it", LOAN_T, "2028-01-01", "2029-01-15", ["2029-01-15"]],
    [
      "start_date on a payment day: the first payment is that day",
      loanTFrom("2029-01-15"),
      "2028-12-01",
      "2029-02-28",
      JAN_AND_FEB,
    ],
    [
      "start_date the day after a payment day: the first payment is in the next month",
      loanTFrom("2029-01-16"),
      "2028-12-01",
      "2029-02-28",
      ["2029-02-15"],
    ],
    [
      "start_date on the last day of a short month, payment day 31",
      loanTFrom("2029-02-28", 31),
      "2029-01-01",
      "2029-03-31",
      ["2029-02-28", "2029-03-31"],
    ],
    [
      "an annuity without monthly_payment_ore maps to a term",
      annuity,
      "2028-11-01",
      "2029-02-28",
      JAN_AND_FEB,
    ],
    [
      "a serial loan with monthly_payment_ore maps to a term",
      serialWithPayment,
      "2028-11-01",
      "2029-02-28",
      JAN_AND_FEB,
    ],
  ]);
});

describe("DL2 more cases: a loan that maps to a payment has one day in every calendar month", () => {
  const withTerm: LoanConfig = {
    ...LOAN_Q,
    principal_ore: m(1_000_000),
    term_months: 2,
    start_date: "2030-03-01",
  };
  runExamples([
    [
      "start_date and term_months have no effect",
      withTerm,
      "2030-01-01",
      "2030-06-30",
      ["2030-01-15", "2030-02-15", "2030-03-15", "2030-04-15", "2030-05-15", "2030-06-15"],
    ],
    ["in the year 1", LOAN_Q, "0001-01-01", "0001-02-28", ["0001-01-15", "0001-02-15"]],
  ]);
});

describe("DL2 more cases: what removes no day", () => {
  const JUNE_TO_SEPTEMBER = ["2030-06-15", "2030-07-15", "2030-08-15", "2030-09-15"];
  runExamples([
    [
      "a principal holiday",
      withDated(LOAN_T, { holidays: [holiday("2030-07-01", "2030-08-31", "principal")] }),
      "2030-06-01",
      "2030-09-30",
      JUNE_TO_SEPTEMBER,
    ],
    [
      "a full holiday of a loan that maps to a payment",
      withDated(LOAN_Q, { holidays: [holiday("2030-07-15", "2030-07-15", "full")] }),
      "2030-06-01",
      "2030-09-30",
      JUNE_TO_SEPTEMBER,
    ],
    [
      "a full holiday over the first payment",
      withDated(LOAN_T, { holidays: [holiday("2029-01-01", "2029-01-31", "full")] }),
      "2028-12-01",
      "2029-02-28",
      ["2029-01-15", "2029-02-15"],
    ],
    [
      "an extra payment as large as the loan",
      withDated(LOAN_T, { extras: [extra("2030-06-20", 2_400_000)] }),
      "2030-06-01",
      "2030-09-30",
      JUNE_TO_SEPTEMBER,
    ],
    [
      "a term of one month that ended long ago",
      { ...LOAN_T, term_months: 1 },
      "2050-01-01",
      "2050-02-28",
      ["2050-01-15", "2050-02-15"],
    ],
  ]);
});

describe("DL2 more cases: the end of the calendar", () => {
  runExamples([
    [
      "payment day 31, up to the last day",
      loanQOn(31),
      "9999-11-01",
      "9999-12-31",
      ["9999-11-30", "9999-12-31"],
    ],
    ["after the last payment day", LOAN_Q, "9999-12-16", "9999-12-31", []],
    [
      "a first payment in the last month",
      loanTFrom("9999-12-15"),
      "9999-01-01",
      "9999-12-31",
      ["9999-12-15"],
    ],
    [
      "a first payment on the last day",
      loanTFrom("9999-12-31", 31),
      "9999-12-31",
      "9999-12-31",
      ["9999-12-31"],
    ],
  ]);

  it("a range of 9999 years has one day for each month", () => {
    const days = loanPaymentDays(LOAN_Q, range("0001-01-01", "9999-12-31"));
    expect(days).toHaveLength(9999 * 12);
    expect([days[0], days.at(-1)]).toEqual(["0001-01-15", "9999-12-15"]);
  });
});

describe("DL5 days that are not valid throw a TypeError without a value in the message", () => {
  /** Texts that are not a calendar date `YYYY-MM-DD`. */
  const NO_DATES: readonly string[] = [
    "",
    "2030-02-30",
    "2029-02-29",
    "2030-13-01",
    "2030-00-10",
    "2030-01-00",
    "2030-1-31",
    "20300131",
    "2030-01-31T00:00:00Z",
    " 2030-01-31",
    "2030-01-31\n",
    "10000-01-01",
    "secret-text",
  ];
  /** Parts of the arguments that no message may hold. */
  const VALUES = ["loan-", "acc-", "SYNTHETIC", "2029", "2030", "9999", "2400000", "secret-text"];
  // The days are checked before everything else (SPEC § Thrown errors of payment detection).
  const loans: [string, LoanConfig][] = [
    ["Loan T, which maps to a term", LOAN_T],
    ["Loan Q, which maps to a payment", LOAN_Q],
    ["a loan without a payment day", loanTFrom("9999-12-20")],
  ];
  for (const [name, loan] of loans) {
    it(`${name}: from or to is not a calendar date`, () => {
      for (const day of NO_DATES) {
        expectTypeError(() => loanPaymentDays(loan, range(day, "2030-12-31")), day, ...VALUES);
        expectTypeError(() => loanPaymentDays(loan, range("2029-01-01", day)), day, ...VALUES);
      }
    });

    it(`${name}: from is after to, by a day, a month or a year; the same day is a range`, () => {
      for (const [from, to] of [
        ["2030-01-16", "2030-01-15"],
        ["2030-02-01", "2030-01-31"],
        ["2030-01-01", "2029-12-31"],
      ] as const)
        expectTypeError(() => loanPaymentDays(loan, range(from, to)), ...VALUES);
      expect(loanPaymentDays(loan, range("2030-01-16", "2030-01-16"))).toStrictEqual([]);
    });
  }
});
