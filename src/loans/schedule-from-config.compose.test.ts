// T034 loans: loanScheduleFromConfig (src/loans/SPEC.md § Schedule from config › Composition rules;
// acceptance criteria N1 (second part) and N5–N9). Index FX, loans F and Q and the examples Z1–Z15 are in
// § Synthetic examples; FX is fixtures/loans/facts-fx.json. Every value is synthetic.
// Amended by T035 (criterion K16): the N6 rows check uses the rate-change function with the changes of
// Composition step 4, the Z12 whole result adds `rateSteps` (V11), and the N8 test is replaced by V1.
// Amended by T040 (criterion D17): rows are planned rows, so the expected rows of the N6 rows check, the
// Z1, Z2 and Z3 first-row checks and the Z12 whole result carry extra 0, capitalised 0 and holiday null
// (helper `planned`). No expected amount changes.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { Money, Rate } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import { UnknownFactError } from "../facts/index.js";
import {
  amortisationSchedule,
  amortisationScheduleWithRateChanges,
  loanScheduleFromConfig,
  monthlyInterest,
  scheduleFromPayment,
  scheduleFromPaymentWithRateChanges,
  scheduleInputFromConfig,
} from "./index.js";
import type { RateChange, ScheduleInput } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, pct, row, unwrap } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { termInput, without } from "../../tests/helpers/schedule-input.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { planned } from "../../tests/helpers/planned.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  emptyIndex,
  fxIndex,
  INVALID_AS_OF,
  LOAN_F,
  LOAN_Q,
  loanFWithPrefix,
  withConfigRate,
} from "../../tests/helpers/schedule-from-config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { RATES, step } from "../../tests/helpers/index-fy.js";

const FX = fxIndex();
const CONVENTIONS = { interestRounding: "half-away-from-zero", maxRows: 1200 } as const;

/** The rows of the schedule function that `input.kind` names, called with `input`'s fields. */
function scheduleOf(input: ScheduleInput) {
  return input.kind === "term"
    ? amortisationSchedule(input.terms, input.conventions)
    : scheduleFromPayment(
        input.balance,
        input.annualRate,
        input.payment,
        input.feePerPayment,
        input.conventions,
      );
}

/** (T035) The rate-change function that `input.kind` names, called with `input`'s fields and `changes`. */
function rateChangeScheduleOf(input: ScheduleInput, changes: readonly RateChange[]) {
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

const schedule = (loan: LoanConfig, balance: number, asOf: IsoDate, facts: FactIndex = FX) =>
  loanScheduleFromConfig(loan, m(balance), asOf, facts);

const fail = (error: object) => ({ ok: false, error });

describe("N1: a config rate gives the same schedule for index FX and for an index with no facts", () => {
  it("Z12: loan Q, balance 1 000 000, as of 2026-12-31", () => {
    expect(schedule(LOAN_Q, 1_000_000, "2026-12-31", FX)).toEqual(
      schedule(LOAN_Q, 1_000_000, "2026-12-31", emptyIndex()),
    );
    expect(schedule(LOAN_Q, 1_000_000, "2026-12-31", FX).ok).toBe(true);
  });

  it("loan F with a config rate of 4.5 %, balance 1 200 000, as of 2030-01-10", () => {
    const loan = withConfigRate(LOAN_F, pct("4.5"));
    const result = schedule(loan, 1_200_000, "2030-01-10", FX);
    expect(result).toEqual(schedule(loan, 1_200_000, "2030-01-10", emptyIndex()));
    expect(result.ok && result.value.rate).toEqual({ source: "config", annualRate: pct("4.5") });
  });
});

describe("N5: the order of the checks in loanScheduleFromConfig", () => {
  const missing = loanFWithPrefix("example.missing");

  it("Z11: balance −1 as of 2030-01-10 with prefix example.missing gives invalid-input balance", () => {
    expect(schedule(missing, -1, "2030-01-10")).toEqual(
      fail({ kind: "invalid-input", field: "balance" }),
    );
  });

  it("Z11: balance 1.5 (cast) with prefix example.missing gives invalid-input balance", () => {
    expect(loanScheduleFromConfig(missing, 1.5 as Money, "2030-01-10", FX)).toEqual(
      fail({ kind: "invalid-input", field: "balance" }),
    );
  });

  it('Z11: balance 1 200 000 as of "2030-02-30" with prefix example.missing gives invalid-input asOf', () => {
    expect(schedule(missing, 1_200_000, "2030-02-30")).toEqual(
      fail({ kind: "invalid-input", field: "asOf" }),
    );
  });

  it('Z11: balance −1 as of "2030-02-30" gives invalid-input balance (both invalid: balance first)', () => {
    expect(schedule(missing, -1, "2030-02-30")).toEqual(
      fail({ kind: "invalid-input", field: "balance" }),
    );
  });

  for (const asOf of INVALID_AS_OF)
    it(`an invalid asOf ${JSON.stringify(asOf)} gives invalid-input asOf for loan F, loan Q and prefix example.missing`, () => {
      for (const loan of [LOAN_F, LOAN_Q, missing])
        expect(schedule(loan, 1_200_000, asOf), loan.id).toEqual(
          fail({ kind: "invalid-input", field: "asOf" }),
        );
    });

  it("Z5: as of 2031-01-01 gives no-period, not term-ended, although every payment day has passed", () => {
    expect(schedule(LOAN_F, 100_000, "2031-01-01")).toEqual(
      fail({ kind: "rate-unavailable", reason: "no-period", prefix: "example.loan_rate" }),
    );
  });

  it("Z4: as of 2029-12-31 gives no-period", () => {
    expect(schedule(LOAN_F, 1_200_000, "2029-12-31")).toEqual(
      fail({ kind: "rate-unavailable", reason: "no-period", prefix: "example.loan_rate" }),
    );
  });

  for (const prefix of ["example.missing", "example.undated_rate"])
    it(`Z7: prefix ${prefix} gives unknown-series, nothing thrown`, () => {
      expect(schedule(loanFWithPrefix(prefix), 1_200_000, "2030-01-10")).toEqual(
        fail({ kind: "rate-unavailable", reason: "unknown-series", prefix }),
      );
    });

  it("Z8: prefix example.flat_rate gives unit-mismatch with factId example.flat_rate.p1", () => {
    expect(schedule(loanFWithPrefix("example.flat_rate"), 1_200_000, "2030-01-10")).toEqual(
      fail({
        kind: "rate-unavailable",
        reason: "unit-mismatch",
        prefix: "example.flat_rate",
        factId: "example.flat_rate.p1",
      }),
    );
  });

  it("Z9: prefix example.open_rate gives unknown-value with factId example.open_rate.p1", () => {
    expect(schedule(loanFWithPrefix("example.open_rate"), 1_200_000, "2030-01-10")).toEqual(
      fail({
        kind: "rate-unavailable",
        reason: "unknown-value",
        prefix: "example.open_rate",
        factId: "example.open_rate.p1",
      }),
    );
  });

  it("Z10: prefix example.neg_rate resolves to −1 %, then the mapping gives invalid-input annualRate", () => {
    expect(schedule(loanFWithPrefix("example.neg_rate"), 1_200_000, "2030-01-10")).toEqual(
      fail({ kind: "invalid-input", field: "annualRate" }),
    );
  });
});

describe("N6: success returns the rate, the mapped input and the rows of the function that kind names", () => {
  // Amended by T035 (K16): the last column is the changes of Composition step 4 (T035) for index FX. Z1
  // (as V2) changes to p2's 5 % at row 8 (rate date 2030-07-21); Z2 and Z15 (as V1) at row 2 (rate date
  // 2030-07-21); Z3 lies wholly in p2; Z12 has a config rate.
  const toP2 = (fromRow: number): RateChange[] => [{ fromRow, annualRate: pct("5.0") }];
  const cases: [string, LoanConfig, number, IsoDate, Rate, FactIndex, RateChange[]][] = [
    ["Z1", LOAN_F, 1_200_000, "2030-01-10", pct("4.0"), FX, toP2(8)],
    ["Z2", LOAN_F, 600_000, "2030-06-30", pct("4.0"), FX, toP2(2)],
    ["Z3", LOAN_F, 600_000, "2030-07-01", pct("5.0"), FX, []],
    ["Z12", LOAN_Q, 1_000_000, "2026-12-31", pct("0"), emptyIndex(), []],
    ["Z15", LOAN_F, 600_000, "2030-06-25", pct("4.0"), FX, toP2(2)],
  ];
  for (const [name, loan, balance, asOf, rate, facts, changes] of cases)
    it(`${name}: input = scheduleInputFromConfig(loan, balance, rate, asOf) and rows = the rate-change function with step 4's changes`, () => {
      const result = unwrap(schedule(loan, balance, asOf, facts));
      const input = unwrap(scheduleInputFromConfig(loan, m(balance), rate, asOf));
      expect(result.rate.annualRate).toEqual(rate);
      expect(result.input).toEqual(input);
      expect(result.rows).toEqual(unwrap(rateChangeScheduleOf(input, changes)).map(planned));
    });

  it("Z1: rate p1 with label V; term with termMonths 12; 12 rows; row 1 interest 4 000, principal 100 000, payment 104 000", () => {
    expect(unwrap(schedule(LOAN_F, 1_200_000, "2030-01-10"))).toMatchObject({
      rate: {
        source: "fact",
        annualRate: pct("4.0"),
        factId: "example.loan_rate.p1",
        label: "V",
      },
      input: {
        kind: "term",
        terms: {
          principal: 1_200_000,
          annualRate: pct("4.0"),
          termMonths: 12,
          amortisation: "serial",
          feePerPayment: 0,
        },
        conventions: CONVENTIONS,
      },
    });
    const { rows } = unwrap(schedule(LOAN_F, 1_200_000, "2030-01-10"));
    expect(rows).toHaveLength(12);
    expect(rows[0]).toEqual(planned(row(1, 104_000, 4_000, 100_000, 0, 1_100_000)));
  });

  it("Z1 with asOf 2030-01-01: the first day of p1 gives p1 and 12 months", () => {
    const result = unwrap(schedule(LOAN_F, 1_200_000, "2030-01-01"));
    expect(result.rate).toEqual({
      source: "fact",
      annualRate: pct("4.0"),
      factId: "example.loan_rate.p1",
      label: "V",
    });
    expect(termInput(result.input).terms.termMonths).toBe(12);
  });

  it("Z2: p1 on the last day of its period; termMonths 6; row 1 interest 2 000, principal 100 000, payment 102 000", () => {
    const result = unwrap(schedule(LOAN_F, 600_000, "2030-06-30"));
    expect(result.rate).toEqual({
      source: "fact",
      annualRate: pct("4.0"),
      factId: "example.loan_rate.p1",
      label: "V",
    });
    expect(termInput(result.input).terms.termMonths).toBe(6);
    expect(result.rows[0]).toEqual(planned(row(1, 102_000, 2_000, 100_000, 0, 500_000)));
  });

  it("Z3: p2 with label L; termMonths 6; row 1 interest 2 500, payment 102 500", () => {
    const result = unwrap(schedule(LOAN_F, 600_000, "2030-07-01"));
    expect(result.rate).toEqual({
      source: "fact",
      annualRate: pct("5.0"),
      factId: "example.loan_rate.p2",
      label: "L",
    });
    expect(termInput(result.input).terms.termMonths).toBe(6);
    expect(result.rows[0]).toEqual(planned(row(1, 102_500, 2_500, 100_000, 0, 500_000)));
  });

  it("Z12: config rate 0 %; input payment as Y2; 4 rows with payment 250 000 and fee 5 000 each", () => {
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
          conventions: CONVENTIONS,
        },
        rateSteps: [step(1, { source: "config", annualRate: pct("0") })], // added by T035 (V11)
        rows: [
          row(1, 250_000, 0, 250_000, 5_000, 750_000),
          row(2, 250_000, 0, 250_000, 5_000, 500_000),
          row(3, 250_000, 0, 250_000, 5_000, 250_000),
          row(4, 250_000, 0, 250_000, 5_000, 0),
        ].map(planned),
      },
    });
  });
});

describe("N7: errors of the mapping and the schedule functions pass through unchanged", () => {
  it("Z6: as of 2030-12-20 (p2 covers it, 12 payment days passed) gives term-ended, as the mapping does", () => {
    const expected = scheduleInputFromConfig(LOAN_F, m(100_000), pct("5.0"), "2030-12-20");
    expect(expected).toEqual(fail({ kind: "term-ended" }));
    expect(schedule(LOAN_F, 100_000, "2030-12-20")).toEqual(expected);
  });

  it("Z14: loan F with max_schedule_rows 6, as Z1, gives invalid-terms termMonths, as amortisationSchedule does", () => {
    const loan = { ...LOAN_F, max_schedule_rows: 6 };
    const input = unwrap(scheduleInputFromConfig(loan, m(1_200_000), pct("4.0"), "2030-01-10"));
    const expected = scheduleOf(input);
    expect(expected).toEqual(fail({ kind: "invalid-terms", field: "termMonths" }));
    expect(schedule(loan, 1_200_000, "2030-01-10")).toEqual(expected);
  });

  it("Z13: loan Q at 12 %, balance 100 000 000, gives payment-too-low, as scheduleFromPayment does", () => {
    const loan = withConfigRate(LOAN_Q, pct("12"));
    const input = unwrap(scheduleInputFromConfig(loan, m(100_000_000), pct("12"), "2026-12-31"));
    const expected = scheduleOf(input);
    expect(expected).toEqual(fail({ kind: "payment-too-low" }));
    expect(schedule(loan, 100_000_000, "2026-12-31")).toEqual(expected);
  });
});

describe("N8 (superseded by T035, K9 and V1): the rows after p2 starts use p2's rate", () => {
  it("V1 (as Z15): as of 2030-06-25 row 1 uses p1's 4 % and rows 2–6 use p2's 5 % (rate dates from 2030-07-21)", () => {
    const result = unwrap(schedule(LOAN_F, 600_000, "2030-06-25"));
    expect(result.rate).toEqual(RATES.p1);
    expect(termInput(result.input).terms.termMonths).toBe(6);
    expect(result.rows.map((r) => r.interest)).toEqual([2_000, 2_083, 1_667, 1_250, 833, 417]);
    expect(result.rows.map((r) => r.payment)).toEqual([
      102_000, 102_083, 101_667, 101_250, 100_833, 100_417,
    ]);
    expect(result.rateSteps).toEqual([step(1, RATES.p1), step(2, RATES.p2)]);
    let opening = 600_000;
    for (const r of result.rows) {
      const rate = r.index === 1 ? pct("4.0") : pct("5.0");
      expect(r.interest).toBe(monthlyInterest(m(opening), rate, "half-away-from-zero"));
      opening = r.balanceAfter;
    }
  });
});

describe("N9: thrown errors propagate; UnknownFactError is never thrown", () => {
  it("a serial loan without term_months (cast) throws TypeError", () => {
    const loan = without(LOAN_F, "term_months");
    expect(() => loanScheduleFromConfig(loan, m(1_200_000), "2030-01-10", FX)).toThrow(TypeError);
  });

  it("a config rate.value of {} cast to Rate throws TypeError, for loan Q and for loan F", () => {
    for (const loan of [LOAN_Q, LOAN_F]) {
      const bad = withConfigRate(loan, {} as Rate);
      expect(() => loanScheduleFromConfig(bad, m(1_000_000), "2030-01-10", FX), loan.id).toThrow(
        TypeError,
      );
    }
  });

  it("no call with index FX throws UnknownFactError (calls of N3, N4 and N5)", () => {
    const calls: [LoanConfig, number, IsoDate][] = [
      [loanFWithPrefix("example.missing"), 1_200_000, "2030-01-10"],
      [loanFWithPrefix("example.undated_rate"), 1_200_000, "2030-01-10"],
      [loanFWithPrefix("example.missing"), -1, "2030-01-10"],
      [loanFWithPrefix("example.missing"), 1_200_000, "2030-02-30"],
      [loanFWithPrefix("example.missing"), -1, "2030-02-30"],
      [loanFWithPrefix("example.flat_rate"), 1_200_000, "2030-01-10"],
      [loanFWithPrefix("example.open_rate"), 1_200_000, "2030-01-10"],
      [loanFWithPrefix("example.open_flat"), 1_200_000, "2030-01-10"],
      [loanFWithPrefix("example.neg_rate"), 1_200_000, "2030-01-10"],
      [LOAN_F, 1_200_000, "2029-12-31"],
      [LOAN_F, 100_000, "2031-01-01"],
      ...INVALID_AS_OF.map((asOf): [LoanConfig, number, IsoDate] => [
        loanFWithPrefix("example.missing"),
        1_200_000,
        asOf,
      ]),
    ];
    for (const [loan, balance, asOf] of calls) {
      let thrown: unknown;
      let result: unknown;
      try {
        result = schedule(loan, balance, asOf);
      } catch (error) {
        thrown = error;
      }
      const at = `${loan.rate.source === "fact" ? loan.rate.fact_prefix : "config"} ${String(balance)} ${JSON.stringify(asOf)}`;
      expect(thrown instanceof UnknownFactError, at).toBe(false);
      expect(thrown, at).toBeUndefined();
      expect(result, at).toMatchObject({ ok: false });
    }
  });
});
