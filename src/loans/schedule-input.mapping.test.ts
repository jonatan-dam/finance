// T033 loans: which form scheduleInputFromConfig gives and where each field comes from
// (src/loans/SPEC.md § Schedule input from config; acceptance criteria M1–M4 and M12, examples Y1–Y5).
// Loans S, P and A are the synthetic loans of tests/helpers/schedule-input.ts.
import { describe, expect, it } from "vitest";
import type { LoanConfig } from "../config/index.js";
import { parseConfig } from "../config/index.js";
import {
  amortisationSchedule,
  DEFAULT_LOAN_CONVENTIONS,
  scheduleFromPayment,
  scheduleInputFromConfig,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { conv, MODES, m, pct, row, unwrap } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  LOAN_A,
  LOAN_P,
  LOAN_S,
  paymentInput,
  termInput,
} from "../../tests/helpers/schedule-input.js";

const AS_OF = "2026-12-31";
const RATE_12 = pct("12");
const RATE_0 = pct("0");

const y1 = (loan: LoanConfig) => scheduleInputFromConfig(loan, m(5_400_000), RATE_12, AS_OF);
const y2 = (loan: LoanConfig) => scheduleInputFromConfig(loan, m(1_000_000), RATE_0, AS_OF);

const Y1_RESULT = {
  ok: true,
  value: {
    kind: "term",
    terms: {
      principal: 5_400_000,
      annualRate: RATE_12,
      termMonths: 108,
      amortisation: "serial",
      feePerPayment: 0,
    },
    conventions: { interestRounding: "half-away-from-zero", maxRows: 1200 },
  },
};
const Y2_RESULT = {
  ok: true,
  value: {
    kind: "payment",
    balance: 1_000_000,
    annualRate: RATE_0,
    payment: 250_000,
    feePerPayment: 5_000,
    conventions: { interestRounding: "half-away-from-zero", maxRows: 1200 },
  },
};

describe("M1, M2: the form and the fields of the result", () => {
  it("Y1: a serial loan gives term, with the balance as principal and 108 months left", () => {
    expect(y1(LOAN_S)).toEqual(Y1_RESULT);
  });

  it("Y1: its schedule has 108 rows; row 1 has principal 50 000, interest 54 000, payment 104 000", () => {
    const { terms, conventions } = termInput(unwrap(y1(LOAN_S)));
    const rows = unwrap(amortisationSchedule(terms, conventions));
    expect(rows).toHaveLength(108);
    expect(rows[0]).toEqual(row(1, 104_000, 54_000, 50_000, 0, 5_350_000));
  });

  it("Y2: an annuity with monthly_payment_ore gives payment; the fee is not mixed into the payment", () => {
    expect(y2(LOAN_P)).toEqual(Y2_RESULT);
  });

  it("Y2: its schedule has 4 rows with payment 250 000 and fee 5 000 each", () => {
    const p = paymentInput(unwrap(y2(LOAN_P)));
    const rows = unwrap(
      scheduleFromPayment(p.balance, p.annualRate, p.payment, p.feePerPayment, p.conventions),
    );
    expect(rows).toEqual([
      row(1, 250_000, 0, 250_000, 5_000, 750_000),
      row(2, 250_000, 0, 250_000, 5_000, 500_000),
      row(3, 250_000, 0, 250_000, 5_000, 250_000),
      row(4, 250_000, 0, 250_000, 5_000, 0),
    ]);
  });

  it("Y3: monthly_payment_ore on a serial loan is ignored: the same result as Y1", () => {
    expect(y1({ ...LOAN_S, monthly_payment_ore: m(250_000) })).toEqual(Y1_RESULT);
  });

  it("Y4: an annuity with a payment and an ended term gives the same result as Y2, not term-ended", () => {
    const loan = {
      ...LOAN_P,
      principal_ore: m(2_000_000),
      term_months: 12,
      start_date: "2020-01-01",
    };
    expect(y2(loan)).toEqual(Y2_RESULT);
  });

  const partial: [string, Partial<LoanConfig>][] = [
    ["principal_ore", { principal_ore: m(2_000_000) }],
    ["term_months", { term_months: 12 }],
    ["start_date", { start_date: "2020-01-01" }],
    ["term_months and start_date", { term_months: 12, start_date: "2020-01-01" }],
  ];
  for (const [what, fields] of partial) {
    it(`M1: an annuity with monthly_payment_ore and only ${what} of the term set still gives payment`, () => {
      expect(y2({ ...LOAN_P, ...fields })).toEqual(Y2_RESULT);
    });
  }

  it("M1: an annuity without monthly_payment_ore gives term, with amortisation annuity", () => {
    expect(y1(LOAN_A)).toEqual({
      ok: true,
      value: {
        ...Y1_RESULT.value,
        terms: { ...Y1_RESULT.value.terms, amortisation: "annuity" },
      },
    });
  });

  it("M2: fees_per_payment_ore becomes feePerPayment of a term result and changes nothing else", () => {
    expect(y1({ ...LOAN_S, fees_per_payment_ore: m(5_000) })).toEqual({
      ok: true,
      value: {
        ...Y1_RESULT.value,
        terms: { ...Y1_RESULT.value.terms, feePerPayment: 5_000 },
      },
    });
  });
});

describe("M3: principal_ore has no effect", () => {
  for (const principal of [1, 5_399_999, 5_400_000, 20_000_000]) {
    it(`principal_ore ${String(principal)} gives the same result, for both forms`, () => {
      expect(y1({ ...LOAN_S, principal_ore: m(principal) })).toEqual(Y1_RESULT);
      expect(y2({ ...LOAN_P, principal_ore: m(principal) })).toEqual(Y2_RESULT);
    });
  }
});

describe("M4: conventions come from interest_rounding and max_schedule_rows", () => {
  it('"floor" and 600 give { interestRounding: "floor", maxRows: 600 }, for both forms', () => {
    const options = { interest_rounding: "floor", max_schedule_rows: 600 } as const;
    const expected = { interestRounding: "floor", maxRows: 600 };
    expect(unwrap(y1({ ...LOAN_S, ...options })).conventions).toEqual(expected);
    expect(unwrap(y2({ ...LOAN_P, ...options })).conventions).toEqual(expected);
  });

  it("each of the five rounding modes is passed on unchanged", () => {
    for (const mode of MODES)
      expect(unwrap(y1({ ...LOAN_S, interest_rounding: mode })).conventions).toEqual(
        conv(mode, 1200),
      );
  });

  it("loans parsed by parseConfig without the two options give DEFAULT_LOAN_CONVENTIONS", () => {
    const { loans } = valueOf(parseConfig(validConfig(), "/synthetic/instance.json"));
    const inputs = loans.map((loan) => unwrap(y1(loan)));
    expect(inputs.map((input) => input.kind)).toEqual(["term", "payment"]);
    for (const input of inputs) expect(input.conventions).toEqual(DEFAULT_LOAN_CONVENTIONS);
  });
});

describe("M12: the mapping does not compare the remaining months with max_schedule_rows", () => {
  it("Y5: 108 months with max_schedule_rows 100 gives ok; amortisationSchedule then gives invalid-terms termMonths", () => {
    const { terms, conventions } = termInput(unwrap(y1({ ...LOAN_S, max_schedule_rows: 100 })));
    expect(terms.termMonths).toBe(108);
    expect(conventions.maxRows).toBe(100);
    expect(amortisationSchedule(terms, conventions)).toEqual({
      ok: false,
      error: { kind: "invalid-terms", field: "termMonths" },
    });
  });
});
