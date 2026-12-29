// T143 loans: readLoanBalances (src/loans/SPEC.md § Stored documents; acceptance criteria MB4 and MB5,
// examples MR1 to MR7). Loan C; the documents stand in the order in which they were added. Every value is
// synthetic.
import { describe, expect, it } from "vitest";
import type { LoanBalance, LoanBalanceDocument } from "./index.js";
import { readLoanBalances } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, doc, LOAN_C } from "../../tests/helpers/monthly-balances.js";

describe("MB4 for each day the document that was added last counts, and the list rises by day", () => {
  const cases: [string, LoanBalanceDocument[], LoanBalance[]][] = [
    ["MR1 no documents", [], []],
    [
      "MR2 two days",
      [doc("2030-01-31", 1_100_000), doc("2030-02-28", 1_000_000)],
      [bal("2030-01-31", 1_100_000), bal("2030-02-28", 1_000_000)],
    ],
    [
      "MR3 a day entered again",
      [doc("2030-01-31", 110_000), doc("2030-01-31", 1_100_000)],
      [bal("2030-01-31", 1_100_000)],
    ],
    [
      "MR4 earlier days are put in their place, and two days in one month both count",
      [doc("2030-02-28", 1_000_000), doc("2030-01-31", 1_100_000), doc("2030-02-10", 1_100_000)],
      [bal("2030-01-31", 1_100_000), bal("2030-02-10", 1_100_000), bal("2030-02-28", 1_000_000)],
    ],
    [
      "MR5 a withdrawn day",
      [
        doc("2030-01-31", 1_100_000),
        doc("2030-02-05", 1_000_000),
        doc("2030-02-05", null),
        doc("2030-02-28", 1_000_000),
      ],
      [bal("2030-01-31", 1_100_000), bal("2030-02-28", 1_000_000)],
    ],
    [
      "MR6 a day entered again after it was withdrawn, and a withdrawal of a day without a balance",
      [
        doc("2030-01-31", 1_100_000),
        doc("2030-01-31", null),
        doc("2030-01-31", 1_090_000),
        doc("2030-03-31", null),
      ],
      [bal("2030-01-31", 1_090_000)],
    ],
    [
      "a balance of 0 counts, and is no withdrawal",
      [doc("2030-01-31", 5), doc("2030-01-31", 0)],
      [bal("2030-01-31", 0)],
    ],
    [
      "a day far in the future is not an error",
      [doc("9999-12-31", Number.MAX_SAFE_INTEGER)],
      [bal("9999-12-31", Number.MAX_SAFE_INTEGER)],
    ],
  ];
  for (const [name, documents, expected] of cases)
    it(name, () => {
      // Exactly the keys loanId, day and balance in each element.
      expect(readLoanBalances(LOAN_C, documents)).toStrictEqual({ ok: true, value: expected });
    });
});

describe("MB5 one document that is not valid gives exactly stored-invalid", () => {
  const VALID = doc("2030-01-31", 1_100_000);
  const without = (key: keyof LoanBalanceDocument) =>
    Object.fromEntries(Object.entries(VALID).filter(([name]) => name !== key));
  const cases: [string, unknown][] = [
    ["MR7 null", null],
    ["MR7 an empty list", []],
    ["MR7 a text", "x"],
    ["MR7 version 2", { ...VALID, version: 2 }],
    ["MR7 no version", without("version")],
    ["MR7 no balance", without("balance")],
    ["MR7 an extra key", { ...VALID, rate: "4.0" }],
    ["MR7 another loan", { ...VALID, loanId: "loan-x" }],
    ["MR7 a day that is no date", { ...VALID, day: "2030-02-30" }],
    ["MR7 balance −1", { ...VALID, balance: -1 }],
    ["MR7 balance 0.5", { ...VALID, balance: 0.5 }],
    ["MR7 balance as a text", { ...VALID, balance: "1100000" }],
    ["no loanId", without("loanId")],
    ["no day", without("day")],
    ["version as a text", { ...VALID, version: "1" }],
    ["balance undefined", { ...VALID, balance: undefined }],
    ["balance above the safe range", { ...VALID, balance: Number.MAX_SAFE_INTEGER + 1 }],
    ["a list that carries the four keys", Object.assign([], VALID)],
  ];
  const INVALID = { ok: false, error: { kind: "stored-invalid" } };
  for (const [name, document] of cases)
    it(`${name}: also when a valid document for the same day was added later or before`, () => {
      expect(readLoanBalances(LOAN_C, [document, VALID])).toStrictEqual(INVALID);
      expect(readLoanBalances(LOAN_C, [VALID, document])).toStrictEqual(INVALID);
      expect(readLoanBalances(LOAN_C, [document])).toStrictEqual(INVALID);
    });
});
