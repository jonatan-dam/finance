// T147 loans: divideLoanPayments (src/loans/SPEC.md § Division rules; acceptance criteria LP6 to LP8, examples
// PS1 to PS20), and more cases of the same rules. An estimate is written `[fee, interest, principal,
// balanceAfter]`. Index FY as in T035. Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { LoanConfig } from "../config/index.js";
import { divideLoanPayments } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { extra, holiday, withDated } from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fyIndex, LOAN_G } from "../../tests/helpers/index-fy.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, LOAN_C } from "../../tests/helpers/monthly-balances.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type DivisionExample,
  divisionExample,
  LOAN_Q12,
  paid,
  PS1,
  PS15,
  PS7,
} from "../../tests/helpers/payment-detection.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  factRate,
  LOAN_F,
  LOAN_Q,
  loanFWithPrefix,
} from "../../tests/helpers/schedule-from-config.js";

const FY = fyIndex();

type Balances = DivisionExample["balances"];
type Rows = DivisionExample["rows"];

function testExample(name: string, example: DivisionExample): void {
  it(name, () => {
    const { balances, payments, divisions } = divisionExample(example);
    expect(divideLoanPayments(example.loan, balances, payments, FY)).toStrictEqual(divisions);
  });
}

const testRows = (name: string, loan: LoanConfig, balances: Balances, rows: Rows): void => {
  testExample(name, { loan, balances, rows });
};

/** Loan C with a holiday in February 2030. */
const februaryHoliday = (kind: "full" | "principal"): LoanConfig =>
  withDated(LOAN_C, { holidays: [holiday("2030-02-01", "2030-02-28", kind)] });

const withFee = (loan: LoanConfig, fee: number): LoanConfig => ({
  ...loan,
  fees_per_payment_ore: m(fee),
});

const JAN_10: Balances = [["2030-01-10", 1_200_000]];
const JAN_31: Balances = [["2030-01-31", 1_100_000]];

describe("LP6 division: which balance and which period", () => {
  testExample("PS1 two payments on time", PS1);

  testRows(
    "PS2 a late payment after the balance was entered",
    LOAN_C,
    [["2030-01-21", 1_200_000]],
    [
      ["2030-01-22", 112_000, [0, 12_000, 100_000, 1_100_000]],
      ["2030-02-20", 111_000, [0, 11_000, 100_000, 1_000_000]],
    ],
  );

  testRows(
    "PS3 an early payment before a balance: its period is already paid",
    LOAN_C,
    [
      ["2030-01-31", 1_100_000],
      ["2030-02-19", 1_000_000],
    ],
    [
      ["2030-02-18", 111_000, [0, 11_000, 100_000, 1_000_000]],
      ["2030-03-20", 110_000, [0, 10_000, 100_000, 900_000]],
    ],
  );

  const ps4: DivisionExample = {
    loan: LOAN_C,
    balances: [
      ["2030-01-10", 1_200_000],
      ["2030-01-20", 1_100_000],
    ],
    rows: [
      ["2030-01-20", 112_000, [0, 12_000, 100_000, 1_100_000]],
      ["2030-01-28", 50_000, [0, 0, 50_000, 1_050_000]],
      ["2030-02-20", 110_500, [0, 10_500, 100_000, 950_000]],
    ],
  };
  testExample("PS4 a payment on the day of a balance, and an extra one after it", ps4);
  it("PS4 the payment on the day of a balance starts from the balance before it", () => {
    const { balances, payments } = divisionExample(ps4);
    const froms = divideLoanPayments(LOAN_C, balances, payments, FY).map((d) =>
      d.kind === "estimated" ? d.from.day : d.kind,
    );
    expect(froms).toEqual(["2030-01-10", "2030-01-20", "2030-01-20"]);
  });

  testRows("PS5 three payments in one period", LOAN_C, JAN_10, [
    ["2030-01-12", 8_000, [0, 8_000, 0, 1_200_000]],
    ["2030-01-20", 104_000, [0, 4_000, 100_000, 1_100_000]],
    ["2030-01-31", 50_000, [0, 0, 50_000, 1_050_000]],
  ]);

  testRows("PS6 a missing payment leaves its interest to the next one", LOAN_C, JAN_31, [
    ["2030-03-20", 122_000, [0, 22_000, 100_000, 1_000_000]],
  ]);

  testRows(
    "a second payment of a period that was paid before the balance is principal only",
    withFee(LOAN_C, 5_000),
    [
      ["2030-01-10", 1_200_000],
      ["2030-01-21", 1_100_000],
    ],
    [
      ["2030-01-20", 117_000, [5_000, 12_000, 100_000, 1_100_000]],
      ["2030-01-22", 50_000, [0, 0, 50_000, 1_050_000]],
      ["2030-02-20", 115_500, [5_000, 10_500, 100_000, 950_000]],
    ],
  );

  testRows(
    "a payment on the day of the balance makes its later period paid",
    LOAN_C,
    [["2030-02-18", 1_000_000]],
    [
      ["2030-02-18", 111_000, "no-balance"],
      ["2030-03-20", 110_000, [0, 10_000, 100_000, 900_000]],
    ],
  );

  testRows(
    "a return before the balance does not make its period paid",
    LOAN_C,
    [["2030-02-15", 1_100_000]],
    [
      ["2030-02-10", 111_000, "return"],
      ["2030-02-20", 111_000, [0, 11_000, 100_000, 1_000_000]],
    ],
  );

  testRows(
    "a balance before the first payment of the loan: one month's interest until then",
    LOAN_C,
    [["2029-06-30", 1_200_000]],
    [["2030-01-20", 112_000, [0, 12_000, 100_000, 1_100_000]]],
  );

  it("payments on other loans are ignored, also for the question which periods are paid", () => {
    const { balances, payments, divisions } = divisionExample({
      loan: LOAN_C,
      balances: [["2030-02-15", 1_100_000]],
      rows: [["2030-02-20", 111_000, [0, 11_000, 100_000, 1_000_000]]],
    });
    const other = { ...LOAN_C, id: "loan-b" };
    const all = [
      paid(other, "2030-02-14", 111_000),
      paid(other, "2030-02-19", 1, "return"),
      ...payments,
      paid(other, "2030-02-21", 111_000),
    ];
    expect(divideLoanPayments(LOAN_C, balances, all, FY)).toStrictEqual(divisions);
  });

  it("no payments give an empty list, with and without balances", () => {
    expect(divideLoanPayments(LOAN_C, [], [], FY)).toStrictEqual([]);
    expect(divideLoanPayments(LOAN_C, [bal("2030-01-10", 5)], [], FY)).toStrictEqual([]);
  });
});

describe("LP7 division: fee, rates and holidays", () => {
  testExample("PS7 the fee comes first", PS7);

  testRows(
    "PS8 payments that are too small: the rest of the interest is owed later, without interest on it",
    LOAN_Q12,
    [["2030-05-31", 1_000_000]],
    [
      ["2030-06-15", 3_000, [3_000, 0, 0, 1_000_000]],
      ["2030-06-20", 9_000, [2_000, 7_000, 0, 1_000_000]],
      ["2030-07-15", 255_000, [5_000, 13_000, 237_000, 763_000]],
    ],
  );

  testRows(
    "PS9 a rate that changes: 5 % from the third payment",
    { ...LOAN_Q, rate: factRate("example.loan_rate") },
    [["2030-05-31", 1_000_000]],
    [
      ["2030-06-15", 255_000, [5_000, 3_333, 246_667, 753_333]],
      ["2030-07-15", 255_000, [5_000, 2_511, 247_489, 505_844]],
      ["2030-08-15", 255_000, [5_000, 2_108, 247_892, 257_952]],
    ],
  );

  testRows(
    "PS10 a full holiday adds the interest to the balance",
    februaryHoliday("full"),
    JAN_31,
    [["2030-03-20", 111_110, [0, 11_110, 100_000, 1_011_000]]],
  );

  testRows(
    "PS11 a principal holiday is paid with the interest",
    februaryHoliday("principal"),
    JAN_31,
    [["2030-02-20", 11_000, [0, 11_000, 0, 1_100_000]]],
  );

  testRows("PS18 a full holiday with a fee", withFee(februaryHoliday("full"), 5_000), JAN_31, [
    ["2030-02-20", 5_000, [5_000, 0, 0, 1_111_000]],
    ["2030-03-20", 117_110, [5_000, 11_110, 101_000, 1_010_000]],
  ]);

  testRows(
    "PS19 a full holiday with a fee and an extra payment",
    withDated(withFee(februaryHoliday("full"), 5_000), { extras: [extra("2030-02-20", 50_000)] }),
    JAN_31,
    [
      ["2030-02-20", 55_000, [5_000, 0, 50_000, 1_061_000]],
      ["2030-03-20", 112_065, [5_000, 10_610, 96_455, 964_545]],
    ],
  );

  testRows(
    "a fee that a period leaves owed is dropped, and its interest is not",
    LOAN_Q12,
    [["2030-05-31", 1_000_000]],
    [["2030-07-15", 255_000, [5_000, 20_000, 230_000, 770_000]]],
  );

  testRows(
    "interest that a missing payment left owed goes into the balance at the next full holiday",
    withDated(LOAN_C, { holidays: [holiday("2030-03-01", "2030-03-31", "full")] }),
    JAN_31,
    // 11 000 for February and 11 000 for March are added; April's interest is 1 % of 1 122 000.
    [["2030-04-20", 111_220, [0, 11_220, 100_000, 1_022_000]]],
  );

  testRows(
    "a full holiday whose period was paid before the balance adds nothing",
    februaryHoliday("full"),
    [["2030-02-15", 1_000_000]],
    [
      ["2030-02-14", 5_000, "no-balance"],
      ["2030-03-20", 110_000, [0, 10_000, 100_000, 900_000]],
    ],
  );

  for (const [interest_rounding, interest] of [
    ["floor", 3_333],
    ["ceil", 3_334],
  ] as const)
    testRows(
      `interest_rounding ${interest_rounding} rounds the interest`,
      { ...LOAN_F, interest_rounding },
      [["2030-01-10", 1_000_000]],
      [["2030-01-20", 100_000, [0, interest, 100_000 - interest, 900_000 + interest]]],
    );
});

describe("LP8 not divided, and the next balance starts the estimate afresh", () => {
  testRows(
    "PS12 no balance before the payment",
    LOAN_C,
    [["2030-01-20", 1_100_000]],
    [
      ["2030-01-20", 112_000, "no-balance"],
      ["2030-02-20", 111_000, [0, 11_000, 100_000, 1_000_000]],
    ],
  );

  testRows(
    "PS13 no rate on the day of the balance",
    LOAN_F,
    [
      ["2029-12-31", 1_200_000],
      ["2030-02-25", 1_000_000],
    ],
    [
      ["2030-01-20", 104_000, "no-rate"],
      ["2030-02-20", 104_000, "no-rate"],
      ["2030-03-20", 103_333, [0, 3_333, 100_000, 900_000]],
    ],
  );

  const DEC_31: Balances = [["2030-12-31", 700_000]];
  testRows("PS14 no rate from the second period on", LOAN_G, DEC_31, [
    ["2031-01-20", 102_917, [0, 2_917, 100_000, 600_000]],
    ["2031-02-20", 102_500, "no-rate"],
  ]);

  testExample("PS15 payments after a return", PS15);

  const NOV_25: Balances = [["2030-11-25", 100_000]];
  testRows("PS16 a payment after the balance is 0", LOAN_C, NOV_25, [
    ["2030-12-20", 101_000, [0, 1_000, 100_000, 0]],
    ["2031-01-20", 5_000, "above-balance"],
  ]);

  testRows("PS17 a payment that is 1 øre more than the balance and the interest", LOAN_C, NOV_25, [
    ["2030-12-20", 101_001, "above-balance"],
  ]);

  testRows("PS20 a return before the payment that has no rate", LOAN_G, DEC_31, [
    ["2031-01-20", 102_917, [0, 2_917, 100_000, 600_000]],
    ["2031-02-18", 102_917, "return"],
    ["2031-02-20", 102_500, "after-return"],
  ]);

  testRows("PS20 a return after a payment that has no rate", LOAN_G, DEC_31, [
    ["2031-01-20", 102_917, [0, 2_917, 100_000, 600_000]],
    ["2031-02-20", 102_500, "no-rate"],
    ["2031-02-25", 102_500, "return"],
    ["2031-03-20", 102_083, "no-rate"],
  ]);

  testRows(
    "above-balance stays the reason, for a payment that would fit and after a return, until the next balance",
    LOAN_C,
    [
      ["2030-11-25", 100_000],
      ["2031-02-25", 50_000],
    ],
    [
      ["2030-12-20", 101_001, "above-balance"],
      ["2031-01-20", 500, "above-balance"],
      ["2031-01-25", 500, "return"],
      ["2031-02-20", 500, "above-balance"],
      ["2031-03-20", 1_500, [0, 500, 1_000, 49_000]],
    ],
  );

  testRows(
    "a return without a balance before it is a return",
    LOAN_C,
    [],
    [
      ["2030-01-20", 112_000, "return"],
      ["2030-02-20", 111_000, "no-balance"],
    ],
  );

  testRows(
    "a rate is not carried on, and one that is found later does not help: no rate in a period without a payment",
    loanFWithPrefix("example.step_rate"),
    [["2030-03-31", 900_000]],
    [
      ["2030-04-20", 103_000, [0, 3_000, 100_000, 800_000]],
      // The rate is unknown on 2030-04-21, 2030-05-21 and 2030-06-21, and known on 2030-07-21.
      ["2030-08-20", 100_000, "no-rate"],
    ],
  );

  testRows(
    "a rate below 0 counts as none",
    loanFWithPrefix("example.neg_later"),
    [["2030-06-30", 600_000]],
    [
      ["2030-07-20", 102_000, [0, 2_000, 100_000, 500_000]],
      ["2030-08-20", 100_000, "no-rate"],
    ],
  );

  for (const prefix of [
    "example.missing",
    "example.flat_rate",
    "example.open_rate",
    "example.neg_rate",
  ])
    testRows(`no usable rate from ${prefix}`, loanFWithPrefix(prefix), JAN_10, [
      ["2030-01-20", 104_000, "no-rate"],
    ]);

  testRows(
    "no rate is looked up while the balance is 0: a payment of the fee is divided",
    withFee(loanFWithPrefix("example.missing"), 5_000),
    [["2030-01-10", 0]],
    [
      ["2030-01-20", 5_000, [5_000, 0, 0, 0]],
      ["2030-02-20", 5_001, "above-balance"],
    ],
  );

  testRows(
    "no rate is looked up for a period that was paid before the balance",
    { ...loanFWithPrefix("example.step_rate"), payment_day: 30 },
    // The rate is unknown on 2030-06-27 and 6 % on 2030-07-01, the day after the payment day.
    [["2030-06-27", 600_000]],
    [
      ["2030-06-25", 100_000, "no-balance"],
      ["2030-07-30", 103_000, [0, 3_000, 100_000, 500_000]],
    ],
  );
});
