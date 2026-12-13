// T017 loans Amortisation: validation, zero balance, default conventions and thrown errors
// (src/loans/SPEC.md § Amortisation › Rules › Zero balance, Validation, Thrown errors; acceptance
// criteria A10, A11, A12, A13, A18; examples X9–X15, X17, X18).
import { describe, expect, it } from "vitest";
import type { Money, Rate, RoundingMode } from "../core/index.js";
import type { Amortisation, LoanConventions, LoanTerms, LoanTermsError } from "./index.js";
import { amortisationSchedule, DEFAULT_LOAN_CONVENTIONS, scheduleFromPayment } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { conv, m, MODES, pct } from "../../tests/helpers/loans.js";

/** A number that is not a Money (fractional, -0, NaN), typed as Money to reach validation. */
const notMoney = (x: number): Money => x as Money;
const invalid = (field: string) =>
  ({ ok: false, error: { kind: "invalid-terms", field } }) as const;
const EMPTY = { ok: true, value: [] } as const;

// ---- amortisationSchedule inputs ----

type ScheduleInput = { terms: LoanTerms; conventions?: LoanConventions };

const VALID_TERMS: LoanTerms = {
  principal: m(100_000),
  annualRate: pct("12"),
  termMonths: 12,
  amortisation: "annuity",
  feePerPayment: m(0),
};

function runSchedule(input: ScheduleInput): ReturnType<typeof amortisationSchedule> {
  return input.conventions === undefined
    ? amortisationSchedule(input.terms)
    : amortisationSchedule(input.terms, input.conventions);
}

/** Conventions with one field changed; starts from the default values when none were given. */
function withConventions(input: ScheduleInput, change: Partial<LoanConventions>): ScheduleInput {
  const base = input.conventions ?? conv("half-away-from-zero", 1200);
  return { ...input, conventions: { ...base, ...change } };
}

/**
 * The Rules table for amortisationSchedule: order, field, and ways to make only that row fail.
 * Row 8 (termMonths ≤ maxRows) is made to fail with termMonths 1 201 under default conventions (X13).
 */
const SCHEDULE_ROWS: {
  order: number;
  field: string;
  breaks: [string, (input: ScheduleInput) => ScheduleInput][];
}[] = [
  {
    order: 1,
    field: "principal",
    breaks: [
      ["X10 principal −1", (i) => ({ ...i, terms: { ...i.terms, principal: m(-1) } })],
      ["principal 1.5", (i) => ({ ...i, terms: { ...i.terms, principal: notMoney(1.5) } })],
      ["principal NaN", (i) => ({ ...i, terms: { ...i.terms, principal: notMoney(Number.NaN) } })],
      ["principal −0", (i) => ({ ...i, terms: { ...i.terms, principal: notMoney(-0) } })],
    ],
  },
  {
    order: 2,
    field: "annualRate",
    breaks: [
      ["X12 annualRate −1 %", (i) => ({ ...i, terms: { ...i.terms, annualRate: pct("-1") } })],
    ],
  },
  {
    order: 3,
    field: "termMonths",
    breaks: [
      ["X11 termMonths 0", (i) => ({ ...i, terms: { ...i.terms, termMonths: 0 } })],
      ["X11 termMonths 1.5", (i) => ({ ...i, terms: { ...i.terms, termMonths: 1.5 } })],
      ["termMonths −1", (i) => ({ ...i, terms: { ...i.terms, termMonths: -1 } })],
      ["termMonths NaN", (i) => ({ ...i, terms: { ...i.terms, termMonths: Number.NaN } })],
    ],
  },
  {
    order: 4,
    field: "amortisation",
    breaks: [
      [
        'amortisation "bullet"',
        (i) => ({ ...i, terms: { ...i.terms, amortisation: "bullet" as Amortisation } }),
      ],
    ],
  },
  {
    order: 5,
    field: "feePerPayment",
    breaks: [
      ["feePerPayment −1", (i) => ({ ...i, terms: { ...i.terms, feePerPayment: m(-1) } })],
      ["feePerPayment 0.5", (i) => ({ ...i, terms: { ...i.terms, feePerPayment: notMoney(0.5) } })],
    ],
  },
  {
    order: 6,
    field: "conventions.interestRounding",
    breaks: [
      [
        'interestRounding "round"',
        (i) => withConventions(i, { interestRounding: "round" as RoundingMode }),
      ],
    ],
  },
  {
    order: 7,
    field: "conventions.maxRows",
    breaks: [
      ["X14 maxRows 0", (i) => withConventions(i, { maxRows: 0 })],
      ["maxRows 1.5", (i) => withConventions(i, { maxRows: 1.5 })],
      ["maxRows −1", (i) => withConventions(i, { maxRows: -1 })],
    ],
  },
  {
    order: 8,
    field: "termMonths",
    breaks: [
      [
        "X13 termMonths 1 201, default conventions",
        (i) => ({ ...i, terms: { ...i.terms, termMonths: 1201 } }),
      ],
    ],
  },
];

// ---- scheduleFromPayment inputs ----

type PaymentInput = {
  balance: Money;
  annualRate: Rate;
  payment: Money;
  feePerPayment: Money;
  conventions?: LoanConventions;
};

const VALID_PAYMENT: PaymentInput = {
  balance: m(100_000),
  annualRate: pct("12"),
  payment: m(30_000),
  feePerPayment: m(0),
};

function runPayment(i: PaymentInput): ReturnType<typeof scheduleFromPayment> {
  return i.conventions === undefined
    ? scheduleFromPayment(i.balance, i.annualRate, i.payment, i.feePerPayment)
    : scheduleFromPayment(i.balance, i.annualRate, i.payment, i.feePerPayment, i.conventions);
}

function withPaymentConventions(i: PaymentInput, change: Partial<LoanConventions>): PaymentInput {
  const base = i.conventions ?? conv("half-away-from-zero", 1200);
  return { ...i, conventions: { ...base, ...change } };
}

/** The Rules table for scheduleFromPayment. */
const PAYMENT_ROWS: {
  order: number;
  field: string;
  breaks: [string, (input: PaymentInput) => PaymentInput][];
}[] = [
  {
    order: 1,
    field: "balance",
    breaks: [
      ["balance −1", (i) => ({ ...i, balance: m(-1) })],
      ["balance 1.5", (i) => ({ ...i, balance: notMoney(1.5) })],
      ["balance −0", (i) => ({ ...i, balance: notMoney(-0) })],
    ],
  },
  {
    order: 2,
    field: "annualRate",
    breaks: [["annualRate −1 %", (i) => ({ ...i, annualRate: pct("-1") })]],
  },
  {
    order: 3,
    field: "payment",
    breaks: [
      ["X15 payment 0", (i) => ({ ...i, payment: m(0) })],
      ["payment −1", (i) => ({ ...i, payment: m(-1) })],
      ["payment 1.5", (i) => ({ ...i, payment: notMoney(1.5) })],
    ],
  },
  {
    order: 4,
    field: "feePerPayment",
    breaks: [
      ["feePerPayment −1", (i) => ({ ...i, feePerPayment: m(-1) })],
      ["feePerPayment 0.5", (i) => ({ ...i, feePerPayment: notMoney(0.5) })],
    ],
  },
  {
    order: 5,
    field: "conventions.interestRounding",
    breaks: [
      [
        'interestRounding "round"',
        (i) => withPaymentConventions(i, { interestRounding: "round" as RoundingMode }),
      ],
    ],
  },
  {
    order: 6,
    field: "conventions.maxRows",
    breaks: [
      ["maxRows 0", (i) => withPaymentConventions(i, { maxRows: 0 })],
      ["maxRows 2.5", (i) => withPaymentConventions(i, { maxRows: 2.5 })],
    ],
  },
];

/** Every (earlier row, later row) pair of a table, with the first way to break each. */
function pairs<T>(
  rows: { order: number; field: string; breaks: [string, (i: T) => T][] }[],
  skip: (a: number, b: number) => boolean,
): [string, (i: T) => T, string][] {
  const out: [string, (i: T) => T, string][] = [];
  for (const a of rows)
    for (const b of rows) {
      const [aName, aBreak] = a.breaks[0] ?? ["", (i: T) => i];
      const [bName, bBreak] = b.breaks[0] ?? ["", (i: T) => i];
      if (a.order < b.order && !skip(a.order, b.order))
        out.push([
          `rows ${String(a.order)} and ${String(b.order)}: ${aName}, ${bName}`,
          (i) => bBreak(aBreak(i)),
          a.field,
        ]);
    }
  return out;
}

describe("A11 amortisationSchedule validation: invalid-terms with the field of the Rules table", () => {
  for (const r of SCHEDULE_ROWS)
    it.each(r.breaks)(`row ${String(r.order)} (${r.field}): %s`, (_name, brk) => {
      expect(runSchedule(brk({ terms: VALID_TERMS }))).toEqual(invalid(r.field));
    });

  it("row 8 with explicit conventions: termMonths 5 with maxRows 4 gives termMonths", () => {
    expect(amortisationSchedule({ ...VALID_TERMS, termMonths: 5 }, conv("floor", 4))).toEqual(
      invalid("termMonths"),
    );
  });

  // Row 8 needs a valid maxRows, so it is not paired with row 7; rows 3 and 8 name the same field.
  it.each(pairs(SCHEDULE_ROWS, (a, b) => b === 8 && (a === 7 || a === 3)))(
    "two invalid fields, %s: the earlier row's field is returned",
    (_name, brk, field) => {
      expect(runSchedule(brk({ terms: VALID_TERMS }))).toEqual(invalid(field));
    },
  );

  it("validation runs before the zero-balance rule: principal 0 with termMonths 0 gives termMonths", () => {
    expect(amortisationSchedule({ ...VALID_TERMS, principal: m(0), termMonths: 0 })).toEqual(
      invalid("termMonths"),
    );
  });

  it("principal 0 with each later invalid field still fails with that field", () => {
    for (const r of SCHEDULE_ROWS.filter((x) => x.order > 1)) {
      const [, brk] = r.breaks[0] ?? ["", (i: ScheduleInput) => i];
      const input = brk({ terms: { ...VALID_TERMS, principal: m(0) } });
      expect(runSchedule(input), `row ${String(r.order)}`).toEqual(invalid(r.field));
    }
  });
});

describe("A11 scheduleFromPayment validation: invalid-terms with the field of the Rules table", () => {
  for (const r of PAYMENT_ROWS)
    it.each(r.breaks)(`row ${String(r.order)} (${r.field}): %s`, (_name, brk) => {
      expect(runPayment(brk(VALID_PAYMENT))).toEqual(invalid(r.field));
    });

  it.each(pairs(PAYMENT_ROWS, () => false))(
    "two invalid fields, %s: the earlier row's field is returned",
    (_name, brk, field) => {
      expect(runPayment(brk(VALID_PAYMENT))).toEqual(invalid(field));
    },
  );

  it("balance 0 with payment 0 gives payment (validation before the zero-balance rule)", () => {
    expect(scheduleFromPayment(m(0), pct("12"), m(0), m(0))).toEqual(invalid("payment"));
  });

  it("a payment ≤ row 1's interest with an invalid fee gives invalid-terms, not payment-too-low", () => {
    expect(scheduleFromPayment(m(100_000), pct("12"), m(1_000), m(-1))).toEqual(
      invalid("feePerPayment"),
    );
  });
});

describe("A12 termMonths greater than maxRows is invalid-terms termMonths; equal is accepted", () => {
  it("X13: termMonths 1 201 with default conventions is invalid-terms termMonths", () => {
    for (const amortisation of ["annuity", "serial"] as const)
      expect(amortisationSchedule({ ...VALID_TERMS, amortisation, termMonths: 1201 })).toEqual(
        invalid("termMonths"),
      );
  });

  it("X13: termMonths 1 200 with default conventions is accepted (both kinds)", () => {
    for (const amortisation of ["annuity", "serial"] as const) {
      const result = amortisationSchedule({ ...VALID_TERMS, amortisation, termMonths: 1200 });
      expect(result.ok, amortisation).toBe(true);
    }
  });

  it("termMonths equal to a custom maxRows 6 is accepted; 7 is invalid-terms termMonths", () => {
    const terms: LoanTerms = { ...VALID_TERMS, termMonths: 6 };
    expect(amortisationSchedule(terms, conv("half-even", 6)).ok).toBe(true);
    expect(amortisationSchedule({ ...terms, termMonths: 7 }, conv("half-even", 6))).toEqual(
      invalid("termMonths"),
    );
  });
});

describe("A10 a zero principal or balance with valid other input gives ok with no rows (X9)", () => {
  it.each(["annuity", "serial"] as const)(
    "amortisationSchedule %s, principal 0",
    (amortisation) => {
      for (const rate of ["0", "12", "30"])
        expect(
          amortisationSchedule({
            principal: m(0),
            annualRate: pct(rate),
            termMonths: 360,
            amortisation,
            feePerPayment: m(5_000),
          }),
        ).toEqual(EMPTY);
    },
  );

  it("scheduleFromPayment, balance 0", () => {
    expect(scheduleFromPayment(m(0), pct("12"), m(30_000), m(5_000))).toEqual(EMPTY);
    expect(scheduleFromPayment(m(0), pct("0"), m(1), m(0), conv("ceil", 1))).toEqual(EMPTY);
  });
});

describe("A13 omitting conventions equals passing DEFAULT_LOAN_CONVENTIONS", () => {
  it("DEFAULT_LOAN_CONVENTIONS is { interestRounding: half-away-from-zero, maxRows: 1200 }", () => {
    expect({ ...DEFAULT_LOAN_CONVENTIONS }).toEqual({
      interestRounding: "half-away-from-zero",
      maxRows: 1200,
    });
  });

  const terms: LoanTerms[] = [
    { ...VALID_TERMS, amortisation: "annuity" },
    { ...VALID_TERMS, amortisation: "serial", feePerPayment: m(5_000) },
    // X5's tie: 250 at 12 % is 2.5 øre, so the rounding mode shows in the result.
    { ...VALID_TERMS, principal: m(250), termMonths: 1 },
    { ...VALID_TERMS, termMonths: 1201 },
  ];
  it.each(terms)("amortisationSchedule %#: same result with and without conventions", (t) => {
    expect(amortisationSchedule(t)).toEqual(amortisationSchedule(t, DEFAULT_LOAN_CONVENTIONS));
  });

  it("scheduleFromPayment: same result with and without conventions", () => {
    const cases: [number, string, number][] = [
      [100_000, "12", 30_000],
      [250, "12", 100], // a tie in row 1's interest
      [10_000_000_000, "0", 8_333_333], // 1 201 rows needed: over the default maxRows
    ];
    for (const [b, r, p] of cases)
      expect(scheduleFromPayment(m(b), pct(r), m(p), m(0))).toEqual(
        scheduleFromPayment(m(b), pct(r), m(p), m(0), DEFAULT_LOAN_CONVENTIONS),
      );
  });

  it("the default rounding is half-away-from-zero: 250 at 12 % over 1 month has interest 3", () => {
    const result = amortisationSchedule({ ...VALID_TERMS, principal: m(250), termMonths: 1 });
    expect(result).toEqual({
      ok: true,
      value: [{ index: 1, payment: 253, interest: 3, principal: 250, fee: 0, balanceAfter: 0 }],
    });
  });

  it("the default maxRows is 1 200: a fixed payment needing 1 201 rows is too low, 1 200 rows is not", () => {
    // Rate 0: 1 200 000 øre at 1 000 a month takes exactly 1 200 rows; 1 200 001 øre takes 1 201.
    expect(scheduleFromPayment(m(1_200_000), pct("0"), m(1_000), m(0)).ok).toBe(true);
    expect(scheduleFromPayment(m(1_200_001), pct("0"), m(1_000), m(0))).toEqual({
      ok: false,
      error: { kind: "payment-too-low" },
    });
  });
});

describe("A18 thrown errors: TypeError for a foreign Rate, RangeError past the safe range, two error kinds", () => {
  /** X18: values typed as Rate that core did not create. */
  const foreignRates: [string, Rate][] = [
    ["{}", {} as Rate],
    ['{ __brand: "Rate" }', { __brand: "Rate" }],
  ];

  it.each(foreignRates)(
    "X18 amortisationSchedule with annualRate %s throws TypeError (both kinds)",
    (_n, rate) => {
      for (const amortisation of ["annuity", "serial"] as const)
        expect(() =>
          amortisationSchedule({ ...VALID_TERMS, amortisation, annualRate: rate }),
        ).toThrow(TypeError);
    },
  );

  it.each(foreignRates)(
    "X18 scheduleFromPayment with annualRate %s throws TypeError",
    (_n, rate) => {
      expect(() => scheduleFromPayment(m(100_000), rate, m(30_000), m(0))).toThrow(TypeError);
    },
  );

  it("X18 with a zero principal or balance: validation (row 2) still runs first, so TypeError", () => {
    expect(() =>
      amortisationSchedule({ ...VALID_TERMS, principal: m(0), annualRate: {} as Rate }),
    ).toThrow(TypeError);
    expect(() => scheduleFromPayment(m(0), {} as Rate, m(30_000), m(0))).toThrow(TypeError);
  });

  it.each(MODES)(
    "X17 annuity of MAX_SAFE_INTEGER øre at 12 percent over 1 month (%s) throws RangeError",
    (mode) => {
      const terms: LoanTerms = {
        principal: m(Number.MAX_SAFE_INTEGER),
        annualRate: pct("12"),
        termMonths: 1,
        amortisation: "annuity",
        feePerPayment: m(0),
      };
      expect(() => amortisationSchedule(terms, conv(mode, 1200))).toThrow(RangeError);
    },
  );

  it("LoanTermsError has exactly the kinds invalid-terms and payment-too-low (checked by the type checker)", () => {
    const kinds: Record<LoanTermsError["kind"], true> = {
      "invalid-terms": true,
      "payment-too-low": true,
    };
    expect(Object.keys(kinds).sort()).toEqual(["invalid-terms", "payment-too-low"]);
    // Every error a call returns is one of the two kinds.
    const results = [
      amortisationSchedule({ ...VALID_TERMS, principal: m(-1) }),
      scheduleFromPayment(m(100_000), pct("12"), m(1_000), m(0)),
    ];
    for (const r of results) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(Object.keys(kinds)).toContain(r.error.kind);
    }
  });
});
