// T035 loans: loanScheduleFromConfig with rate changes from the loan's dated fact series
// (src/loans/SPEC.md § Rate changes within a schedule › Row rate rules, Composition rules T035,
// `rateSteps`; acceptance criteria K9–K15, examples V1–V12). Index FY is index FX plus
// fixtures/loans/facts-fy-added.json; loans F, Q, G and A are as in § Synthetic examples. Every value is
// synthetic.
// Amended by T040 (criterion D17): rows are planned rows, so the expected rows of the whole-row checks of
// V1, V2, V5–V10, K14 and V11 carry extra 0, capitalised 0 and holiday null (helper `planned`). No
// expected amount changes.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { Rate } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { LoanSchedule, PlannedScheduleRow, RateStep, ScheduleInput } from "./index.js";
import {
  amortisationSchedule,
  amortisationScheduleWithRateChanges,
  loanScheduleFromConfig,
  monthlyInterest,
  resolveLoanRate,
  scheduleFromPaymentWithRateChanges,
  scheduleInputFromConfig,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, pct, row, unwrap } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { termInput } from "../../tests/helpers/schedule-input.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { planned } from "../../tests/helpers/planned.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  emptyIndex,
  LOAN_F,
  LOAN_Q,
  loanFWithPrefix,
  withConfigRate,
} from "../../tests/helpers/schedule-from-config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fyIndex, LOAN_A, LOAN_G, RATES, step } from "../../tests/helpers/index-fy.js";

const FY = fyIndex();
const { p1, p2, sp1, sp3, sameP1, sameP2, negP1 } = RATES;

const schedule = (loan: LoanConfig, balance: number, asOf: IsoDate, facts: FactIndex = FY) =>
  loanScheduleFromConfig(loan, m(balance), asOf, facts);

const fail = (error: object) => ({ ok: false, error });

/** Loan Q with the fact rate of series example.loan_rate (V10). */
const LOAN_Q_FACT: LoanConfig = {
  ...LOAN_Q,
  rate: { source: "fact", fact_prefix: "example.loan_rate" },
};

/** The rate of row k from rateSteps: the step with the largest fromRow ≤ k. */
function rateOfRow(steps: readonly RateStep[], k: number): Rate {
  let rate: Rate | undefined;
  for (const s of steps) if (s.fromRow <= k) rate = s.rate.annualRate;
  if (rate === undefined) throw new Error(`no step covers row ${String(k)}`);
  return rate;
}

/** Each row's interest is monthlyInterest(opening balance, the rate of the step that covers it). */
function expectInterestFromSteps(result: LoanSchedule, balance: number): void {
  const steps = result.rateSteps;
  let opening = balance;
  for (const r of result.rows) {
    expect(r.interest, `row ${String(r.index)}`).toBe(
      monthlyInterest(m(opening), rateOfRow(steps, r.index), "half-away-from-zero"),
    );
    opening = r.balanceAfter;
  }
}

/** Planned rows (T040) of a serial loan with principal parts of 100 000 and the given interest per row. */
function serialRows(start: number, interest: readonly number[]): PlannedScheduleRow[] {
  return interest.map((int, i) =>
    planned(row(i + 1, 100_000 + int, int, 100_000, 0, start - 100_000 * (i + 1))),
  );
}

describe("K9 row rates from the series: a new period applies from the first row whose interest period starts on or after applies_from", () => {
  it("V1: loan F, balance 600 000, as of 2030-06-25: row 1 at 4 %, rows 2–6 at 5 %", () => {
    const result = unwrap(schedule(LOAN_F, 600_000, "2030-06-25"));
    expect(result.rows).toEqual(serialRows(600_000, [2_000, 2_083, 1_667, 1_250, 833, 417]));
    expect(result.rows.map((r) => r.payment)).toEqual([
      102_000, 102_083, 101_667, 101_250, 100_833, 100_417,
    ]);
    expect(result.rateSteps).toEqual([step(1, p1), step(2, p2)]);
    expectInterestFromSteps(result, 600_000);
  });

  it("V2: loan F, balance 1 200 000, as of 2030-01-10: rows 1–7 at 4 %, rows 8–12 at 5 %", () => {
    const result = unwrap(schedule(LOAN_F, 1_200_000, "2030-01-10"));
    expect(result.rows).toEqual(
      serialRows(
        1_200_000,
        [4_000, 3_667, 3_333, 3_000, 2_667, 2_333, 2_000, 2_083, 1_667, 1_250, 833, 417],
      ),
    );
    expect(result.rateSteps).toEqual([step(1, p1), step(8, p2)]);
    expectInterestFromSteps(result, 1_200_000);
  });

  it("V3: payment day 1: row 6 (payment day 2030-07-01, the first day of p2) keeps 4 %; row 7 uses 5 %", () => {
    const loan = { ...LOAN_F, payment_day: 1 };
    const result = unwrap(schedule(loan, 1_200_000, "2030-01-10"));
    expect(termInput(result.input).terms.termMonths).toBe(11);
    expect(result.rows).toHaveLength(11);
    expect(result.rateSteps).toEqual([step(1, p1), step(7, p2)]);
    expectInterestFromSteps(result, 1_200_000);
    const opening6 = result.rows[4]?.balanceAfter ?? m(-1);
    const opening7 = result.rows[5]?.balanceAfter ?? m(-1);
    expect(result.rows[5]?.interest).toBe(
      monthlyInterest(opening6, pct("4.0"), "half-away-from-zero"),
    );
    expect(result.rows[6]?.interest).toBe(
      monthlyInterest(opening7, pct("5.0"), "half-away-from-zero"),
    );
  });

  it("V4: payment day 30: row 6's payment day is 2030-06-30, so row 7's rate date 2030-07-01 (p2's applies_from) gives 5 %", () => {
    const loan = { ...LOAN_F, payment_day: 30 };
    const result = unwrap(schedule(loan, 1_200_000, "2030-01-10"));
    expect(termInput(result.input).terms.termMonths).toBe(12);
    expect(result.rateSteps).toEqual([step(1, p1), step(7, p2)]);
    expect(result.rows.map((r) => r.interest)).toEqual([
      4_000, 3_667, 3_333, 3_000, 2_667, 2_333, 2_500, 2_083, 1_667, 1_250, 833, 417,
    ]);
  });
});

describe("K10 rateSteps: the stated steps; the first is { fromRow: 1, rate, carried: null } with the result's rate", () => {
  const cases: [string, LoanConfig, number, IsoDate, FactIndex, RateStep[]][] = [
    ["V1", LOAN_F, 600_000, "2030-06-25", FY, [step(1, p1), step(2, p2)]],
    ["V2", LOAN_F, 1_200_000, "2030-01-10", FY, [step(1, p1), step(8, p2)]],
    ["V3", { ...LOAN_F, payment_day: 1 }, 1_200_000, "2030-01-10", FY, [step(1, p1), step(7, p2)]],
    ["V4", { ...LOAN_F, payment_day: 30 }, 1_200_000, "2030-01-10", FY, [step(1, p1), step(7, p2)]],
    [
      "V5",
      LOAN_G,
      1_200_000,
      "2030-06-15",
      FY,
      [step(1, p1), step(2, p2), step(8, p2, { reason: "no-period" })],
    ],
    [
      "V6",
      loanFWithPrefix("example.step_rate"),
      1_200_000,
      "2030-01-10",
      FY,
      [
        step(1, sp1),
        step(5, sp1, { reason: "unknown-value", factId: "example.step_rate.p2" }),
        step(8, sp3),
      ],
    ],
    [
      "V7",
      { ...LOAN_A, rate: { source: "fact", fact_prefix: "example.same_rate" } },
      1_200_000,
      "2030-01-10",
      FY,
      [step(1, sameP1), step(8, sameP2)],
    ],
    ["V8", LOAN_A, 1_200_000, "2030-01-10", FY, [step(1, p1), step(8, p2)]],
    [
      "V9",
      loanFWithPrefix("example.neg_later"),
      1_200_000,
      "2030-01-10",
      FY,
      [
        step(1, negP1),
        step(8, negP1, { reason: "negative-value", factId: "example.neg_later.p2" }),
      ],
    ],
    ["V10", LOAN_Q_FACT, 1_000_000, "2030-05-31", FY, [step(1, p1), step(3, p2)]],
    [
      "V11",
      LOAN_Q,
      1_000_000,
      "2026-12-31",
      emptyIndex(),
      [step(1, { source: "config", annualRate: pct("0") })],
    ],
    ["V12", LOAN_F, 0, "2030-01-10", FY, [step(1, p1)]],
  ];
  for (const [name, loan, balance, asOf, facts, steps] of cases)
    it(`${name}: rateSteps are exactly the stated steps, and step 1 has the result's rate`, () => {
      const result = unwrap(schedule(loan, balance, asOf, facts));
      expect(result.rateSteps).toEqual(steps);
      expect(result.rateSteps[0]).toEqual({ fromRow: 1, rate: result.rate, carried: null });
    });

  it("V11: a config rate has one step, also when facts exist for other series (index FY)", () => {
    const loan = withConfigRate(LOAN_F, pct("4.5"));
    const result = unwrap(schedule(loan, 1_200_000, "2030-01-10", FY));
    expect(result.rateSteps).toEqual([step(1, { source: "config", annualRate: pct("4.5") })]);
  });

  it("V12: loan F with balance 0 gives ok with no rows and only step 1", () => {
    expect(schedule(LOAN_F, 0, "2030-01-10")).toMatchObject({
      ok: true,
      value: { rows: [], rateSteps: [step(1, p1)] },
    });
  });
});

describe("K11 carried rates keep the previous row's rate, with the stated carried, and their interest uses that rate", () => {
  it("V5: loan G as of 2030-06-15: rows 8–12 carry 5 % (rate dates from 2031-01-21 have no period); total interest 31 500", () => {
    const result = unwrap(schedule(LOAN_G, 1_200_000, "2030-06-15"));
    expect(termInput(result.input).terms.termMonths).toBe(12);
    const interest = [
      4_000, 4_583, 4_167, 3_750, 3_333, 2_917, 2_500, 2_083, 1_667, 1_250, 833, 417,
    ];
    expect(result.rows).toEqual(serialRows(1_200_000, interest));
    expect(result.rows.reduce((s, r) => s + r.interest, 0)).toBe(31_500);
    expectInterestFromSteps(result, 1_200_000);
  });

  it('V6: prefix example.step_rate: rows 5–7 carry 4 % (p2 is "unknown"), rows 8–12 use 6 %', () => {
    const result = unwrap(schedule(loanFWithPrefix("example.step_rate"), 1_200_000, "2030-01-10"));
    expect(result.rows).toEqual(
      serialRows(
        1_200_000,
        [4_000, 3_667, 3_333, 3_000, 2_667, 2_333, 2_000, 2_500, 2_000, 1_500, 1_000, 500],
      ),
    );
    expectInterestFromSteps(result, 1_200_000);
  });

  it("V9: prefix example.neg_later: ok; rows 8–12 carry 4 %, so the rows equal the single-rate rows at 4 %", () => {
    const result = unwrap(schedule(loanFWithPrefix("example.neg_later"), 1_200_000, "2030-01-10"));
    const single = unwrap(
      amortisationSchedule({
        principal: m(1_200_000),
        annualRate: pct("4.0"),
        termMonths: 12,
        amortisation: "serial",
        feePerPayment: m(0),
      }),
    );
    expect(result.rows).toEqual(single.map(planned));
    expect(result.rows.map((r) => r.interest)).toEqual([
      4_000, 3_667, 3_333, 3_000, 2_667, 2_333, 2_000, 1_667, 1_333, 1_000, 667, 333,
    ]);
    expect(result.rateSteps[1]).toEqual(
      step(8, negP1, { reason: "negative-value", factId: "example.neg_later.p2" }),
    );
    expectInterestFromSteps(result, 1_200_000);
  });
});

describe("K12 annuity with a term from config", () => {
  const annuity4 = {
    principal: m(1_200_000),
    annualRate: pct("4.0"),
    termMonths: 12,
    amortisation: "annuity",
    feePerPayment: m(0),
  } as const;

  it("V7: loan A with prefix example.same_rate: rows deep-equal the single-rate annuity at 4 %, payment 102 180, no new payment at row 8", () => {
    const loan = { ...LOAN_A, rate: { source: "fact", fact_prefix: "example.same_rate" } } as const;
    const result = unwrap(schedule(loan, 1_200_000, "2030-01-10"));
    const single = unwrap(amortisationSchedule(annuity4));
    expect(result.rows).toEqual(single.map(planned));
    expect(result.rows.slice(0, 11).map((r) => r.payment)).toEqual(Array(11).fill(102_180));
    expect(result.rateSteps).toEqual([step(1, sameP1), step(8, sameP2)]);
  });

  it("V8: loan A: rows 1–7 as the 4 % annuity (balanceAfter row 7 505 829), rows 8–12 as the annuity of 505 829 at 5 % over 5 rows (payment 102 434)", () => {
    const result = unwrap(schedule(LOAN_A, 1_200_000, "2030-01-10"));
    const first = unwrap(amortisationSchedule(annuity4));
    expect(result.rows.slice(0, 7)).toEqual(first.slice(0, 7).map(planned));
    expect(result.rows[6]?.balanceAfter).toBe(505_829);
    expect(result.rows[0]?.payment).toBe(102_180);
    const rest = unwrap(
      amortisationSchedule({
        principal: m(505_829),
        annualRate: pct("5.0"),
        termMonths: 5,
        amortisation: "annuity",
        feePerPayment: m(0),
      }),
    );
    expect(result.rows.slice(7)).toEqual(rest.map((r, i) => planned({ ...r, index: 8 + i })));
    expect(result.rows).toHaveLength(12);
    expect(result.rows[7]).toMatchObject({ payment: 102_434, interest: 2_108 });
    expect(result.rows[11]).toEqual(planned(row(12, 102_434, 425, 102_009, 0, 0)));
  });
});

describe("K13 fixed payment from config", () => {
  it("V10: loan Q with the fact rate, balance 1 000 000, as of 2030-05-31: rows 1–2 at 4 %, rows 3–5 at 5 %, payment 250 000 kept", () => {
    const result = unwrap(schedule(LOAN_Q_FACT, 1_000_000, "2030-05-31"));
    expect(result.rows).toEqual(
      [
        row(1, 250_000, 3_333, 246_667, 5_000, 753_333),
        row(2, 250_000, 2_511, 247_489, 5_000, 505_844),
        row(3, 250_000, 2_108, 247_892, 5_000, 257_952),
        row(4, 250_000, 1_075, 248_925, 5_000, 9_027),
        row(5, 9_065, 38, 9_027, 5_000, 0),
      ].map(planned),
    );
    expect(result.input.kind).toBe("payment");
  });
});

describe("K14 composition: rate and input as in T034, rows from the rate-change function with the changes of step 4", () => {
  /** The rate-change function that input.kind names, called with input's fields and `changes`. */
  function rateChangeScheduleOf(
    input: ScheduleInput,
    changes: { fromRow: number; annualRate: Rate }[],
  ) {
    return input.kind === "term"
      ? amortisationScheduleWithRateChanges(input.terms, changes, input.conventions)
      : scheduleFromPaymentWithRateChanges(
          input.balance,
          input.annualRate,
          input.payment,
          input.feePerPayment,
          changes,
          input.conventions,
        );
  }

  // The changes of step 4 for each example: a change wherever a row's annualRate differs from the row before.
  const cases: [
    string,
    LoanConfig,
    number,
    IsoDate,
    FactIndex,
    { fromRow: number; annualRate: Rate }[],
  ][] = [
    ["V1", LOAN_F, 600_000, "2030-06-25", FY, [{ fromRow: 2, annualRate: pct("5.0") }]],
    ["V2", LOAN_F, 1_200_000, "2030-01-10", FY, [{ fromRow: 8, annualRate: pct("5.0") }]],
    [
      "V3",
      { ...LOAN_F, payment_day: 1 },
      1_200_000,
      "2030-01-10",
      FY,
      [{ fromRow: 7, annualRate: pct("5.0") }],
    ],
    [
      "V4",
      { ...LOAN_F, payment_day: 30 },
      1_200_000,
      "2030-01-10",
      FY,
      [{ fromRow: 7, annualRate: pct("5.0") }],
    ],
    ["V5", LOAN_G, 1_200_000, "2030-06-15", FY, [{ fromRow: 2, annualRate: pct("5.0") }]],
    [
      "V6",
      loanFWithPrefix("example.step_rate"),
      1_200_000,
      "2030-01-10",
      FY,
      [{ fromRow: 8, annualRate: pct("6.0") }],
    ],
    [
      "V7",
      { ...LOAN_A, rate: { source: "fact", fact_prefix: "example.same_rate" } },
      1_200_000,
      "2030-01-10",
      FY,
      [],
    ],
    ["V8", LOAN_A, 1_200_000, "2030-01-10", FY, [{ fromRow: 8, annualRate: pct("5.0") }]],
    ["V9", loanFWithPrefix("example.neg_later"), 1_200_000, "2030-01-10", FY, []],
    ["V10", LOAN_Q_FACT, 1_000_000, "2030-05-31", FY, [{ fromRow: 3, annualRate: pct("5.0") }]],
    ["V11", LOAN_Q, 1_000_000, "2026-12-31", emptyIndex(), []],
    ["V12", LOAN_F, 0, "2030-01-10", FY, []],
  ];
  for (const [name, loan, balance, asOf, facts, changes] of cases)
    it(`${name}: rate = resolveLoanRate on asOf, input = scheduleInputFromConfig with that rate, rows = the rate-change function with step 4's changes`, () => {
      const result = unwrap(schedule(loan, balance, asOf, facts));
      const rate = unwrap(resolveLoanRate(loan.rate, asOf, facts));
      const input = unwrap(scheduleInputFromConfig(loan, m(balance), rate.annualRate, asOf));
      expect(result.rate).toEqual(rate);
      expect(result.input).toEqual(input);
      expect(result.rows).toEqual(unwrap(rateChangeScheduleOf(input, changes)).map(planned));
    });

  it("V11: Z12's rate, input and rows, plus one config step (the whole result)", () => {
    expect(schedule(LOAN_Q, 1_000_000, "2026-12-31", emptyIndex())).toEqual({
      ok: true,
      value: {
        rate: { source: "config", annualRate: pct("0") },
        input: {
          kind: "payment",
          balance: 1_000_000,
          annualRate: pct("0"),
          payment: 250_000,
          feePerPayment: 5_000,
          conventions: { interestRounding: "half-away-from-zero", maxRows: 1200 },
        },
        rateSteps: [step(1, { source: "config", annualRate: pct("0") })],
        rows: [
          row(1, 250_000, 0, 250_000, 5_000, 750_000),
          row(2, 250_000, 0, 250_000, 5_000, 500_000),
          row(3, 250_000, 0, 250_000, 5_000, 250_000),
          row(4, 250_000, 0, 250_000, 5_000, 0),
        ].map(planned),
      },
    });
  });

  it("every ok result has rateSteps as an array (the field is always set)", () => {
    for (const [, loan, balance, asOf, facts] of cases) {
      const result = unwrap(schedule(loan, balance, asOf, facts));
      expect(Array.isArray(result.rateSteps), loan.id).toBe(true);
    }
  });

  const failures: [string, LoanConfig, number, IsoDate, object][] = [
    [
      "Z4",
      LOAN_F,
      1_200_000,
      "2029-12-31",
      { kind: "rate-unavailable", reason: "no-period", prefix: "example.loan_rate" },
    ],
    [
      "Z5",
      LOAN_F,
      100_000,
      "2031-01-01",
      { kind: "rate-unavailable", reason: "no-period", prefix: "example.loan_rate" },
    ],
    ["Z6", LOAN_F, 100_000, "2030-12-20", { kind: "term-ended" }],
    [
      "Z7 example.missing",
      loanFWithPrefix("example.missing"),
      1_200_000,
      "2030-01-10",
      { kind: "rate-unavailable", reason: "unknown-series", prefix: "example.missing" },
    ],
    [
      "Z7 example.undated_rate",
      loanFWithPrefix("example.undated_rate"),
      1_200_000,
      "2030-01-10",
      { kind: "rate-unavailable", reason: "unknown-series", prefix: "example.undated_rate" },
    ],
    [
      "Z8",
      loanFWithPrefix("example.flat_rate"),
      1_200_000,
      "2030-01-10",
      {
        kind: "rate-unavailable",
        reason: "unit-mismatch",
        prefix: "example.flat_rate",
        factId: "example.flat_rate.p1",
      },
    ],
    [
      "Z9",
      loanFWithPrefix("example.open_rate"),
      1_200_000,
      "2030-01-10",
      {
        kind: "rate-unavailable",
        reason: "unknown-value",
        prefix: "example.open_rate",
        factId: "example.open_rate.p1",
      },
    ],
    [
      "Z10",
      loanFWithPrefix("example.neg_rate"),
      1_200_000,
      "2030-01-10",
      { kind: "invalid-input", field: "annualRate" },
    ],
    [
      "Z11 balance −1",
      loanFWithPrefix("example.missing"),
      -1,
      "2030-01-10",
      { kind: "invalid-input", field: "balance" },
    ],
    [
      "Z11 asOf 2030-02-30",
      loanFWithPrefix("example.missing"),
      1_200_000,
      "2030-02-30",
      { kind: "invalid-input", field: "asOf" },
    ],
    [
      "Z13",
      withConfigRate(LOAN_Q, pct("12")),
      100_000_000,
      "2026-12-31",
      { kind: "payment-too-low" },
    ],
    [
      "Z14",
      { ...LOAN_F, max_schedule_rows: 6 },
      1_200_000,
      "2030-01-10",
      { kind: "invalid-terms", field: "termMonths" },
    ],
  ];
  for (const [name, loan, balance, asOf, error] of failures)
    it(`${name}: the failure is as in T034 (index FY)`, () => {
      expect(schedule(loan, balance, asOf)).toEqual(fail(error));
    });

  it("a fixed payment that is too low only after a rate rise gives payment-too-low from step 5, with no changes[…] field", () => {
    // Loan Q with the fact rate, as of 2030-06-14: rows 1–2 at 4 % (interest about 200 600), row 3 at 5 %
    // on about 60 101 000 (interest about 250 400 ≥ 250 000). At 4 % alone it would clear in about 490 rows.
    const result = schedule(LOAN_Q_FACT, 60_200_000, "2030-06-14");
    expect(result).toEqual(fail({ kind: "payment-too-low" }));
  });
});

describe("K15 bounded work", () => {
  it("V10 with max_schedule_rows 1 000 000 000 gives the same result and finishes", () => {
    const huge = { ...LOAN_Q_FACT, max_schedule_rows: 1_000_000_000 };
    const result = unwrap(schedule(huge, 1_000_000, "2030-05-31"));
    const normal = unwrap(schedule(LOAN_Q_FACT, 1_000_000, "2030-05-31"));
    expect(result.rows).toEqual(normal.rows);
    expect(result.rateSteps).toEqual(normal.rateSteps);
    expect(result.rateSteps).toEqual([step(1, p1), step(3, p2)]);
    expect(result.rows).toHaveLength(5);
  });

  it("with prefix example.missing and max_schedule_rows 1 000 000 000 it still gives unknown-series without throwing", () => {
    const huge = {
      ...LOAN_Q_FACT,
      max_schedule_rows: 1_000_000_000,
      rate: { source: "fact", fact_prefix: "example.missing" },
    } as const;
    expect(schedule(huge, 1_000_000, "2030-05-31")).toEqual(
      fail({ kind: "rate-unavailable", reason: "unknown-series", prefix: "example.missing" }),
    );
  });
});
