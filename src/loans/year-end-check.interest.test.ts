// T165 loans: the interest of checkLoanYear (src/loans/SPEC.md § The interest; acceptance criteria YC6 to YC10,
// examples YE12 to YE28), and more cases of the same rules. Loan Y and its records are in
// tests/helpers/year-end-check.ts. Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { FactIndex, Label } from "../facts/index.js";
import type { LoanConfig } from "../config/index.js";
import type { LoanDays, LoanYearGap } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { holiday, withDated } from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fact } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { factRateOf } from "../../tests/helpers/index-fy.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, pct } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  factRate,
  indexOf,
  LOAN_F,
  LOAN_Q,
  withConfigRate,
} from "../../tests/helpers/schedule-from-config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  check,
  type Dated,
  debtOf,
  figures,
  inputC,
  inputY,
  interestOf,
  LOAN_Y,
  type LoanRecords,
  unclearRecord,
  withUnknownPayments,
  Y_BALANCES,
  Y_DAYS,
  Y_PAYMENTS,
  yearInput,
  yPaymentsWithout,
} from "../../tests/helpers/year-end-check.js";

const TWELVE_PERCENT = [{ source: "config", annualRate: pct("12") }];

/** An `estimated` element of Loan Y, without a fee. */
const estimated = (interest: number, gaps: readonly LoanYearGap[] = []) => ({
  kind: "estimated",
  loanId: "loan-y",
  interest,
  fee: 0,
  gaps,
  rates: TWELVE_PERCENT,
});
const noEstimate = (gaps: readonly LoanYearGap[]) => ({
  kind: "unknown",
  loanId: "loan-y",
  reason: "no-estimate",
  gaps,
});

const missing = (...days: string[]): LoanYearGap => ({ kind: "missing", days });
const unclear = (records: number): LoanYearGap => ({ kind: "unclear", records });
const undivided = (amount: number): LoanYearGap => ({ kind: "undivided", amount: m(amount) });
const returned = (amount: number): LoanYearGap => ({ kind: "returned", amount: m(amount) });
const notCovered = (days: LoanDays | null, from: string, to: string): LoanYearGap => ({
  kind: "not-covered",
  days,
  needed: { from, to },
});

/** The payment days of 2030 in these months, written `01` to `12`. */
const days2030 = (paymentDay: string, ...months: string[]) =>
  months.map((month) => `2030-${month}-${paymentDay}`);
const ALL_MONTHS = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"];

describe("YC6 gaps: Loan Y, with an interest figure of 222 000", () => {
  const WITHOUT_JUNE = { payments: yPaymentsWithout("06") };
  const UNCLEAR = { unclear: [unclearRecord("2030-06-20"), unclearRecord("2029-12-31")] };
  const WITHOUT_FIRST_BALANCE = { balances: Y_BALANCES.slice(1) };
  const WITH_RETURN: LoanRecords = { returns: [["2030-12-28", 113_000]] };

  function testGaps(
    name: string,
    changes: LoanRecords,
    interest: number,
    gaps: readonly LoanYearGap[],
    difference: number,
  ): void {
    it(name, () => {
      const result = check([inputY(changes)], figures(null, 222_000)).interest;
      expect(result).toStrictEqual({
        loans: [estimated(interest, gaps)],
        estimate: interest,
        complete: false,
        figure: 222_000,
        difference,
      });
    });
  }

  testGaps("YE12 no payment in June", WITHOUT_JUNE, 223_000, [missing("2030-06-20")], 1_000);

  testGaps(
    "YE13 also an unclear record in the year, and one before it that is not counted",
    { ...WITHOUT_JUNE, ...UNCLEAR },
    223_000,
    [missing("2030-06-20"), unclear(1)],
    1_000,
  );

  testGaps(
    "YE14 payments before the first balance are not divided",
    WITHOUT_FIRST_BALANCE,
    75_000,
    [undivided(847_000)],
    -147_000,
  );

  testGaps("YE15 a return after the last payment", WITH_RETURN, 222_000, [returned(113_000)], 0);

  const from = "2030-01-02";
  testGaps(
    "YE16 all five gaps, in the order of the table",
    {
      ...WITHOUT_JUNE,
      ...UNCLEAR,
      ...WITHOUT_FIRST_BALANCE,
      ...WITH_RETURN,
      days: { ...Y_DAYS, from },
    },
    75_000,
    [
      notCovered({ from, to: "2031-01-04" }, "2030-01-01", "2031-01-04"),
      missing("2030-06-20"),
      unclear(1),
      undivided(728_000),
      returned(113_000),
    ],
    -147_000,
  );

  it("unclear records and divisions of another loan give no gap and no interest", () => {
    const mine = inputY({ unclear: [unclearRecord("2030-06-20", ["loan-c"])] });
    // Loan C has a payment for each payment day, one that is not divided, and a return.
    const other = inputC({ balances: [["2030-01-25", 1_100_000]], returns: [["2030-12-28", 1]] });
    if (mine.payments.kind !== "read" || other.payments.kind !== "read")
      throw new Error("the helper makes payments that are read");
    const { divisions } = other.payments;
    expect(new Set(divisions.map((d) => d.kind)).size).toBe(3);
    const withOther = (input: typeof mine) => {
      if (input.payments.kind !== "read") throw new Error("the payments are read");
      const all = [...input.payments.divisions, ...divisions];
      return { ...input, payments: { ...input.payments, divisions: all } };
    };
    expect(interestOf(withOther(mine))).toStrictEqual(estimated(222_000));
    // The June payment of Loan C does not fill the missing one of Loan Y.
    expect(interestOf(withOther(inputY(WITHOUT_JUNE)))).toStrictEqual(
      estimated(223_000, [missing("2030-06-20")]),
    );
  });
});

describe("YC7 needed days", () => {
  it("YE17 the first or the last needed day is not covered, or no day is", () => {
    const cases: (LoanDays | null)[] = [
      { from: "2030-01-01", to: "2031-01-03" },
      { from: "2030-01-02", to: "2031-01-04" },
      null,
    ];
    for (const days of cases)
      expect(interestOf(inputY({ days }))).toStrictEqual(
        estimated(222_000, [notCovered(days, "2030-01-01", "2031-01-04")]),
      );
  });

  it("YE18 a late December payment could still come: not-covered only", () => {
    const days = { from: "2030-01-01", to: "2031-01-03" };
    expect(interestOf(inputY({ payments: yPaymentsWithout("12"), days }))).toStrictEqual(
      estimated(209_000, [notCovered(days, "2030-01-01", "2031-01-04")]),
    );
  });

  it("YE19 all days of the December payment day have passed: missing only", () => {
    expect(interestOf(inputY({ payments: yPaymentsWithout("12") }))).toStrictEqual(
      estimated(209_000, [missing("2030-12-20")]),
    );
  });

  it("YE20 days far before and after the year change nothing: next year's payment days are not needed", () => {
    const days = { from: "2029-06-01", to: "2032-06-30" };
    expect(check([inputY({ days })], figures(1_200_000, 222_000))).toStrictEqual(
      check([inputY()], figures(1_200_000, 222_000)),
    );
    expect(interestOf(inputY({ days }))).toStrictEqual(estimated(222_000));
  });

  /** The interest of Loan Y in 2031, with the balances of YE21 and YE22 unless stated. */
  const in2031 = (payments: Dated, from: string, first = "2030-11-30", loan = LOAN_Y) => {
    const balances: Dated = [
      [first, 100_000],
      ["2031-01-31", 0],
    ];
    const days = { from, to: "2032-01-04" };
    return interestOf(yearInput(loan, { balances, payments, days }), 2031);
  };
  const JANUARY: Dated = [["2031-01-20", 102_000]];

  it("YE21 a payment day of December before the year is needed when the estimate starts before it", () => {
    const from = "2030-12-07";
    expect(in2031(JANUARY, from)).toStrictEqual(
      estimated(2_000, [notCovered({ from, to: "2032-01-04" }, "2030-12-06", "2032-01-04")]),
    );
    expect(in2031(JANUARY, "2030-12-06")).toStrictEqual(estimated(2_000, [missing("2030-12-20")]));
  });

  it("YE22 the December payment is there: no gap", () => {
    const payments: Dated = [
      ["2030-12-20", 11_000],
      ["2031-01-20", 90_900],
    ];
    expect(in2031(payments, "2030-12-06")).toStrictEqual(estimated(900));
  });

  it("payment days on or before the day of the balance that the estimate starts from are not needed", () => {
    // Missing payments from January to November 2030 are covered by `days`, and say nothing about 2031.
    expect(in2031(JANUARY, "2030-01-01")).toStrictEqual(estimated(2_000, [missing("2030-12-20")]));
    expect(in2031([["2031-01-20", 101_000]], "2030-01-01", "2030-12-20")).toStrictEqual(
      estimated(1_000),
    );
    expect(in2031(JANUARY, "2030-01-01", "2030-12-19")).toStrictEqual(
      estimated(2_000, [missing("2030-12-20")]),
    );
  });

  it("the earliest balance counts when the estimates of the year start from several", () => {
    const input = (from: string) =>
      yearInput(LOAN_Y, {
        balances: [
          ["2030-10-31", 300_000],
          ["2031-01-31", 200_000],
          ["2031-02-28", 0],
        ],
        payments: [
          ["2031-01-20", 109_000],
          ["2031-02-20", 102_000],
        ],
        days: { from, to: "2032-01-04" },
      });
    // January: three months of 3 000. February: one month of 2 000.
    expect(interestOf(input("2030-11-05"), 2031)).toStrictEqual(
      estimated(11_000, [missing("2030-11-20", "2030-12-20")]),
    );
    const from = "2030-11-06";
    expect(interestOf(input(from), 2031)).toStrictEqual(
      estimated(11_000, [
        notCovered({ from, to: "2032-01-04" }, "2030-11-05", "2032-01-04"),
        missing("2030-12-20"),
      ]),
    );
  });

  it("a payment day in a full holiday is needed, but is not missing", () => {
    const loan = withDated(LOAN_Y, { holidays: [holiday("2030-12-01", "2030-12-31", "full")] });
    // December adds 1 000 to the balance, so January has 1 % of 101 000.
    const run = (from: string) => in2031(JANUARY, from, "2030-11-30", loan);
    expect(run("2030-12-06")).toStrictEqual(estimated(1_010));
    const from = "2030-12-07";
    expect(run(from)).toStrictEqual(
      estimated(1_010, [notCovered({ from, to: "2032-01-04" }, "2030-12-06", "2032-01-04")]),
    );
  });

  it("the days before the first payment of a term loan do not count, those before a later one do", () => {
    // Payment day 10: the due day of 2029-12-26 is 2030-01-10, and that of the day before is 2029-12-10.
    const run = (start_date: string, from: string) => {
      const loan = { ...LOAN_Y, payment_day: 10, start_date };
      const days = { from, to: "2031-01-04" };
      return interestOf(yearInput(loan, { balances: [["2029-12-31", 0]], days }));
    };
    const zero = { ...estimated(0), rates: [] };
    expect(run("2030-01-01", "2030-01-01")).toStrictEqual(zero);
    expect(run("2029-12-01", "2029-12-26")).toStrictEqual(zero);
    const from = "2029-12-27";
    expect(run("2029-12-01", from)).toStrictEqual(
      noEstimate([notCovered({ from, to: "2031-01-04" }, "2029-12-26", "2031-01-01")]),
    );
  });

  it("1 January of the next year is needed also when the last payment day needs less", () => {
    // Payment day 10: the last day whose due day is 2030-12-10 is 2030-12-25.
    const loan = { ...LOAN_Y, payment_day: 10 };
    const run = (to: string) =>
      interestOf(
        yearInput(loan, { balances: [["2029-12-31", 0]], days: { from: "2030-01-01", to } }),
      );
    expect(run("2031-01-01")).toStrictEqual({ ...estimated(0), rates: [] });
    const days = { from: "2030-01-01", to: "2030-12-31" };
    expect(run("2030-12-31")).toStrictEqual(
      noEstimate([notCovered(days, "2030-01-01", "2031-01-01")]),
    );
  });

  it("the first and the last year: no needed day is after 9999-12-31", () => {
    const shifted = (list: Dated): Dated =>
      list.map(([day, amount]) => [day.replace("2030", "9999"), amount]);
    const run = (to: string) =>
      interestOf(
        yearInput(
          { ...LOAN_Y, start_date: "9999-01-01" },
          {
            balances: shifted(Y_BALANCES),
            payments: shifted(Y_PAYMENTS),
            days: { from: "9999-01-01", to },
          },
        ),
        9999,
      );
    expect(run("9999-12-31")).toStrictEqual(estimated(222_000));
    expect(run("9999-12-30")).toStrictEqual(
      estimated(222_000, [
        notCovered({ from: "9999-01-01", to: "9999-12-30" }, "9999-01-01", "9999-12-31"),
      ]),
    );
    // Loan Y has no payment day in the year 1.
    expect(interestOf(inputY({ days: null }), 1)).toStrictEqual(
      noEstimate([notCovered(null, "0001-01-01", "0002-01-01")]),
    );
  });
});

describe("YC8 unknown, and 0", () => {
  it("YE23 unknown payments: the reason is passed on, there is no estimate, and the debt stays", () => {
    for (const reason of ["not-imported", "not-readable"] as const) {
      const result = check([withUnknownPayments(inputY(), reason)], figures(1_200_000, 222_000));
      expect(result.interest).toStrictEqual({
        loans: [{ kind: "unknown", loanId: "loan-y", reason }],
        estimate: null,
        complete: false,
        figure: 222_000,
        difference: null,
      });
      expect(result.debt).toStrictEqual({
        loans: [
          {
            kind: "entered",
            loanId: "loan-y",
            balance: { loanId: "loan-y", day: "2030-12-31", balance: 1_200_000 },
            recordsAfter: null,
          },
        ],
        total: 1_200_000,
        figure: 1_200_000,
        difference: 0,
      });
    }
  });

  it("YE24 no payments: no-estimate with the 12 payment days, never an interest of 0", () => {
    const result = check([inputY({ payments: [] })], figures(null, 222_000)).interest;
    expect(result).toStrictEqual({
      loans: [noEstimate([missing(...days2030("20", ...ALL_MONTHS))])],
      estimate: null,
      complete: false,
      figure: 222_000,
      difference: null,
    });
  });

  it("YE25 no payment can be divided: no-estimate", () => {
    const input = inputY({ balances: [["2030-12-31", 1_200_000]] });
    expect(interestOf(input)).toStrictEqual(noEstimate([undivided(1_422_000)]));
  });

  it("YE26 a loan that was paid off before the year: 0 without a gap, and no rates", () => {
    const input = inputY({ balances: [["2029-12-31", 0]], payments: [] });
    const result = check([input], figures(0, 0));
    expect(result.interest).toStrictEqual({
      loans: [{ ...estimated(0), rates: [] }],
      estimate: 0,
      complete: true,
      figure: 0,
      difference: 0,
    });
    expect(debtOf(input)).toStrictEqual({
      kind: "entered",
      loanId: "loan-y",
      balance: { loanId: "loan-y", day: "2029-12-31", balance: 0 },
      recordsAfter: 0,
    });
  });

  it("only a return in the year: no-estimate; a payment without interest: estimated with 0", () => {
    const PAID_OFF: Dated = [["2029-12-31", 0]];
    const back = inputY({ balances: PAID_OFF, payments: [], returns: [["2030-02-20", 500]] });
    expect(interestOf(back)).toStrictEqual(noEstimate([returned(500)]));
    const feeOnly = yearInput(
      { ...LOAN_Y, fees_per_payment_ore: m(500) },
      { balances: PAID_OFF, payments: [["2030-02-20", 500]], returns: [["2030-02-25", 500]] },
    );
    expect(interestOf(feeOnly)).toStrictEqual({ ...estimated(0, [returned(500)]), fee: 500 });
  });
});

describe("YC9 the day of the payment decides the year, not its due day", () => {
  it("YE27 the December payment is paid on 2 January", () => {
    const payments: Dated = [...yPaymentsWithout("12"), ["2031-01-02", 113_000]];
    const balances: Dated = [...Y_BALANCES.slice(0, -1), ["2030-12-31", 1_300_000]];
    expect(interestOf(inputY({ payments, balances }))).toStrictEqual(estimated(209_000));
    const next = inputY({
      payments,
      balances: [...balances, ["2031-01-10", 0]],
      days: { from: "2030-01-01", to: "2032-01-04" },
    });
    expect(interestOf(next, 2031)).toStrictEqual(estimated(13_000));
    expect(interestOf(next)).toStrictEqual(estimated(209_000));
  });

  it("payments on 1 January and 31 December are in the year, those a day outside it are not", () => {
    const input = inputY({
      balances: [["2029-12-30", 100_000]],
      payments: [
        ["2029-12-31", 100],
        ["2030-01-01", 200],
        ["2030-12-31", 12_400],
        ["2031-01-01", 400],
      ],
    });
    // The first payments have the due day 2030-01-20 and are interest only. December then has the
    // other 700 of January and eleven months of 1 000, and all of that is paid on 2030-12-31.
    const result = interestOf(input);
    expect(result).toMatchObject({ kind: "estimated", interest: 200 + 11_700 });
    expect(interestOf(input, 2029)).toMatchObject({ kind: "estimated", interest: 100 });
  });
});

describe("YC10 fee and rates", () => {
  const P1 = factRateOf("example.loan_rate.p1", "4.0", "V");
  const P2 = factRateOf("example.loan_rate.p2", "5.0", "L");

  it("YE28 the fees, both rates with id and label, and the payment days before the first balance", () => {
    const loan = { ...LOAN_Q, rate: factRate("example.loan_rate") };
    const run = (from: string) =>
      interestOf(
        yearInput(loan, {
          balances: [
            ["2030-05-31", 1_000_000],
            ["2030-08-31", 0],
          ],
          payments: [
            ["2030-06-15", 255_000],
            ["2030-07-15", 255_000],
            ["2030-08-15", 255_000],
          ],
          days: { from, to: "2031-01-01" },
        }),
      );
    const expected = (gaps: readonly LoanYearGap[]) => ({
      kind: "estimated",
      loanId: "loan-q",
      interest: 7_952,
      fee: 15_000,
      gaps,
      rates: [P1, P2],
    });
    expect(run("2029-12-31")).toStrictEqual(
      expected([missing(...days2030("15", "01", "02", "03", "04", "05"))]),
    );
    const from = "2030-01-01";
    expect(run(from)).toStrictEqual(
      expected([
        notCovered({ from, to: "2031-01-01" }, "2029-12-31", "2031-01-01"),
        missing(...days2030("15", "02", "03", "04", "05")),
      ]),
    );
  });

  /** A series `example.other_rate` with one fact for each `[from, to, percent, label]`. */
  const series = (...periods: [string, string | null, string, Label][]): FactIndex =>
    indexOf(
      periods.map(([applies_from, applies_to, value, label], i) =>
        fact(`example.other_rate.p${String(i + 1)}`, {
          ...{ value, unit: "percent_per_year", label },
          ...{ applies_from, applies_to },
        }),
      ),
    );
  const OTHER: LoanConfig = { ...LOAN_F, rate: factRate("example.other_rate") };
  const ratesOf = (loan: LoanConfig, records: LoanRecords, year: number, facts: FactIndex) => {
    const result = interestOf(yearInput(loan, { ...records, facts }), year, facts);
    if (result?.kind !== "estimated") throw new Error("the example has an estimate");
    return { interest: result.interest, rates: result.rates };
  };

  it("the rates start at the first period of the group, also in the year before, and end with the year", () => {
    const facts = series(
      ["2030-01-01", "2030-11-30", "12", "V"],
      ["2030-12-01", "2031-01-15", "6", "L"],
      ["2031-01-16", "2031-02-15", "24", "U"],
      ["2031-02-16", null, "36", "V"],
    );
    const records: LoanRecords = {
      balances: [["2030-10-31", 1_000_000]],
      payments: [
        ["2030-11-20", 110_000], // 12 % from 2030-10-31: 10 000
        ["2030-12-20", 109_000], // 12 % from 2030-11-21: 9 000
        ["2031-01-20", 104_000], // 6 % from 2030-12-21: 4 000
        ["2031-02-20", 114_000], // 24 % from 2031-01-21: 14 000
      ],
    };
    const p1 = factRateOf("example.other_rate.p1", "12", "V");
    const p2 = factRateOf("example.other_rate.p2", "6", "L");
    const p3 = factRateOf("example.other_rate.p3", "24", "U");
    expect(ratesOf(OTHER, records, 2030, facts)).toStrictEqual({ interest: 19_000, rates: [p1] });
    expect(ratesOf(OTHER, records, 2031, facts)).toStrictEqual({
      interest: 18_000,
      rates: [p1, p2, p3],
    });
  });

  it("a late payment after the balance: its own period comes first, with the rate on the day of the balance", () => {
    const records: LoanRecords = {
      balances: [["2030-07-01", 1_200_000]],
      payments: [
        ["2030-07-02", 105_000], // due 2030-06-20, 5 % on 2030-07-01: 5 000
        ["2030-07-20", 103_667], // 4 % on 2030-06-21, of 1 100 000: 3 667
      ],
    };
    const facts = indexOf([
      fact("example.loan_rate.p1", {
        ...{ value: "4.0", unit: "percent_per_year", label: "V" },
        ...{ applies_from: "2030-01-01", applies_to: "2030-06-30" },
      }),
      fact("example.loan_rate.p2", {
        ...{ value: "5.0", unit: "percent_per_year", label: "L" },
        ...{ applies_from: "2030-07-01", applies_to: "2030-12-31" },
      }),
    ]);
    expect(ratesOf(LOAN_F, records, 2030, facts)).toStrictEqual({
      interest: 8_667,
      rates: [P2, P1],
    });
  });

  it("the balances are taken by day, and a fact that comes again stays at its first place", () => {
    const facts = series(["2030-01-01", "2030-02-28", "12", "L"], ["2030-03-01", null, "24", "V"]);
    const records: LoanRecords = {
      balances: [
        ["2030-01-31", 1_000_000],
        ["2030-02-28", 900_000],
      ],
      payments: [
        ["2030-02-20", 110_000], // 12 % on 2030-01-31: 10 000
        ["2030-03-20", 109_000], // 12 % on 2030-02-28: 9 000
        ["2030-04-20", 116_000], // 24 % on 2030-03-21, of 800 000: 16 000
      ],
    };
    expect(ratesOf(OTHER, records, 2030, facts)).toStrictEqual({
      interest: 35_000,
      rates: [
        factRateOf("example.other_rate.p1", "12", "L"),
        factRateOf("example.other_rate.p2", "24", "V"),
      ],
    });
  });

  it("a period that was already paid can have no rate, or one below 0: it is skipped", () => {
    const loan = { ...OTHER, payment_day: 30 };
    const records: LoanRecords = {
      balances: [["2030-06-29", 1_000_000]],
      payments: [
        ["2030-06-28", 1], // paid before the balance, so June needs no rate on 2030-06-29
        ["2030-07-30", 110_000], // 12 % on 2030-07-01: 10 000
      ],
    };
    const noRate = series(["2030-07-01", null, "12", "U"]);
    expect(ratesOf(loan, records, 2030, noRate)).toStrictEqual({
      interest: 10_000,
      rates: [factRateOf("example.other_rate.p1", "12", "U")],
    });
    const belowZero = series(
      ["2030-06-01", "2030-06-30", "-1", "V"],
      ["2030-07-01", null, "12", "U"],
    );
    expect(ratesOf(loan, records, 2030, belowZero)).toStrictEqual({
      interest: 10_000,
      rates: [factRateOf("example.other_rate.p2", "12", "U")],
    });
  });

  it("a rate of 0 is a rate", () => {
    const facts = series(["2030-01-01", null, "0", "V"]);
    const records: LoanRecords = {
      balances: [["2030-01-31", 1_000_000]],
      payments: [["2030-02-20", 100_000]],
    };
    const p1 = factRateOf("example.other_rate.p1", "0", "V");
    expect(ratesOf(OTHER, records, 2030, facts)).toStrictEqual({ interest: 0, rates: [p1] });
    expect(ratesOf(withConfigRate(OTHER, pct("0")), records, 2030, facts)).toStrictEqual({
      interest: 0,
      rates: [{ source: "config", annualRate: pct("0") }],
    });
  });

  it("a payment after the last estimate adds no rate", () => {
    // The second payment is more than the balance and its interest, so it is not divided.
    const facts = series(["2030-01-01", "2030-02-28", "12", "V"], ["2030-03-01", null, "24", "V"]);
    const records: LoanRecords = {
      balances: [["2030-01-31", 100_000]],
      payments: [
        ["2030-02-20", 51_000],
        ["2030-04-20", 99_000],
      ],
    };
    expect(ratesOf(OTHER, records, 2030, facts)).toStrictEqual({
      interest: 1_000,
      rates: [factRateOf("example.other_rate.p1", "12", "V")],
    });
  });
});
