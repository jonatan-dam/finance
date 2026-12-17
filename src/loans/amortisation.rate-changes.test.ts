// T035 loans: the rate-change schedule functions amortisationScheduleWithRateChanges and
// scheduleFromPaymentWithRateChanges (src/loans/SPEC.md § Rate changes within a schedule › Rate-change
// rules; acceptance criteria K1–K8, examples W1–W10). "12 %" is pct("12"). Default conventions and fee 0
// unless stated. Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { Rate } from "../core/index.js";
import { allocate } from "../core/index.js";
import type { Amortisation, LoanConventions, LoanTerms, RateChange, ScheduleRow } from "./index.js";
import {
  amortisationSchedule,
  amortisationScheduleWithRateChanges,
  DEFAULT_LOAN_CONVENTIONS,
  monthlyInterest,
  scheduleFromPayment,
  scheduleFromPaymentWithRateChanges,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { conv, m, MODES, pct, row, unwrap } from "../../tests/helpers/loans.js";

const MAX = Number.MAX_SAFE_INTEGER;
const TOO_LOW = { ok: false, error: { kind: "payment-too-low" } } as const;
const invalid = (field: string) =>
  ({ ok: false, error: { kind: "invalid-terms", field } }) as const;

function terms(
  principal: number,
  rate: Rate,
  termMonths: number,
  amortisation: Amortisation,
  fee = 0,
): LoanTerms {
  return {
    principal: m(principal),
    annualRate: rate,
    termMonths,
    amortisation,
    feePerPayment: m(fee),
  };
}

/** `{ fromRow, annualRate }`; the SPEC writes `{2, 0}` for { fromRow: 2, annualRate: pct("0") }. */
const ch = (fromRow: number, annualRate: Rate): RateChange => ({ fromRow, annualRate });

/** X3's rows: annuity 1 000 at rate 0 over 3 months. */
const X3_ROWS = [
  row(1, 334, 0, 334, 0, 666),
  row(2, 334, 0, 334, 0, 332),
  row(3, 332, 0, 332, 0, 0),
];
/** X8's rows: scheduleFromPayment(1 000, rate 0, 300, 0). */
const X8_ROWS = [
  row(1, 300, 0, 300, 0, 700),
  row(2, 300, 0, 300, 0, 400),
  row(3, 300, 0, 300, 0, 100),
  row(4, 100, 0, 100, 0, 0),
];

/** The rate of row i: the last change with fromRow ≤ i, else the base rate (Rate of a row). */
function rateOfRow(base: Rate, changes: readonly RateChange[], i: number): Rate {
  let rate = base;
  for (const c of changes) if (c.fromRow <= i) rate = c.annualRate;
  return rate;
}

/** Each row's interest is monthlyInterest(opening balance, rate of that row, mode). */
function expectRowInterest(
  rows: readonly ScheduleRow[],
  balance: number,
  base: Rate,
  changes: readonly RateChange[],
  conventions: LoanConventions = DEFAULT_LOAN_CONVENTIONS,
): void {
  let opening = balance;
  for (const r of rows) {
    const rate = rateOfRow(base, changes, r.index);
    expect(r.interest, `row ${String(r.index)}`).toBe(
      monthlyInterest(m(opening), rate, conventions.interestRounding),
    );
    opening = r.balanceAfter;
  }
}

describe("K1 no changes: both functions with changes [] give exactly the T012 result, failures included", () => {
  it("W1: annuity 1 000, rate 0, 3 months, changes [] gives X3's rows (334, 334, 332)", () => {
    expect(amortisationScheduleWithRateChanges(terms(1_000, pct("0"), 3, "annuity"), [])).toEqual({
      ok: true,
      value: X3_ROWS,
    });
  });

  const termCases: [string, LoanTerms, LoanConventions | undefined][] = [
    [
      "X1 serial 1 200 000, 12 %, 12 months, fee 5 000",
      terms(1_200_000, pct("12"), 12, "serial", 5_000),
      undefined,
    ],
    ["X2 serial 1 000, rate 0, 3 months", terms(1_000, pct("0"), 3, "serial"), undefined],
    [
      "X4 annuity 100 000, 12 %, 2 months, ceil",
      terms(100_000, pct("12"), 2, "annuity"),
      conv("ceil", 1200),
    ],
    ["X9 principal 0", terms(0, pct("12"), 12, "annuity"), undefined],
    ["X10 principal −1", terms(-1, pct("12"), 12, "serial"), undefined],
    ["X11 termMonths 0", terms(1_000, pct("12"), 0, "annuity"), undefined],
    ["X12 annualRate −1 %", terms(1_000, pct("-1"), 3, "serial"), undefined],
    ["X13 termMonths 1 201", terms(1_000, pct("12"), 1_201, "annuity"), undefined],
    ["X14 maxRows 0", terms(1_000, pct("12"), 3, "annuity"), conv("half-away-from-zero", 0)],
  ];
  for (const [name, t, conventions] of termCases)
    it(`${name}: amortisationScheduleWithRateChanges with [] equals amortisationSchedule`, () => {
      expect(amortisationScheduleWithRateChanges(t, [], conventions)).toEqual(
        amortisationSchedule(t, conventions),
      );
    });

  const paymentCases: [string, number, Rate, number, number, LoanConventions | undefined][] = [
    ["X6 (100 000, 12 %, 30 000)", 100_000, pct("12"), 30_000, 0, undefined],
    ["X7 (100 000, 12 %, 1 000): payment-too-low", 100_000, pct("12"), 1_000, 0, undefined],
    [
      "X7 with payment 1 001 and maxRows 2: payment-too-low",
      100_000,
      pct("12"),
      1_001,
      0,
      conv("half-away-from-zero", 2),
    ],
    ["X8 (1 000, rate 0, 300) with fee 5 000", 1_000, pct("0"), 300, 5_000, undefined],
    ["X9 balance 0", 0, pct("12"), 300, 0, undefined],
    ["X15 payment 0", 100_000, pct("12"), 0, 0, undefined],
  ];
  for (const [name, balance, rate, payment, fee, conventions] of paymentCases)
    it(`${name}: scheduleFromPaymentWithRateChanges with [] equals scheduleFromPayment`, () => {
      expect(
        scheduleFromPaymentWithRateChanges(m(balance), rate, m(payment), m(fee), [], conventions),
      ).toEqual(scheduleFromPayment(m(balance), rate, m(payment), m(fee), conventions));
    });

  it("omitting conventions equals passing DEFAULT_LOAN_CONVENTIONS, for both functions", () => {
    const changes = [ch(2, pct("12"))];
    const t = terms(1_200, pct("0"), 3, "annuity");
    expect(amortisationScheduleWithRateChanges(t, changes)).toEqual(
      amortisationScheduleWithRateChanges(t, changes, DEFAULT_LOAN_CONVENTIONS),
    );
    expect(scheduleFromPaymentWithRateChanges(m(1_000), pct("0"), m(300), m(0), changes)).toEqual(
      scheduleFromPaymentWithRateChanges(
        m(1_000),
        pct("0"),
        m(300),
        m(0),
        changes,
        DEFAULT_LOAN_CONVENTIONS,
      ),
    );
  });
});

describe("K2 rate of a row: interest is monthlyInterest(opening balance, rate of the last change with fromRow ≤ the row)", () => {
  it("W5: serial, rows 1–6 at 12 % and rows 7–12 at 0", () => {
    const changes = [ch(7, pct("0"))];
    const rows = unwrap(
      amortisationScheduleWithRateChanges(
        terms(1_200_000, pct("12"), 12, "serial", 5_000),
        changes,
      ),
    );
    expectRowInterest(rows, 1_200_000, pct("12"), changes);
  });

  it("W6: fixed payment, row 1 at 0 and rows 2–4 at 12 %", () => {
    const changes = [ch(2, pct("12"))];
    const rows = unwrap(
      scheduleFromPaymentWithRateChanges(m(1_000), pct("0"), m(300), m(0), changes),
    );
    expectRowInterest(rows, 1_000, pct("0"), changes);
  });

  it("several changes: serial 1 200 000 at 4 %, 6 % from row 4, 3 % from row 8, 0 from row 11, every rounding mode", () => {
    const changes = [ch(4, pct("6")), ch(8, pct("3")), ch(11, pct("0"))];
    for (const mode of MODES) {
      const conventions = conv(mode, 1200);
      const rows = unwrap(
        amortisationScheduleWithRateChanges(
          terms(1_200_000, pct("4"), 12, "serial"),
          changes,
          conventions,
        ),
      );
      expect(rows, mode).toHaveLength(12);
      expectRowInterest(rows, 1_200_000, pct("4"), changes, conventions);
    }
  });
});

describe("K3 annuity with a term: a change to a different value recomputes the payment from that row", () => {
  it("W2: annuity 100 000, 12 %, 2 months, 0 from row 2: row 1 as X4, row 2 pays 50 249", () => {
    expect(
      amortisationScheduleWithRateChanges(terms(100_000, pct("12"), 2, "annuity"), [
        ch(2, pct("0")),
      ]),
    ).toEqual({
      ok: true,
      value: [row(1, 50_751, 1_000, 49_751, 0, 50_249), row(2, 50_249, 0, 50_249, 0, 0)],
    });
  });

  it("W3: annuity 1 200, rate 0, 3 months, 12 % from row 2: row 1 pays 400, then the new payment 406", () => {
    expect(
      amortisationScheduleWithRateChanges(terms(1_200, pct("0"), 3, "annuity"), [ch(2, pct("12"))]),
    ).toEqual({
      ok: true,
      value: [row(1, 400, 0, 400, 0, 800), row(2, 406, 8, 398, 0, 402), row(3, 406, 4, 402, 0, 0)],
    });
  });

  it("W3: the new payment is the T012 annuity payment for (800, 12 %, 2 rows), the smallest that clears: 406, not 405", () => {
    const rows = unwrap(
      amortisationScheduleWithRateChanges(terms(1_200, pct("0"), 3, "annuity"), [ch(2, pct("12"))]),
    );
    const clearing = unwrap(amortisationSchedule(terms(800, pct("12"), 2, "annuity")));
    expect(rows[1]?.payment).toBe(clearing[0]?.payment);
    expect(rows[1]?.payment).toBe(406);
    expect(
      scheduleFromPayment(m(800), pct("12"), m(405), m(0), conv("half-away-from-zero", 2)),
    ).toEqual(TOO_LOW);
  });

  it("each run from a change row up to the row before the next change equals the first rows of amortisationSchedule(opening balance, new rate, remaining rows)", () => {
    const changes = [ch(4, pct("6")), ch(8, pct("3"))];
    const rows = unwrap(
      amortisationScheduleWithRateChanges(
        terms(1_200_000, pct("4"), 12, "annuity", 1_000),
        changes,
      ),
    );
    expect(rows).toHaveLength(12);
    const runs: [first: number, last: number, rate: Rate][] = [
      [1, 3, pct("4")],
      [4, 7, pct("6")],
      [8, 12, pct("3")],
    ];
    for (const [first, last, rate] of runs) {
      const opening = first === 1 ? 1_200_000 : (rows[first - 2]?.balanceAfter ?? -1);
      const single = unwrap(
        amortisationSchedule(terms(opening, rate, 12 - first + 1, "annuity", 1_000)),
      );
      const expected = single
        .slice(0, last - first + 1)
        .map((r, i) => ({ ...r, index: first + i }));
      expect(rows.slice(first - 1, last), `rows ${String(first)}–${String(last)}`).toEqual(
        expected,
      );
    }
  });

  it("a rise to 30 % on the last row still ends within termMonths, never payment-too-low", () => {
    const result = amortisationScheduleWithRateChanges(terms(1_000_000, pct("0"), 12, "annuity"), [
      ch(12, pct("30")),
    ]);
    const rows = unwrap(result);
    expect(rows).toHaveLength(12);
    const last = rows[11];
    expect(last?.balanceAfter).toBe(0);
    expect(last?.interest).toBe(
      monthlyInterest(rows[10]?.balanceAfter ?? m(-1), pct("30"), "half-away-from-zero"),
    );
  });

  it("a fall to 0 on row 2 of a 600-month annuity gives at most 600 rows and ends at 0", () => {
    const rows = unwrap(
      amortisationScheduleWithRateChanges(terms(10_000_000_000, pct("30"), 600, "annuity"), [
        ch(2, pct("0")),
      ]),
    );
    expect(rows.length).toBeLessThanOrEqual(600);
    expect(rows.at(-1)?.balanceAfter).toBe(0);
  });
});

describe("K4 only on change: an annuity change to the value in force changes nothing", () => {
  it("W4: annuity 1 000, rate 0, 3 months, 0 from row 2 gives X3's rows (a recomputed payment would be 333)", () => {
    expect(
      amortisationScheduleWithRateChanges(terms(1_000, pct("0"), 3, "annuity"), [ch(2, pct("0"))]),
    ).toEqual({ ok: true, value: X3_ROWS });
    expect(unwrap(amortisationSchedule(terms(666, pct("0"), 2, "annuity")))[0]?.payment).toBe(333);
  });

  it("a change to an equal rate written differently (12 and 12.00) changes nothing", () => {
    const t = terms(100_000, pct("12"), 6, "annuity");
    expect(amortisationScheduleWithRateChanges(t, [ch(3, pct("12.00"))])).toEqual(
      amortisationSchedule(t),
    );
  });

  it("a change back to the rate of the row before (4 %, 6 % from row 3, 6 % again from row 5) recomputes only at row 3", () => {
    const t = terms(1_200_000, pct("4"), 12, "annuity");
    expect(amortisationScheduleWithRateChanges(t, [ch(3, pct("6")), ch(5, pct("6"))])).toEqual(
      amortisationScheduleWithRateChanges(t, [ch(3, pct("6"))]),
    );
  });
});

describe("K5 serial: the principal parts are allocate(principal, termMonths) and the row count is amortisationSchedule's", () => {
  it("W5: serial 1 200 000, 12 %, 12 months, fee 5 000, 0 from row 7", () => {
    const rows = unwrap(
      amortisationScheduleWithRateChanges(terms(1_200_000, pct("12"), 12, "serial", 5_000), [
        ch(7, pct("0")),
      ]),
    );
    const interest = [12_000, 11_000, 10_000, 9_000, 8_000, 7_000, 0, 0, 0, 0, 0, 0];
    expect(rows).toEqual(
      interest.map((int, i) =>
        row(i + 1, 100_000 + int, int, 100_000, 5_000, 1_200_000 - 100_000 * (i + 1)),
      ),
    );
    expect(rows.reduce((s, r) => s + r.interest, 0)).toBe(57_000);
  });

  it("serial 1 000, 3 months, 30 % from row 2: parts 334, 333, 333 as allocate gives", () => {
    const rows = unwrap(
      amortisationScheduleWithRateChanges(terms(1_000, pct("0"), 3, "serial"), [ch(2, pct("30"))]),
    );
    expect(rows.map((r) => r.principal)).toEqual(allocate(m(1_000), 3));
  });

  it("serial principal 2 over 5 months: 2 rows, with or without changes", () => {
    const t = terms(2, pct("12"), 5, "serial");
    expect(unwrap(amortisationSchedule(t))).toHaveLength(2);
    for (const changes of [
      [ch(2, pct("0"))],
      [ch(2, pct("30")), ch(3, pct("1"))],
      [ch(6, pct("5"))],
    ])
      expect(unwrap(amortisationScheduleWithRateChanges(t, changes))).toHaveLength(2);
  });
});

describe("K6 fixed payment: the payment never changes", () => {
  it("W6: (1 000, rate 0, 300, 0) with 12 % from row 2: interest 0, 7, 4, 1; payment 300, 300, 300, 112", () => {
    expect(
      scheduleFromPaymentWithRateChanges(m(1_000), pct("0"), m(300), m(0), [ch(2, pct("12"))]),
    ).toEqual({
      ok: true,
      value: [
        row(1, 300, 0, 300, 0, 700),
        row(2, 300, 7, 293, 0, 407),
        row(3, 300, 4, 296, 0, 111),
        row(4, 112, 1, 111, 0, 0),
      ],
    });
  });

  it("W7: (100 000, rate 0, 1 000, 0) with 24 % from row 2 gives payment-too-low (row 2 interest 1 980 ≥ 1 000)", () => {
    expect(
      scheduleFromPaymentWithRateChanges(m(100_000), pct("0"), m(1_000), m(0), [ch(2, pct("24"))]),
    ).toEqual(TOO_LOW);
  });

  it("W7 variant: payment-too-low also when a later change would lower the rate again (0 from row 3)", () => {
    expect(
      scheduleFromPaymentWithRateChanges(m(100_000), pct("0"), m(1_000), m(0), [
        ch(2, pct("24")),
        ch(3, pct("0")),
      ]),
    ).toEqual(TOO_LOW);
  });

  it("a row whose interest equals the payment gives payment-too-low (101 000 at 0, then 12 %, payment 1 000)", () => {
    // Row 1 at rate 0 repays 1 000, leaving 100 000; row 2's interest at 12 % is 1 000, equal to the payment.
    expect(
      scheduleFromPaymentWithRateChanges(m(101_000), pct("0"), m(1_000), m(0), [ch(2, pct("12"))]),
    ).toEqual(TOO_LOW);
  });

  it("W8: (1 000, rate 0, 300, 0) with 12 % from row 5 gives X8's rows (the schedule ends at row 4)", () => {
    expect(
      scheduleFromPaymentWithRateChanges(m(1_000), pct("0"), m(300), m(0), [ch(5, pct("12"))]),
    ).toEqual({ ok: true, value: X8_ROWS });
  });

  it("W1 with fromRow 4: annuity 1 000, rate 0, 3 months, 12 % from row 4 gives X3's rows", () => {
    expect(
      amortisationScheduleWithRateChanges(terms(1_000, pct("0"), 3, "annuity"), [ch(4, pct("12"))]),
    ).toEqual({ ok: true, value: X3_ROWS });
  });

  it("maxRows: W6 has 4 rows, so maxRows 4 succeeds and maxRows 3 gives payment-too-low", () => {
    const changes = [ch(2, pct("12"))];
    const run = (maxRows: number) =>
      scheduleFromPaymentWithRateChanges(
        m(1_000),
        pct("0"),
        m(300),
        m(0),
        changes,
        conv("half-away-from-zero", maxRows),
      );
    expect(unwrap(run(4))).toHaveLength(4);
    expect(run(3)).toEqual(TOO_LOW);
  });

  it("early checks without iterating: payment ≤ row 1's interest, and ceil(balance ÷ payment) > maxRows, with maxRows 10⁹", () => {
    const huge = conv("half-away-from-zero", 1_000_000_000);
    const later = [ch(2, pct("0"))];
    expect(
      scheduleFromPaymentWithRateChanges(m(100_000), pct("12"), m(1_000), m(0), later, huge),
    ).toEqual(TOO_LOW);
    expect(
      scheduleFromPaymentWithRateChanges(m(10_000_000_000), pct("0"), m(1), m(0), later, huge),
    ).toEqual(TOO_LOW);
  });

  it("the fee is on every row and never changes payment, principal or balanceAfter (W6 with fee 5 000)", () => {
    const changes = [ch(2, pct("12"))];
    const withFee = unwrap(
      scheduleFromPaymentWithRateChanges(m(1_000), pct("0"), m(300), m(5_000), changes),
    );
    const noFee = unwrap(
      scheduleFromPaymentWithRateChanges(m(1_000), pct("0"), m(300), m(0), changes),
    );
    expect(withFee.map((r) => r.fee)).toEqual([5_000, 5_000, 5_000, 5_000]);
    expect(withFee.map((r) => ({ ...r, fee: 0 }))).toEqual(noFee);
  });
});

describe("K7 validation: the Amortisation table first, then each change in list order, fromRow before annualRate", () => {
  const annuity = terms(1_000, pct("0"), 3, "annuity");
  const w9: [string, LoanTerms, RateChange[], string][] = [
    ["[{1, 0}]", annuity, [ch(1, pct("0"))], "changes[0].fromRow"],
    ["[{2.5, 0}]", annuity, [ch(2.5, pct("0"))], "changes[0].fromRow"],
    ["[{3, 0}, {3, 0}]", annuity, [ch(3, pct("0")), ch(3, pct("0"))], "changes[1].fromRow"],
    ["[{3, 0}, {2, 0}]", annuity, [ch(3, pct("0")), ch(2, pct("0"))], "changes[1].fromRow"],
    ["[{2, −1 %}]", annuity, [ch(2, pct("-1"))], "changes[0].annualRate"],
    ["[{2, −1 %}, {1, 0}]", annuity, [ch(2, pct("-1")), ch(1, pct("0"))], "changes[0].annualRate"],
    [
      "principal 0 with [{1, 0}]",
      terms(0, pct("0"), 3, "annuity"),
      [ch(1, pct("0"))],
      "changes[0].fromRow",
    ],
    [
      "termMonths 0 with [{1, 0}]",
      terms(1_000, pct("0"), 0, "annuity"),
      [ch(1, pct("0"))],
      "termMonths",
    ],
  ];
  for (const [name, t, changes, field] of w9)
    it(`W9: annuity ${name} gives invalid-terms ${field}`, () => {
      expect(amortisationScheduleWithRateChanges(t, changes)).toEqual(invalid(field));
    });

  it("W9: scheduleFromPaymentWithRateChanges(1 000, 0, 0, 0, [{1, 0}]) gives invalid-terms payment", () => {
    expect(
      scheduleFromPaymentWithRateChanges(m(1_000), pct("0"), m(0), m(0), [ch(1, pct("0"))]),
    ).toEqual(invalid("payment"));
  });

  it("fromRow is checked before annualRate in the same change: [{1, −1 %}] gives changes[0].fromRow", () => {
    expect(amortisationScheduleWithRateChanges(annuity, [ch(1, pct("-1"))])).toEqual(
      invalid("changes[0].fromRow"),
    );
  });

  it("fromRow must be a safe integer ≥ 2: 0, −2, 2⁵³, NaN and Infinity give changes[0].fromRow", () => {
    for (const fromRow of [0, -2, 2 ** 53, Number.NaN, Number.POSITIVE_INFINITY])
      expect(
        amortisationScheduleWithRateChanges(annuity, [ch(fromRow, pct("0"))]),
        String(fromRow),
      ).toEqual(invalid("changes[0].fromRow"));
  });

  it("a later invalid change after valid ones names its own index: [{2, 0}, {3, 0}, {3, 0}] gives changes[2].fromRow", () => {
    expect(
      amortisationScheduleWithRateChanges(annuity, [
        ch(2, pct("0")),
        ch(3, pct("0")),
        ch(3, pct("0")),
      ]),
    ).toEqual(invalid("changes[2].fromRow"));
  });

  it("the Amortisation table comes before any change: maxRows 0 or termMonths 1 201 with [{1, 0}]", () => {
    expect(
      amortisationScheduleWithRateChanges(
        annuity,
        [ch(1, pct("0"))],
        conv("half-away-from-zero", 0),
      ),
    ).toEqual(invalid("conventions.maxRows"));
    expect(
      amortisationScheduleWithRateChanges(terms(1_000, pct("0"), 1_201, "serial"), [
        ch(1, pct("0")),
      ]),
    ).toEqual(invalid("termMonths"));
    expect(
      scheduleFromPaymentWithRateChanges(
        m(1_000),
        pct("0"),
        m(300),
        m(0),
        [ch(1, pct("0"))],
        conv("half-away-from-zero", 0),
      ),
    ).toEqual(invalid("conventions.maxRows"));
  });

  it("scheduleFromPaymentWithRateChanges checks the changes too, also with balance 0", () => {
    expect(
      scheduleFromPaymentWithRateChanges(m(1_000), pct("0"), m(300), m(0), [
        ch(2, pct("0")),
        ch(2, pct("0")),
      ]),
    ).toEqual(invalid("changes[1].fromRow"));
    expect(
      scheduleFromPaymentWithRateChanges(m(0), pct("0"), m(300), m(0), [ch(2, pct("-1"))]),
    ).toEqual(invalid("changes[0].annualRate"));
  });

  it("valid changes with a zero principal or balance give ok with no rows", () => {
    expect(
      amortisationScheduleWithRateChanges(terms(0, pct("0"), 3, "serial"), [ch(2, pct("12"))]),
    ).toEqual({ ok: true, value: [] });
    expect(
      scheduleFromPaymentWithRateChanges(m(0), pct("0"), m(300), m(0), [ch(2, pct("12"))]),
    ).toEqual({ ok: true, value: [] });
  });

  it("a serial loan validates its changes the same way", () => {
    expect(
      amortisationScheduleWithRateChanges(terms(1_000, pct("0"), 3, "serial"), [ch(1, pct("0"))]),
    ).toEqual(invalid("changes[0].fromRow"));
  });
});

describe("K8 thrown errors", () => {
  it("W10: a change annualRate of {} cast to Rate throws TypeError from both functions", () => {
    const bad = [ch(2, {} as Rate)];
    expect(() =>
      amortisationScheduleWithRateChanges(terms(1_000, pct("0"), 3, "annuity"), bad),
    ).toThrow(TypeError);
    expect(() =>
      amortisationScheduleWithRateChanges(terms(1_000, pct("0"), 3, "serial"), bad),
    ).toThrow(TypeError);
    expect(() => scheduleFromPaymentWithRateChanges(m(1_000), pct("0"), m(300), m(0), bad)).toThrow(
      TypeError,
    );
  });

  it("W10: changes null (cast) throws TypeError from both functions", () => {
    const nothing = null as unknown as readonly RateChange[];
    expect(() =>
      amortisationScheduleWithRateChanges(terms(1_000, pct("0"), 3, "annuity"), nothing),
    ).toThrow(TypeError);
    expect(() =>
      scheduleFromPaymentWithRateChanges(m(1_000), pct("0"), m(300), m(0), nothing),
    ).toThrow(TypeError);
  });

  it("an annuity whose recomputed payment would exceed Number.MAX_SAFE_INTEGER throws RangeError", () => {
    // Principal MAX_SAFE_INTEGER at rate 0 over 2 months: row 1 repays half. At 2 400 % from row 2 the
    // month's interest is twice the remaining balance, so the one remaining payment is about 3 × MAX ÷ 2.
    expect(() =>
      amortisationScheduleWithRateChanges(terms(MAX, pct("0"), 2, "annuity"), [ch(2, pct("2400"))]),
    ).toThrow(RangeError);
  });
});
