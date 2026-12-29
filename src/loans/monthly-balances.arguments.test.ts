// T143 loans: wrong arguments, and arguments that are not changed, for the five functions of the monthly
// balances (src/loans/SPEC.md § Monthly balances, "Thrown errors"; the first half of acceptance criterion
// MB12). Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { Money } from "../core/index.js";
import { allFacts } from "../facts/index.js";
import type { LoanBalance } from "./index.js";
import {
  compareLoanBalances,
  createLoanBalance,
  latestLoanBalance,
  loanScheduleFromConfig,
  readLoanBalances,
  yearEndLoanBalance,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { extra, holiday, withDated } from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fyIndex } from "../../tests/helpers/index-fy.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bal,
  deepFreeze,
  doc,
  expectTypeError,
  LOAN_C,
} from "../../tests/helpers/monthly-balances.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { loanFWithPrefix } from "../../tests/helpers/schedule-from-config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { without } from "../../tests/helpers/schedule-input.js";

const FY = fyIndex();

/** Texts that are not a valid calendar date `YYYY-MM-DD`. */
const NO_DATES: readonly string[] = [
  "",
  "2030-02-30",
  "2029-02-29",
  "2030-13-01",
  "2030-1-31",
  "2030-01-31T00:00:00Z",
  " 2030-01-31",
  "2030-01-31\n",
];

/** Values that are not a list. */
const NO_LISTS: readonly unknown[] = [null, undefined, {}, "secret-text", 987_654];

const JAN = bal("2030-01-31", 1_100_000);
const FEB = bal("2030-02-28", 1_000_000);
const MAR = bal("2030-03-31", 900_000);

describe("MB12 createLoanBalance throws a TypeError for a today that is not a date", () => {
  for (const today of NO_DATES)
    it(`today ${JSON.stringify(today)}, with an entry that is right and with ones that would be refused`, () => {
      const enter = (day: IsoDate, balance: unknown) => () =>
        createLoanBalance(LOAN_C, day, balance as Money | null, today);
      expectTypeError(enter("2030-01-30", 1_100_000), today, "2030-01-30", "1100000", "loan-c");
      expectTypeError(enter("2030-01-30", -987_654), today, "2030-01-30", "987654");
      expectTypeError(enter("2030-02-31", 1_100_000), today, "2030-02-31", "1100000");
    });
});

describe("MB12 a list that is not an array is a TypeError", () => {
  const functions: [string, (list: never) => unknown][] = [
    ["readLoanBalances", (list) => readLoanBalances(LOAN_C, list)],
    ["latestLoanBalance", (list) => latestLoanBalance(list, "2030-03-15")],
    ["yearEndLoanBalance", (list) => yearEndLoanBalance(LOAN_C, list, 2030)],
    ["compareLoanBalances", (list) => compareLoanBalances(LOAN_C, list, FY)],
  ];
  for (const [name, call] of functions)
    it(name, () => {
      for (const list of NO_LISTS)
        expectTypeError(() => call(list as never), "secret-text", "987654", "loan-c");
    });
});

describe("MB12 a wrong element of balances is a TypeError for the whole list, wherever it stands", () => {
  const functions: [string, (balances: readonly LoanBalance[]) => unknown][] = [
    ["latestLoanBalance", (balances) => latestLoanBalance(balances, "2030-02-05")],
    ["yearEndLoanBalance", (balances) => yearEndLoanBalance(LOAN_C, balances, 2030)],
    [
      "yearEndLoanBalance for a year before the balances",
      (balances) => yearEndLoanBalance(LOAN_C, balances, 2000),
    ],
    ["compareLoanBalances", (balances) => compareLoanBalances(LOAN_C, balances, FY)],
    [
      "compareLoanBalances for a loan without a rate",
      (balances) =>
        compareLoanBalances({ ...loanFWithPrefix("example.missing"), id: "loan-c" }, balances, FY),
    ],
  ];
  const VALUES = ["loan-c", "loan-x", "2030-", "1100000", "1000000", "900000"];

  for (const [name, call] of functions) {
    it(`${name}: a day that is not a valid calendar date`, () => {
      for (const day of NO_DATES) {
        const wrong = { ...JAN, day };
        for (const list of [[wrong], [wrong, FEB, MAR], [JAN, wrong, MAR], [JAN, FEB, wrong]])
          expectTypeError(() => call(list), day, ...VALUES);
      }
    });

    it(`${name}: days that do not rise strictly`, () => {
      const again = { ...FEB, balance: m(5) };
      for (const list of [
        [FEB, again],
        [JAN, FEB, again],
        [FEB, JAN],
        [JAN, MAR, FEB],
        [MAR, FEB, JAN],
      ])
        expectTypeError(() => call(list), ...VALUES);
    });

    if (name.startsWith("latest")) continue; // it takes no loan
    it(`${name}: a balance of another loan`, () => {
      const other = (b: LoanBalance): LoanBalance => ({ ...b, loanId: "loan-x" });
      for (const list of [[other(JAN)], [other(JAN), FEB, MAR], [JAN, FEB, other(MAR)]])
        expectTypeError(() => call(list), ...VALUES);
    });
  }
});

describe("MB12 the day of latestLoanBalance and the year of yearEndLoanBalance", () => {
  it("a day that is not a valid calendar date is a TypeError, also without balances", () => {
    for (const day of NO_DATES)
      for (const balances of [[], [JAN, FEB]])
        expectTypeError(() => latestLoanBalance(balances, day), day, "1100000");
  });

  it("a year that is not an integer from 1 to 9999 is a TypeError, also without balances", () => {
    const years: unknown[] = [0, -2030, 10_000, 2030.5, NaN, Infinity, "2030", null, undefined];
    for (const year of years)
      for (const balances of [[], [JAN, bal("2030-12-31", 0)]])
        expectTypeError(
          () => yearEndLoanBalance(LOAN_C, balances, year as number),
          "2030",
          "10000",
          "1100000",
          "loan-c",
        );
  });
});

describe("MB12 what loanScheduleFromConfig throws propagates unchanged", () => {
  const cases: [string, LoanConfig, number, typeof TypeError | typeof RangeError][] = [
    [
      "RangeError for a balance that grows out of the safe range",
      withDated(LOAN_C, { holidays: [holiday("2030-02-01", "2030-06-30", "full")] }),
      Number.MAX_SAFE_INTEGER,
      RangeError,
    ],
    [
      "TypeError for a loan that config would have rejected",
      without(LOAN_C, "term_months"),
      1_100_000,
      TypeError,
    ],
  ];
  for (const [name, loan, amount, type] of cases)
    it(name, () => {
      const thrownBy = (call: () => unknown): unknown => {
        try {
          call();
        } catch (error) {
          return error;
        }
        return null;
      };
      const expected = thrownBy(() => loanScheduleFromConfig(loan, m(amount), "2030-01-31", FY));
      expect(expected).toBeInstanceOf(type);
      const thrown = thrownBy(() =>
        compareLoanBalances(loan, [bal("2030-01-31", amount), FEB], FY),
      );
      expect(thrown).toStrictEqual(expected);
    });
});

describe("MB12 no function changes an argument, and all accept frozen ones", () => {
  // A structured clone has no Rate, so a loan is compared with its clone by toEqual, which skips the class.
  const loan = () =>
    deepFreeze(
      withDated(LOAN_C, {
        extras: [extra("2030-02-25", 1_000)],
        holidays: [holiday("2030-03-01", "2030-03-31", "full")],
      }),
    );
  const balances = () => deepFreeze(structuredClone([JAN, FEB, MAR]));

  it("createLoanBalance", () => {
    const frozen = loan();
    const before = structuredClone(frozen);
    expect(createLoanBalance(frozen, "2030-01-31", m(5), "2030-02-10").ok).toBe(true);
    expect(frozen).toEqual(before);
  });

  it("readLoanBalances: documents out of order stay as they are", () => {
    const documents = deepFreeze([
      doc("2030-03-31", 900_000),
      doc("2030-01-31", 5),
      doc("2030-01-31", 1_100_000),
      doc("2030-02-28", null),
    ]);
    const before = structuredClone(documents);
    const result = readLoanBalances(loan(), documents);
    expect(result).toStrictEqual({ ok: true, value: [JAN, MAR] });
    expect(documents).toStrictEqual(before);
  });

  it("latestLoanBalance and yearEndLoanBalance", () => {
    const list = balances();
    expect(latestLoanBalance(list, "2030-03-01")).toStrictEqual(FEB);
    expect(yearEndLoanBalance(loan(), list, 2030)).toBeNull();
    expect(list).toStrictEqual([JAN, FEB, MAR]);
  });

  it("compareLoanBalances, also the facts index", () => {
    const facts = fyIndex();
    const before = structuredClone(allFacts(facts));
    const list = balances();
    const frozen = loan();
    const loanBefore = structuredClone(frozen);
    expect(compareLoanBalances(frozen, list, facts)).toHaveLength(3);
    expect(list).toStrictEqual([JAN, FEB, MAR]);
    expect(frozen).toEqual(loanBefore);
    expect(allFacts(facts)).toEqual(before);
  });
});
