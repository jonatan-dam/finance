// T143 loans: createLoanBalance (src/loans/SPEC.md § Entry rules; acceptance criteria MB2 and MB3, examples
// MN1 to MN9). Loan C, `today` 2030-02-10. Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { IsoDate } from "../config/index.js";
import type { Money } from "../core/index.js";
import { createLoanBalance } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { LOAN_C } from "../../tests/helpers/monthly-balances.js";

const TODAY = "2030-02-10";

/** The result for Loan C; `balance` can be a value that is no Money. */
const enter = (day: IsoDate, balance: unknown, today: IsoDate = TODAY) =>
  createLoanBalance(LOAN_C, day, balance as Money | null, today);

// toStrictEqual also fails on a key more, a key with undefined, and −0 in place of 0.
const accepted = (day: IsoDate, balance: number | null) => ({
  ok: true,
  value: { version: 1, loanId: "loan-c", day, balance: balance === null ? null : m(balance) },
});
const INVALID_BALANCE = { ok: false, error: { kind: "invalid-input", field: "balance" } };
const INVALID_DAY = { ok: false, error: { kind: "invalid-input", field: "day" } };
const IN_FUTURE = { ok: false, error: { kind: "day-in-future" } };

describe("MB2 a new entry gives the document to store, with exactly its four keys", () => {
  const cases: [string, IsoDate, number | null][] = [
    ["MN1 a balance on an earlier day", "2030-01-31", 1_100_000],
    ["MN2 today as the day, and 0 as the balance", "2030-02-10", 0],
    ["MN3 null withdraws the day", "2030-01-31", null],
    ["MN4 a day before start_date", "2029-12-15", 1_200_000],
    ["the largest Money", "2030-01-31", Number.MAX_SAFE_INTEGER],
    ["today can be withdrawn too", "2030-02-10", null],
    ["there is no lower limit for the day", "1970-01-01", 1],
    ["29 February of a leap year", "2028-02-29", 1],
  ];
  for (const [name, day, balance] of cases)
    it(name, () => {
      expect(enter(day, balance)).toStrictEqual(accepted(day, balance));
    });

  it("loanId is the id of the loan that was passed", () => {
    const loan = { ...LOAN_C, id: "loan-other" };
    expect(createLoanBalance(loan, "2030-01-31", m(5), TODAY)).toStrictEqual({
      ok: true,
      value: { version: 1, loanId: "loan-other", day: "2030-01-31", balance: m(5) },
    });
  });
});

describe("MB3 a refused entry gives the first error of the table, with no key but kind and field", () => {
  const cases: [string, IsoDate, unknown, object][] = [
    ["MN5 balance −1", "2030-01-31", -1, INVALID_BALANCE],
    ["MN5 balance 0.5", "2030-01-31", 0.5, INVALID_BALANCE],
    ["MN5 balance −0", "2030-01-31", -0, INVALID_BALANCE],
    ["MN5 balance as a text", "2030-01-31", "1100000", INVALID_BALANCE],
    ["MN5 balance undefined", "2030-01-31", undefined, INVALID_BALANCE],
    ["balance above the safe range", "2030-01-31", Number.MAX_SAFE_INTEGER + 1, INVALID_BALANCE],
    ["MN6 day 2030-02-30", "2030-02-30", 1_100_000, INVALID_DAY],
    ["MN6 day 2030-1-31", "2030-1-31", 1_100_000, INVALID_DAY],
    ["MN6 an empty day", "", 1_100_000, INVALID_DAY],
    ["29 February of a common year", "2029-02-29", 1_100_000, INVALID_DAY],
    ["an invalid day that is withdrawn", "2030-02-30", null, INVALID_DAY],
    ["an invalid day that sorts after today", "2030-02-31", 1_100_000, INVALID_DAY],
    ["MN7 the day after today", "2030-02-11", 1_100_000, IN_FUTURE],
    ["MN7 the day after today with null", "2030-02-11", null, IN_FUTURE],
    ["MN8 the balance comes before an invalid day", "2030-02-30", -1, INVALID_BALANCE],
    ["MN9 the balance comes before a day in the future", "2030-02-11", -1, INVALID_BALANCE],
  ];
  for (const [name, day, balance, expected] of cases)
    it(name, () => {
      expect(enter(day, balance)).toStrictEqual(expected);
    });
});
