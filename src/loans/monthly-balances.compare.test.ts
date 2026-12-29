// T143 loans: compareLoanBalances (src/loans/SPEC.md § Comparison rules; acceptance criteria MB8 to MB11,
// examples MC1 to MC28). Index FY as in T035. Loan C has the tolerance 5 000, every other loan 0. Every
// value is synthetic.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { LoanScheduleError, RateStep } from "./index.js";
import { compareLoanBalances, loanScheduleFromConfig } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { extra, holiday, withDated } from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fyIndex, LOAN_G, RATES, step } from "../../tests/helpers/index-fy.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, pct } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, LOAN_C, LOAN_C31 } from "../../tests/helpers/monthly-balances.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  LOAN_F,
  LOAN_Q,
  loanFWithPrefix,
  withConfigRate,
} from "../../tests/helpers/schedule-from-config.js";

const FY = fyIndex();

/** A balance as the SPEC writes it: `day: balance`. */
type Entry = readonly [day: IsoDate, balance: number];

/** What the SPEC states of a `compared` element. */
type Stated = {
  readonly rows: number;
  readonly expected: number;
  readonly difference: number;
  readonly large: boolean;
  readonly rateSteps: readonly RateStep[];
};

type Example = readonly [name: string, loan: LoanConfig, from: Entry, b: Entry, stated: Stated];

/** The one step of a loan with a config rate of 12 %. */
const CONFIG_12 = [step(1, { source: "config", annualRate: pct("12") })];

/** No difference; the steps are those of a loan with the config rate 12 %. */
const equal = (rows: number, expected: number): Stated => ({
  rows,
  expected,
  difference: 0,
  large: false,
  rateSteps: rows === 0 ? [] : CONFIG_12,
});

/** The two elements of a comparison of two balances. */
function comparedPair(loan: LoanConfig, from: Entry, b: Entry, stated: Stated): object[] {
  const first = bal(...from, loan);
  return [
    { kind: "first", balance: first },
    {
      kind: "compared",
      balance: bal(...b, loan),
      from: first,
      rows: stated.rows,
      expected: m(stated.expected),
      difference: m(stated.difference),
      large: stated.large,
      rateSteps: stated.rateSteps,
    },
  ];
}

/** The result for the entries of a loan. */
const run = (loan: LoanConfig, ...entries: Entry[]) =>
  compareLoanBalances(
    loan,
    entries.map((e) => bal(...e, loan)),
    FY,
  );

function testExamples(examples: readonly Example[]): void {
  for (const [name, loan, from, b, stated] of examples)
    it(name, () => {
      expect(run(loan, from, b)).toStrictEqual(comparedPair(loan, from, b, stated));
    });
}

describe("MB8 payment days: rows, expected and difference", () => {
  const JAN_10: Entry = ["2030-01-10", 1_200_000];
  const JAN_20: Entry = ["2030-01-20", 1_100_000];
  const JAN_31: Entry = ["2030-01-31", 1_100_000];
  testExamples([
    ["MC1 a payment day between", LOAN_C, JAN_10, ["2030-01-31", 1_100_000], equal(1, 1_100_000)],
    ["MC2 b on the payment day", LOAN_C, JAN_10, ["2030-01-20", 1_100_000], equal(1, 1_100_000)],
    ["MC3 b the day before it", LOAN_C, JAN_10, ["2030-01-19", 1_200_000], equal(0, 1_200_000)],
    [
      "MC4 from on the payment day, b the day before the next",
      LOAN_C,
      JAN_20,
      ["2030-02-19", 1_100_000],
      equal(0, 1_100_000),
    ],
    [
      "MC4 from on the payment day, b on the next",
      LOAN_C,
      JAN_20,
      ["2030-02-20", 1_000_000],
      equal(1, 1_000_000),
    ],
    [
      "MC5 payment day 31: 27 February",
      LOAN_C31,
      JAN_31,
      ["2030-02-27", 1_100_000],
      equal(0, 1_100_000),
    ],
    [
      "MC5 payment day 31: 28 February",
      LOAN_C31,
      JAN_31,
      ["2030-02-28", 1_000_000],
      equal(1, 1_000_000),
    ],
    ["MC6 payment day 31: 29 April", LOAN_C31, JAN_31, ["2030-04-29", 900_000], equal(2, 900_000)],
    ["MC6 payment day 31: 30 April", LOAN_C31, JAN_31, ["2030-04-30", 800_000], equal(3, 800_000)],
    [
      "MC7 several months, and a large difference",
      LOAN_C,
      JAN_10,
      ["2030-04-25", 815_000],
      { ...equal(4, 800_000), difference: 15_000, large: true },
    ],
    [
      "MC8 both before the first payment",
      LOAN_C,
      ["2029-06-15", 1_200_000],
      ["2029-12-31", 1_200_000],
      equal(0, 1_200_000),
    ],
  ]);
});

describe("MB9 interest, rates and holidays: the stated results, with the steps of the counted rows only", () => {
  const LOAN_Q12 = withConfigRate(LOAN_Q, pct("12"));
  /** Loan Q with the fact rate of series example.loan_rate (V10). */
  const LOAN_Q_FACT: LoanConfig = {
    ...LOAN_Q,
    rate: { source: "fact", fact_prefix: "example.loan_rate" },
  };
  const MAY_31: Entry = ["2030-05-31", 1_000_000];
  const JAN_31: Entry = ["2030-01-31", 1_100_000];
  const FEB_28: Entry = ["2030-02-28", 1_100_000];
  const inFebruary = (kind: "full" | "principal") =>
    withDated(LOAN_C, { holidays: [holiday("2030-02-01", "2030-02-28", kind)] });
  testExamples([
    [
      "MC9 a fixed payment with interest; the fee has no effect",
      LOAN_Q12,
      MAY_31,
      ["2030-07-15", 517_600],
      equal(2, 517_600),
    ],
    [
      "MC10 two rows at the first rate: a later step is left out",
      LOAN_Q_FACT,
      MAY_31,
      ["2030-07-31", 506_000],
      {
        rows: 2,
        expected: 505_844,
        difference: 156,
        large: true,
        rateSteps: [step(1, RATES.p1)],
      },
    ],
    [
      "MC10 three rows, the third at the next rate: its step is in",
      LOAN_Q_FACT,
      MAY_31,
      ["2030-08-15", 257_952],
      { ...equal(3, 257_952), rateSteps: [step(1, RATES.p1), step(3, RATES.p2)] },
    ],
    [
      "MC11 a rate that is carried on is shown",
      LOAN_G,
      ["2030-06-15", 1_200_000],
      ["2031-02-28", 400_000],
      {
        ...equal(8, 400_000),
        rateSteps: [
          step(1, RATES.p1),
          step(2, RATES.p2),
          step(8, RATES.p2, { reason: "no-period" }),
        ],
      },
    ],
    [
      "MC12 a full holiday: the interest is added",
      inFebruary("full"),
      JAN_31,
      FEB_28,
      { ...equal(1, 1_111_000), difference: -11_000, large: true },
    ],
    [
      "MC13 a principal holiday: the balance stays",
      inFebruary("principal"),
      JAN_31,
      FEB_28,
      equal(1, 1_100_000),
    ],
  ]);
});

describe("MB10 extras: one after from.day and up to b.day is counted once", () => {
  const withExtras = (...extras: Entry[]) =>
    withDated(LOAN_C, { extras: extras.map((e) => extra(...e)) });
  const LOAN_CX = withExtras(["2030-03-25", 200_000]);
  const FEB_28: Entry = ["2030-02-28", 1_000_000];
  testExamples([
    ["MC14 b before the extra", LOAN_CX, FEB_28, ["2030-03-24", 900_000], equal(1, 900_000)],
    ["MC15 b on its day", LOAN_CX, FEB_28, ["2030-03-25", 700_000], equal(1, 700_000)],
    ["MC15 b some days after it", LOAN_CX, FEB_28, ["2030-03-31", 700_000], equal(1, 700_000)],
    [
      "MC15 b the day before the next payment day",
      LOAN_CX,
      FEB_28,
      ["2030-04-19", 700_000],
      equal(1, 700_000),
    ],
    [
      "MC16 b on the next payment day: the extra is on row 2",
      LOAN_CX,
      FEB_28,
      ["2030-04-20", 600_000],
      equal(2, 600_000),
    ],
    [
      "MC17 from after the extra: it is not counted again",
      LOAN_CX,
      ["2030-03-31", 700_000],
      ["2030-04-20", 622_222],
      equal(1, 622_222),
    ],
    [
      "MC18 an extra on the payment day",
      withExtras(["2030-03-20", 200_000]),
      FEB_28,
      ["2030-03-20", 700_000],
      equal(1, 700_000),
    ],
    [
      "MC19 an extra above the balance: expected is 0",
      withExtras(["2030-03-25", 5_000_000]),
      FEB_28,
      ["2030-03-31", 0],
      equal(1, 0),
    ],
    [
      "rows 0: an extra after from.day",
      LOAN_CX,
      ["2030-03-24", 900_000],
      ["2030-03-31", 700_000],
      equal(0, 700_000),
    ],
    [
      "rows 0: an extra on from.day is in from.balance already",
      LOAN_CX,
      ["2030-03-25", 700_000],
      ["2030-03-31", 700_000],
      equal(0, 700_000),
    ],
    [
      "two late extras are both subtracted",
      withExtras(["2030-03-25", 200_000], ["2030-03-28", 100_000]),
      FEB_28,
      ["2030-03-31", 600_000],
      equal(1, 600_000),
    ],
    [
      "two late extras whose sum is above the safe range: 0, and nothing is thrown",
      withExtras(["2030-03-25", Number.MAX_SAFE_INTEGER], ["2030-03-28", Number.MAX_SAFE_INTEGER]),
      FEB_28,
      ["2030-03-31", 0],
      equal(1, 0),
    ],
  ]);
});

describe("MB11 the first balance, no forecast, an ended loan and the tolerance", () => {
  const LOAN_MISSING = loanFWithPrefix("example.missing");
  const UNKNOWN_SERIES: LoanScheduleError = {
    kind: "rate-unavailable",
    reason: "unknown-series",
    prefix: "example.missing",
  };

  /** Checks a `no-forecast` element: the stated error, which is the one of loanScheduleFromConfig. */
  function expectNoForecast(
    element: unknown,
    loan: LoanConfig,
    from: Entry,
    b: Entry,
    error: LoanScheduleError,
  ): void {
    const start = bal(...from, loan);
    expect(element).toStrictEqual({
      kind: "no-forecast",
      balance: bal(...b, loan),
      from: start,
      error,
    });
    expect(loanScheduleFromConfig(loan, start.balance, start.day, FY)).toStrictEqual({
      ok: false,
      error,
    });
  }

  it("MC20 one balance gives first; no balances give an empty list", () => {
    expect(run(LOAN_C, ["2030-01-10", 1_200_000])).toStrictEqual([
      { kind: "first", balance: bal("2030-01-10", 1_200_000) },
    ]);
    expect(run(LOAN_C)).toStrictEqual([]);
  });

  it("MC21 a series that does not exist: first, then no-forecast with rate-unavailable", () => {
    const [from, b]: [Entry, Entry] = [
      ["2030-01-10", 1_200_000],
      ["2030-01-31", 1_100_000],
    ];
    const result = run(LOAN_MISSING, from, b);
    expect(result).toHaveLength(2);
    expect(result[0]).toStrictEqual({ kind: "first", balance: bal(...from, LOAN_MISSING) });
    expectNoForecast(result[1], LOAN_MISSING, from, b, UNKNOWN_SERIES);
  });

  it("MC22 after a no-forecast the list goes on with the next balance", () => {
    const [a, b, c]: [Entry, Entry, Entry] = [
      ["2029-12-31", 1_200_000],
      ["2030-01-10", 1_200_000],
      ["2030-01-31", 1_100_000],
    ];
    const result = run(LOAN_F, a, b, c);
    expect(result).toHaveLength(3);
    expect(result[0]).toStrictEqual({ kind: "first", balance: bal(...a, LOAN_F) });
    expectNoForecast(result[1], LOAN_F, a, b, {
      kind: "rate-unavailable",
      reason: "no-period",
      prefix: "example.loan_rate",
    });
    const stated = { ...equal(1, 1_100_000), rateSteps: [step(1, RATES.p1)] };
    expect(result[2]).toStrictEqual(comparedPair(LOAN_F, b, c, stated)[1]);
  });

  it("MC23 a balance that remains after the last payment day: term-ended", () => {
    const [from, b]: [Entry, Entry] = [
      ["2030-12-20", 100_000],
      ["2031-01-31", 100_000],
    ];
    expectNoForecast(run(LOAN_C, from, b)[1], LOAN_C, from, b, { kind: "term-ended" });
  });

  testExamples([
    [
      "MC24 the term ends between the balances",
      LOAN_C,
      ["2030-11-25", 100_000],
      ["2031-01-31", 3_000],
      { ...equal(1, 0), difference: 3_000 },
    ],
  ]);

  it("MC25 a balance of 0 needs no schedule, so a missing rate does not matter", () => {
    const entries: [Entry, Entry, Entry] = [
      ["2030-06-30", 0],
      ["2030-07-31", 0],
      ["2030-08-31", 50_000],
    ];
    const [a, b, c] = entries;
    expect(run(LOAN_MISSING, ...entries)).toStrictEqual([
      ...comparedPair(LOAN_MISSING, a, b, equal(0, 0)),
      comparedPair(LOAN_MISSING, b, c, { ...equal(0, 0), difference: 50_000, large: true })[1],
    ]);
  });

  it("MC26 a payment below the interest: payment-too-low", () => {
    const loan = withConfigRate(LOAN_Q, pct("12"));
    const [from, b]: [Entry, Entry] = [
      ["2030-05-31", 100_000_000],
      ["2030-06-30", 100_000_000],
    ];
    expectNoForecast(run(loan, from, b)[1], loan, from, b, { kind: "payment-too-low" });
  });

  const JAN_10: Entry = ["2030-01-10", 1_200_000];
  const NO_TOLERANCE: LoanConfig = { ...LOAN_C, balance_tolerance_ore: m(0) };
  const limits: [string, LoanConfig, IsoDate, Stated, difference: number, large: boolean][] = [
    ["MC27 tolerance 5 000", LOAN_C, "2030-04-25", equal(4, 800_000), 5_000, false],
    ["MC27 tolerance 5 000", LOAN_C, "2030-04-25", equal(4, 800_000), -5_000, false],
    ["MC27 tolerance 5 000", LOAN_C, "2030-04-25", equal(4, 800_000), 5_001, true],
    ["MC27 tolerance 5 000", LOAN_C, "2030-04-25", equal(4, 800_000), -5_001, true],
    ["MC28 tolerance 0", NO_TOLERANCE, "2030-01-31", equal(1, 1_100_000), 0, false],
    ["MC28 tolerance 0", NO_TOLERANCE, "2030-01-31", equal(1, 1_100_000), 1, true],
  ];
  testExamples(
    limits.map(([name, loan, day, stated, difference, large]) => [
      `${name}: a difference of ${String(difference)} is ${large ? "" : "not "}large`,
      loan,
      JAN_10,
      [day, stated.expected + difference],
      { ...stated, difference, large },
    ]),
  );
});
