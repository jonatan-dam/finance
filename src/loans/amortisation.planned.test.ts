// T037 loans: the planned schedule functions plannedAmortisationSchedule and plannedScheduleFromPayment
// (src/loans/SPEC.md § Extra payments and payment holidays › Plan rules; acceptance criteria B1–B15,
// examples H1–H17). The expected rows of H2–H15 are in tests/helpers/planned-examples.ts. "12 %" is
// pct("12"). Default conventions and fee 0 unless stated. Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { Money, MoneyResult, Rate } from "../core/index.js";
import type {
  LoanConventions,
  LoanTerms,
  LoanTermsError,
  PlannedScheduleRow,
  SchedulePlan,
  ScheduleRow,
} from "./index.js";
import {
  amortisationSchedule,
  amortisationScheduleWithRateChanges,
  DEFAULT_LOAN_CONVENTIONS,
  DEFAULT_SCHEDULE_PLAN,
  monthlyInterest,
  plannedAmortisationSchedule,
  plannedScheduleFromPayment,
  scheduleFromPayment,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bpRate, conv, m, pct } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reachable } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bpOfRow } from "../../tests/helpers/rate-changes.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type BpPlan,
  EMPTY_BP_PLAN,
  OPTION_PAIRS,
  planned,
  prow,
  toPlan,
} from "../../tests/helpers/planned.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ANNUITY_1200,
  ANNUITY_X4,
  type BpPayment,
  type BpTerms,
  H10_ROWS,
  H11_ROWS,
  H12_ROWS,
  H13_EXTEND_ROWS,
  H13_KEEP_END_ROWS,
  H14_ROWS,
  H15_ROWS,
  H2_ROWS,
  H3_ROWS,
  H4_ROWS,
  H4_UNREACHED_ROWS,
  H5_ROWS,
  H6_ROWS,
  H7_ROWS,
  H8_ROWS,
  H9_ROWS,
  H9_TERMS,
  PAYMENT_X6,
  plan,
  SERIAL_X1_NO_FEE,
  SIX_ORE,
  SIX_ORE_EXTRA_ROWS,
  SIX_ORE_ROWS,
} from "../../tests/helpers/planned-examples.js";

const MAX = Number.MAX_SAFE_INTEGER;
const TOO_LOW = { ok: false, error: { kind: "payment-too-low" } } as const;
const invalid = (field: string) =>
  ({ ok: false, error: { kind: "invalid-terms", field } }) as const;
const ok = (value: readonly PlannedScheduleRow[]) => ({ ok: true, value });

function termsOf(t: BpTerms): LoanTerms {
  return {
    principal: m(t.principal),
    annualRate: bpRate(t.bp),
    termMonths: t.termMonths,
    amortisation: t.amortisation,
    feePerPayment: m(t.fee),
  };
}

/** plannedAmortisationSchedule for test terms and a test plan. */
const runTerm = (t: BpTerms, p: BpPlan, conventions?: LoanConventions) =>
  plannedAmortisationSchedule(termsOf(t), toPlan(p), conventions);

/** plannedScheduleFromPayment for test arguments and a test plan. */
const runPayment = (x: BpPayment, p: BpPlan, conventions?: LoanConventions) =>
  plannedScheduleFromPayment(
    m(x.balance),
    bpRate(x.bp),
    m(x.payment),
    m(x.fee),
    toPlan(p),
    conventions,
  );

/** A T012 or T035 result as a planned result: rows with extra 0, capitalised 0, holiday null; errors unchanged. */
function asPlanned(
  r: MoneyResult<readonly ScheduleRow[], LoanTermsError>,
): MoneyResult<readonly PlannedScheduleRow[], LoanTermsError> {
  return r.ok ? { ok: true, value: r.value.map(planned) } : r;
}

const sum = (rows: readonly PlannedScheduleRow[], f: (r: PlannedScheduleRow) => number) =>
  rows.reduce((s, r) => s + f(r), 0);

const X3: BpTerms = { principal: 1_000, bp: 0, termMonths: 3, amortisation: "annuity", fee: 0 };
const X8: BpPayment = { balance: 1_000, bp: 0, payment: 300, fee: 0 };
/** X3's rows: annuity 1 000 at rate 0 over 3 months (334, 334, 332). */
const X3_ROWS = [prow(1, 334, 334, 0, 666), prow(2, 334, 334, 0, 332), prow(3, 332, 332, 0, 0)];
/** X8's rows: scheduleFromPayment(1 000, rate 0, 300, 0). */
const X8_ROWS = [
  prow(1, 300, 300, 0, 700),
  prow(2, 300, 300, 0, 400),
  prow(3, 300, 300, 0, 100),
  prow(4, 100, 100, 0, 0),
];

describe("B1 empty plan: DEFAULT_SCHEDULE_PLAN under every option pair gives the T012 result (rows with extra 0, capitalised 0, holiday null; failures equal); changes only give the T035 result", () => {
  it("H1: annuity 1 000, rate 0, 3 months, DEFAULT_SCHEDULE_PLAN gives X3's rows (334, 334, 332)", () => {
    expect(plannedAmortisationSchedule(termsOf(X3), DEFAULT_SCHEDULE_PLAN)).toEqual(ok(X3_ROWS));
  });

  it("H1: W2's terms with changes [{2, 0}] give W2's rows (50 751, then 50 249 at 0 %)", () => {
    const result = runTerm(ANNUITY_X4, plan({ changes: [{ fromRow: 2, bp: 0 }] }));
    expect(result).toEqual(ok([prow(1, 50_751, 49_751, 0, 50_249), prow(2, 50_249, 50_249, 0, 0)]));
    expect(result).toEqual(
      asPlanned(
        amortisationScheduleWithRateChanges(termsOf(ANNUITY_X4), [
          { fromRow: 2, annualRate: pct("0") },
        ]),
      ),
    );
  });

  const termCases: [string, LoanTerms, LoanConventions | undefined][] = [
    [
      "X1 serial 1 200 000, 12 %, 12 months, fee 5 000",
      termsOf({ ...SERIAL_X1_NO_FEE, fee: 5_000 }),
      undefined,
    ],
    ["X2 serial 1 000, rate 0, 3 months", termsOf({ ...X3, amortisation: "serial" }), undefined],
    ["X3 annuity 1 000, rate 0, 3 months", termsOf(X3), undefined],
    ["X4 annuity 100 000, 12 %, 2 months, ceil", termsOf(ANNUITY_X4), conv("ceil", 1200)],
    ["X9 principal 0", termsOf({ ...X3, principal: 0 }), undefined],
    ["X10 principal −1", { ...termsOf(X3), principal: m(-1) }, undefined],
    ["X11 termMonths 0", termsOf({ ...X3, termMonths: 0 }), undefined],
    ["X12 annualRate −1 %", { ...termsOf(X3), annualRate: pct("-1") }, undefined],
    ["X13 termMonths 1 201", termsOf({ ...X3, termMonths: 1_201 }), undefined],
    ["X14 maxRows 0", termsOf(X3), conv("half-away-from-zero", 0)],
  ];
  for (const [name, terms, conventions] of termCases)
    for (const [afterExtra, afterHoliday] of OPTION_PAIRS)
      it(`${name}, ${afterExtra}, ${afterHoliday}: plannedAmortisationSchedule equals amortisationSchedule`, () => {
        const p: SchedulePlan = { ...DEFAULT_SCHEDULE_PLAN, afterExtra, afterHoliday };
        expect(plannedAmortisationSchedule(terms, p, conventions)).toEqual(
          asPlanned(amortisationSchedule(terms, conventions)),
        );
      });

  const paymentCases: [string, number, Rate, number, LoanConventions | undefined][] = [
    ["X6 (100 000, 12 %, 30 000)", 100_000, pct("12"), 30_000, undefined],
    ["X7 (100 000, 12 %, 1 000): payment-too-low", 100_000, pct("12"), 1_000, undefined],
    ["X8 (1 000, 0, 300)", 1_000, pct("0"), 300, undefined],
    ["X8 with maxRows 3: payment-too-low", 1_000, pct("0"), 300, conv("half-away-from-zero", 3)],
    ["X9 balance 0", 0, pct("12"), 300, undefined],
    ["X15 payment 0", 100_000, pct("12"), 0, undefined],
  ];
  for (const [name, balance, rate, payment, conventions] of paymentCases)
    for (const [afterExtra, afterHoliday] of OPTION_PAIRS)
      it(`${name}, ${afterExtra}, ${afterHoliday}: plannedScheduleFromPayment equals scheduleFromPayment`, () => {
        const p: SchedulePlan = { ...DEFAULT_SCHEDULE_PLAN, afterExtra, afterHoliday };
        expect(
          plannedScheduleFromPayment(m(balance), rate, m(payment), m(0), p, conventions),
        ).toEqual(asPlanned(scheduleFromPayment(m(balance), rate, m(payment), m(0), conventions)));
      });
});

/** Each H2–H15 call that succeeds, with what B2 needs to check its rows. */
type IdentityCase = {
  name: string;
  run: () => MoneyResult<readonly PlannedScheduleRow[], LoanTermsError>;
  balance: number;
  bp: number;
  plan: BpPlan;
  fee: number;
};

const h7Plan = plan({ holidays: [{ fromRow: 1, toRow: 1, kind: "principal" }] });
const h13Plan = plan({ holidays: [{ fromRow: 2, toRow: 3, kind: "principal" }] });
const h9Plan = plan({ holidays: [{ fromRow: 1, toRow: 2, kind: "full" }] });
const h10Plan = plan({ holidays: [{ fromRow: 2, toRow: 2, kind: "full" }] });
const h12Plan = plan({ ...h7Plan, changes: [{ fromRow: 2, bp: 0 }] });
const h15Plan = plan({
  holidays: [{ fromRow: 1, toRow: 1, kind: "full" }],
  extras: [{ row: 1, amount: 600 }],
});

function termCase(name: string, t: BpTerms, p: BpPlan, maxRows = 1200): IdentityCase {
  return {
    name,
    run: () => runTerm(t, p, conv("half-away-from-zero", maxRows)),
    balance: t.principal,
    bp: t.bp,
    plan: p,
    fee: t.fee,
  };
}

const IDENTITY_CASES: IdentityCase[] = [
  termCase("H2", ANNUITY_1200, plan({ extras: [{ row: 1, amount: 400 }] })),
  termCase(
    "H3",
    ANNUITY_1200,
    plan({ extras: [{ row: 1, amount: 400 }], afterExtra: "keep-payment" }),
  ),
  termCase("H4", ANNUITY_1200, plan({ extras: [{ row: 2, amount: 5_000 }] })),
  termCase("H5", SERIAL_X1_NO_FEE, plan({ extras: [{ row: 6, amount: 300_000 }] })),
  termCase(
    "H6",
    SERIAL_X1_NO_FEE,
    plan({ extras: [{ row: 6, amount: 300_000 }], afterExtra: "keep-payment" }),
  ),
  termCase("H7", ANNUITY_X4, h7Plan),
  termCase("H8", ANNUITY_X4, plan({ ...h7Plan, afterHoliday: "keep-end" })),
  termCase("H9", H9_TERMS, h9Plan),
  {
    name: "H10",
    run: () => runPayment(PAYMENT_X6, h10Plan),
    balance: PAYMENT_X6.balance,
    bp: PAYMENT_X6.bp,
    plan: h10Plan,
    fee: 0,
  },
  {
    name: "H11",
    run: () => runPayment(PAYMENT_X6, plan({ extras: [{ row: 1, amount: 20_000 }] })),
    balance: PAYMENT_X6.balance,
    bp: PAYMENT_X6.bp,
    plan: plan({ extras: [{ row: 1, amount: 20_000 }] }),
    fee: 0,
  },
  termCase("H12", ANNUITY_X4, h12Plan),
  termCase("H13 keep-end", ANNUITY_1200, plan({ ...h13Plan, afterHoliday: "keep-end" })),
  termCase("H13 extend", ANNUITY_1200, h13Plan),
  termCase("H14 maxRows 4", ANNUITY_1200, h7Plan, 4),
  termCase("H15", ANNUITY_1200, h15Plan),
];

describe("B2 row identities on every row of H2–H15, holiday rows included", () => {
  for (const c of IDENTITY_CASES)
    it(`${c.name}: payment = interest + principal, interest + capitalised = monthlyInterest(opening, rate of the row), balanceAfter = opening − principal − extra + capitalised, fee = feePerPayment`, () => {
      const result = c.run();
      expect(result.ok, "ok").toBe(true);
      if (!result.ok) return;
      let opening = c.balance;
      for (const r of result.value) {
        const at = `row ${String(r.index)}`;
        const rate = bpRate(bpOfRow(c.bp, c.plan.changes, r.index));
        expect(r.payment, `${at} payment`).toBe(r.interest + r.principal);
        expect(r.interest + r.capitalised, `${at} accrued interest`).toBe(
          monthlyInterest(m(opening), rate, DEFAULT_LOAN_CONVENTIONS.interestRounding),
        );
        expect(r.balanceAfter, `${at} balanceAfter`).toBe(
          opening - r.principal - r.extra + r.capitalised,
        );
        expect(r.fee, `${at} fee`).toBe(c.fee);
        opening = r.balanceAfter;
      }
    });
});

describe("B3 extra payment, keep-term: the next regular row gets a new, lower payment (annuity) or new, smaller parts (serial)", () => {
  it("H2: annuity 1 200, rate 0, 3 months, extras [{1, 400}]: 400 with extra 400, then new payment 200 on rows 2–3", () => {
    expect(runTerm(ANNUITY_1200, plan({ extras: [{ row: 1, amount: 400 }] }))).toEqual(ok(H2_ROWS));
  });

  it("H5: serial 1 200 000, 12 %, 12 months, extras [{6, 300 000}]: parts 50 000 over rows 7–12, total interest 67 500", () => {
    const result = runTerm(SERIAL_X1_NO_FEE, plan({ extras: [{ row: 6, amount: 300_000 }] }));
    expect(result).toEqual(ok(H5_ROWS));
    if (result.ok) expect(sum(result.value, (r) => r.interest)).toBe(67_500);
  });

  it("keep-term is the default afterExtra: H2 with afterExtra stated gives the same rows", () => {
    expect(
      runTerm(ANNUITY_1200, plan({ extras: [{ row: 1, amount: 400 }], afterExtra: "keep-term" })),
    ).toEqual(ok(H2_ROWS));
  });

  it("SPEC counter-example: annuity 6 øre, 0 %, 4 months pays 2 on 3 rows; an extra of 1 on row 1 recomputes to 1 over the 3 rows left, giving 4 rows", () => {
    expect(runTerm(SIX_ORE, EMPTY_BP_PLAN)).toEqual(ok(SIX_ORE_ROWS));
    expect(runTerm(SIX_ORE, plan({ extras: [{ row: 1, amount: 1 }] }))).toEqual(
      ok(SIX_ORE_EXTRA_ROWS),
    );
  });
});

describe("B4 extra payment, keep-payment: the payment or parts are kept and the schedule ends sooner; a fixed payment ignores the option", () => {
  it("H3: as H2 with keep-payment: 400 with extra 400, then 400; ends at row 2", () => {
    expect(
      runTerm(
        ANNUITY_1200,
        plan({ extras: [{ row: 1, amount: 400 }], afterExtra: "keep-payment" }),
      ),
    ).toEqual(ok(H3_ROWS));
  });

  it("H6: as H5 with keep-payment: parts 100 000 kept on rows 7–9; ends at row 9, total interest 63 000", () => {
    const result = runTerm(
      SERIAL_X1_NO_FEE,
      plan({ extras: [{ row: 6, amount: 300_000 }], afterExtra: "keep-payment" }),
    );
    expect(result).toEqual(ok(H6_ROWS));
    if (result.ok) expect(sum(result.value, (r) => r.interest)).toBe(63_000);
  });

  for (const [afterExtra, afterHoliday] of OPTION_PAIRS)
    it(`H11: X6 with extras [{1, 20 000}] under ${afterExtra}, ${afterHoliday} gives the same 3 rows`, () => {
      expect(
        runPayment(
          PAYMENT_X6,
          plan({ extras: [{ row: 1, amount: 20_000 }], afterExtra, afterHoliday }),
        ),
      ).toEqual(ok(H11_ROWS));
    });
});

describe("B5 extra cap and unreached rows", () => {
  it("H4: extras [{2, 5 000}] on annuity 1 200 caps the extra at the remaining 400 and ends at row 2", () => {
    expect(runTerm(ANNUITY_1200, plan({ extras: [{ row: 2, amount: 5_000 }] }))).toEqual(
      ok(H4_ROWS),
    );
  });

  it("H4: the cap applies under keep-payment too", () => {
    expect(
      runTerm(
        ANNUITY_1200,
        plan({ extras: [{ row: 2, amount: 5_000 }], afterExtra: "keep-payment" }),
      ),
    ).toEqual(ok(H4_ROWS));
  });

  it("H4: an extra on row 4 of the same loan, which ends at row 3, has no effect (400, 400, 400)", () => {
    expect(runTerm(ANNUITY_1200, plan({ extras: [{ row: 4, amount: 100 }] }))).toEqual(
      ok(H4_UNREACHED_ROWS),
    );
  });

  it("an extra above the remaining balance on a fixed payment is capped and ends the schedule (X8, extras [{2, 5 000}])", () => {
    expect(runPayment(X8, plan({ extras: [{ row: 2, amount: 5_000 }] }))).toEqual(
      ok([prow(1, 300, 300, 0, 700), prow(2, 300, 300, 400, 0)]),
    );
  });
});

describe("B6 principal holiday: the holiday row pays the interest and no principal", () => {
  it("H7 (extend): holiday row 1 pays interest 1 000, then X4's rows with index 2–3 (payment 50 751 over 2 rows); 3 rows", () => {
    expect(runTerm(ANNUITY_X4, h7Plan)).toEqual(ok(H7_ROWS));
  });

  it("H8 (keep-end): holiday row 1, then row 2 pays 101 000 (interest 1 000, principal 100 000); 2 rows", () => {
    expect(runTerm(ANNUITY_X4, plan({ ...h7Plan, afterHoliday: "keep-end" }))).toEqual(ok(H8_ROWS));
  });
});

describe("B7 full holiday: only the fee is paid; the interest is added to the balance and bears interest later", () => {
  it("H9: serial 1 200 000, 12 %, 12 months, fee 5 000, holidays [{1, 2, full}] gives the stated 14 rows", () => {
    expect(runTerm(H9_TERMS, h9Plan)).toEqual(ok(H9_ROWS));
  });

  it("H9: fee 5 000 on every row, total interest 79 568, total capitalised 24 120; row 3's interest is on the grown balance 1 224 120", () => {
    const result = runTerm(H9_TERMS, h9Plan);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toHaveLength(14);
    for (const r of result.value) expect(r.fee, `row ${String(r.index)}`).toBe(5_000);
    expect(sum(result.value, (r) => r.interest)).toBe(79_568);
    expect(sum(result.value, (r) => r.capitalised)).toBe(24_120);
    expect(result.value[2]?.interest).toBe(
      monthlyInterest(m(1_224_120), pct("12"), "half-away-from-zero"),
    );
  });

  it("H10: X6 with holidays [{2, 2, full}]: row 2 pays 0 and adds 710; 5 rows", () => {
    expect(runPayment(PAYMENT_X6, h10Plan)).toEqual(ok(H10_ROWS));
  });
});

describe("B8 rates and holidays: a repayment plan computed after a holiday uses the rate of the regular row where it is computed", () => {
  it("H12: X4's terms, changes [{2, 0}], holidays [{1, 1, principal}]: payment 50 000 at 0 % from row 2, not X4's 50 751", () => {
    const result = runTerm(ANNUITY_X4, h12Plan);
    expect(result).toEqual(ok(H12_ROWS));
    if (result.ok) expect(result.value[1]?.payment).not.toBe(50_751);
  });
});

describe("B9 keep-end with a holiday over the last term row", () => {
  it("H13: annuity 1 200, rate 0, 3 months, holidays [{2, 3, principal}], keep-end: 4 rows, row 4 pays the whole balance 800", () => {
    expect(runTerm(ANNUITY_1200, plan({ ...h13Plan, afterHoliday: "keep-end" }))).toEqual(
      ok(H13_KEEP_END_ROWS),
    );
  });

  it("H13 under extend: 400, holiday, holiday, 400, 400; 5 rows", () => {
    expect(runTerm(ANNUITY_1200, h13Plan)).toEqual(ok(H13_EXTEND_ROWS));
  });
});

describe("B10 row cap: a loan with a term past maxRows is invalid-terms termMonths; a fixed payment past maxRows is payment-too-low", () => {
  it("H14: annuity 1 200, rate 0, 3 months, holidays [{1, 1, principal}], maxRows 3 gives invalid-terms termMonths", () => {
    expect(runTerm(ANNUITY_1200, h7Plan, conv("half-away-from-zero", 3))).toEqual(
      invalid("termMonths"),
    );
  });

  it("H14 with maxRows 4: holiday row 1, then 400 on rows 2–4", () => {
    expect(runTerm(ANNUITY_1200, h7Plan, conv("half-away-from-zero", 4))).toEqual(ok(H14_ROWS));
  });

  it("H14 under keep-end with maxRows 3: the loan keeps its last row, so 3 rows and no error", () => {
    expect(
      runTerm(
        ANNUITY_1200,
        plan({ ...h7Plan, afterHoliday: "keep-end" }),
        conv("half-away-from-zero", 3),
      ),
    ).toEqual(
      ok([
        prow(1, 0, 0, 0, 1_200, { holiday: "principal" }),
        prow(2, 600, 600, 0, 600),
        prow(3, 600, 600, 0, 0),
      ]),
    );
  });

  it("X8 with holidays [{2, 2, principal}] and maxRows 4 gives payment-too-low", () => {
    expect(
      runPayment(
        X8,
        plan({ holidays: [{ fromRow: 2, toRow: 2, kind: "principal" }] }),
        conv("half-away-from-zero", 4),
      ),
    ).toEqual(TOO_LOW);
  });

  it("X8 with holidays [{2, 2, principal}] and maxRows 5 succeeds with exactly 5 rows", () => {
    expect(
      runPayment(
        X8,
        plan({ holidays: [{ fromRow: 2, toRow: 2, kind: "principal" }] }),
        conv("half-away-from-zero", 5),
      ),
    ).toEqual(
      ok([
        prow(1, 300, 300, 0, 700),
        prow(2, 0, 0, 0, 700, { holiday: "principal" }),
        prow(3, 300, 300, 0, 400),
        prow(4, 300, 300, 0, 100),
        prow(5, 100, 100, 0, 0),
      ]),
    );
  });
});

describe("B11 an extra on a holiday row", () => {
  it("H15: holidays [{1, 1, full}], extras [{1, 600}]: row 1 pays 0 with extra 600, then payment 200 (600 over 3 rows) on rows 2–4", () => {
    expect(runTerm(ANNUITY_1200, h15Plan)).toEqual(ok(H15_ROWS));
  });
});

describe("B12 validation (H16): invalid-terms with the stated field, in the stated order; a zero balance with an invalid plan still fails", () => {
  const base = toPlan(EMPTY_BP_PLAN);
  const x = (row: number, amount: number): { row: number; amount: Money } => ({
    row,
    amount: amount as Money, // cast: 1.5 is not a Money
  });
  const h = (fromRow: number, toRow: number, kind: string) =>
    ({ fromRow, toRow, kind }) as SchedulePlan["holidays"][number]; // cast: "interest" is not a kind
  const H16: [string, SchedulePlan, string][] = [
    ["extras [{0, 100}]", { ...base, extras: [x(0, 100)] }, "extras[0].row"],
    ["extras [{1.5, 100}]", { ...base, extras: [x(1.5, 100)] }, "extras[0].row"],
    ["extras [{1, 0}]", { ...base, extras: [x(1, 0)] }, "extras[0].amount"],
    ["extras [{1, −5}]", { ...base, extras: [x(1, -5)] }, "extras[0].amount"],
    ["extras [{1, 1.5}] (cast)", { ...base, extras: [x(1, 1.5)] }, "extras[0].amount"],
    ["extras [{2, 100}, {2, 100}]", { ...base, extras: [x(2, 100), x(2, 100)] }, "extras[1].row"],
    ["extras [{3, 100}, {2, 100}]", { ...base, extras: [x(3, 100), x(2, 100)] }, "extras[1].row"],
    [
      "holidays [{0, 1, principal}]",
      { ...base, holidays: [h(0, 1, "principal")] },
      "holidays[0].fromRow",
    ],
    [
      "holidays [{3, 2, principal}]",
      { ...base, holidays: [h(3, 2, "principal")] },
      "holidays[0].toRow",
    ],
    [
      "holidays [{1, 2⁵³, principal}]",
      { ...base, holidays: [h(1, 2 ** 53, "principal")] },
      "holidays[0].toRow",
    ],
    [
      "holidays [{1, 2, principal}, {2, 3, full}]",
      { ...base, holidays: [h(1, 2, "principal"), h(2, 3, "full")] },
      "holidays[1].fromRow",
    ],
    [
      'holidays [{1, 1, "interest"}] (cast)',
      { ...base, holidays: [h(1, 1, "interest")] },
      "holidays[0].kind",
    ],
    [
      'afterExtra "keep-both" (cast)',
      { ...base, afterExtra: "keep-both" as SchedulePlan["afterExtra"] },
      "afterExtra",
    ],
    [
      'afterHoliday "skip" (cast)',
      { ...base, afterHoliday: "skip" as SchedulePlan["afterHoliday"] },
      "afterHoliday",
    ],
    [
      "changes [{1, 0}] with extras [{0, 100}]",
      { ...base, changes: [{ fromRow: 1, annualRate: pct("0") }], extras: [x(0, 100)] },
      "changes[0].fromRow",
    ],
    [
      "extras [{0, 100}] with holidays [{0, 1, full}]",
      { ...base, extras: [x(0, 100)], holidays: [h(0, 1, "full")] },
      "extras[0].row",
    ],
    [
      'holidays [{0, 1, full}] with afterExtra "keep-both"',
      {
        ...base,
        holidays: [h(0, 1, "full")],
        afterExtra: "keep-both" as SchedulePlan["afterExtra"],
      },
      "holidays[0].fromRow",
    ],
    [
      'afterExtra "keep-both" with afterHoliday "skip"',
      {
        ...base,
        afterExtra: "keep-both" as SchedulePlan["afterExtra"],
        afterHoliday: "skip" as SchedulePlan["afterHoliday"],
      },
      "afterExtra",
    ],
  ];

  for (const [name, p, field] of H16) {
    it(`A, annuity 1 000, rate 0, 3 months, ${name}: invalid-terms ${field}`, () => {
      expect(plannedAmortisationSchedule(termsOf(X3), p)).toEqual(invalid(field));
    });
    it(`F (1 000, 0, 300, 0), ${name}: invalid-terms ${field}`, () => {
      expect(plannedScheduleFromPayment(m(1_000), pct("0"), m(300), m(0), p)).toEqual(
        invalid(field),
      );
    });
  }

  const zeroRow = { ...base, extras: [x(0, 100)] };
  it("principal 0 with extras [{0, 100}]: invalid-terms extras[0].row (validation before the zero-balance rule)", () => {
    expect(plannedAmortisationSchedule(termsOf({ ...X3, principal: 0 }), zeroRow)).toEqual(
      invalid("extras[0].row"),
    );
    expect(plannedScheduleFromPayment(m(0), pct("0"), m(300), m(0), zeroRow)).toEqual(
      invalid("extras[0].row"),
    );
  });

  it("termMonths 0 with extras [{0, 100}]: invalid-terms termMonths (the Amortisation table first)", () => {
    expect(plannedAmortisationSchedule(termsOf({ ...X3, termMonths: 0 }), zeroRow)).toEqual(
      invalid("termMonths"),
    );
  });

  it("termMonths above maxRows with extras [{0, 100}]: invalid-terms termMonths (row 8 of the table before the plan)", () => {
    expect(
      plannedAmortisationSchedule(termsOf(X3), zeroRow, conv("half-away-from-zero", 2)),
    ).toEqual(invalid("termMonths"));
  });

  it("F (1 000, 0, 0, 0) with extras [{0, 100}]: invalid-terms payment", () => {
    expect(plannedScheduleFromPayment(m(1_000), pct("0"), m(0), m(0), zeroRow)).toEqual(
      invalid("payment"),
    );
  });

  const accepted: [string, SchedulePlan, readonly PlannedScheduleRow[]][] = [
    [
      "holidays [{1, 1, full}] (one row)",
      { ...base, holidays: [h(1, 1, "full")] },
      [
        prow(1, 0, 0, 0, 1_000, { holiday: "full" }),
        prow(2, 334, 334, 0, 666),
        prow(3, 334, 334, 0, 332),
        prow(4, 332, 332, 0, 0),
      ],
    ],
    ["holidays [{4, MAX_SAFE_INTEGER, full}]", { ...base, holidays: [h(4, MAX, "full")] }, X3_ROWS],
    [
      "holidays [{1, 1, principal}, {2, 2, full}] (adjacent)",
      { ...base, holidays: [h(1, 1, "principal"), h(2, 2, "full")] },
      [
        prow(1, 0, 0, 0, 1_000, { holiday: "principal" }),
        prow(2, 0, 0, 0, 1_000, { holiday: "full" }),
        prow(3, 334, 334, 0, 666),
        prow(4, 334, 334, 0, 332),
        prow(5, 332, 332, 0, 0),
      ],
    ],
  ];
  for (const [name, p, rows] of accepted)
    it(`accepted: ${name} on annuity 1 000, rate 0, 3 months gives ok`, () => {
      expect(plannedAmortisationSchedule(termsOf(X3), p)).toEqual(ok(rows));
    });
});

describe("B13 thrown errors (H17): TypeError from both planned functions", () => {
  const base = toPlan(EMPTY_BP_PLAN);
  const cases: [string, SchedulePlan][] = [
    ["plan null (cast)", null as unknown as SchedulePlan],
    ["extras null (cast)", { ...base, extras: null as unknown as SchedulePlan["extras"] }],
    ['holidays "x" (cast)', { ...base, holidays: "x" as unknown as SchedulePlan["holidays"] }],
    ["changes null (cast)", { ...base, changes: null as unknown as SchedulePlan["changes"] }],
    [
      "a change annualRate of {} (cast)",
      { ...base, changes: [{ fromRow: 2, annualRate: {} as Rate }] },
    ],
  ];
  for (const [name, p] of cases) {
    it(`plannedAmortisationSchedule, ${name}: throws TypeError`, () => {
      expect(() => plannedAmortisationSchedule(termsOf(X3), p)).toThrow(TypeError);
    });
    it(`plannedScheduleFromPayment, ${name}: throws TypeError`, () => {
      expect(() => plannedScheduleFromPayment(m(1_000), pct("0"), m(300), m(0), p)).toThrow(
        TypeError,
      );
    });
  }
});

describe("B14 bounded work: the result does not wait on maxRows or on a holiday beyond the last row", () => {
  it("X16 (10¹⁰, 0, 1) with holidays [{5, 6, principal}] and maxRows 1 000 000 000 gives payment-too-low", () => {
    expect(
      runPayment(
        { balance: 10_000_000_000, bp: 0, payment: 1, fee: 0 },
        plan({ holidays: [{ fromRow: 5, toRow: 6, kind: "principal" }] }),
        conv("half-away-from-zero", 1_000_000_000),
      ),
    ).toEqual(TOO_LOW);
  });

  it("X8 with holidays [{10, MAX_SAFE_INTEGER, full}] gives X8's rows", () => {
    expect(runPayment(X8, plan({ holidays: [{ fromRow: 10, toRow: MAX, kind: "full" }] }))).toEqual(
      ok(X8_ROWS),
    );
  });

  it("X8 with holidays [{10, MAX_SAFE_INTEGER, full}] and maxRows 1 000 000 000 gives X8's rows", () => {
    expect(
      runPayment(
        X8,
        plan({ holidays: [{ fromRow: 10, toRow: MAX, kind: "full" }] }),
        conv("half-away-from-zero", 1_000_000_000),
      ),
    ).toEqual(ok(X8_ROWS));
  });

  it("X3's terms with holidays [{4, MAX_SAFE_INTEGER, full}] give X3's rows", () => {
    expect(runTerm(X3, plan({ holidays: [{ fromRow: 4, toRow: MAX, kind: "full" }] }))).toEqual(
      ok(X3_ROWS),
    );
  });
});

describe("B15 the planned functions do not mutate terms, the plan or its arrays", () => {
  const busyPlan = plan({
    changes: [{ fromRow: 8, bp: 600 }],
    extras: [
      { row: 4, amount: 50_000 },
      { row: 6, amount: 300_000 },
    ],
    holidays: [
      { fromRow: 1, toRow: 2, kind: "full" },
      { fromRow: 5, toRow: 5, kind: "principal" },
    ],
  });

  for (const [afterExtra, afterHoliday] of OPTION_PAIRS)
    it(`deeply frozen inputs under ${afterExtra}, ${afterHoliday}: two calls give the same result and the inputs are unchanged`, () => {
      const terms = termsOf(H9_TERMS);
      const p = toPlan({ ...busyPlan, afterExtra, afterHoliday });
      const conventions = conv("half-even", 1200);
      const before = structuredClone({ terms, p, conventions });
      for (const part of reachable({ terms, p, conventions })) Object.freeze(part);
      const first = plannedAmortisationSchedule(terms, p, conventions);
      expect(first.ok).toBe(true);
      expect(plannedAmortisationSchedule(terms, p, conventions)).toEqual(first);
      const paid = () => plannedScheduleFromPayment(m(1_200_000), pct("12"), m(150_000), m(0), p);
      expect(paid().ok).toBe(true);
      expect(paid()).toEqual(paid());
      expect({ terms, p, conventions }).toEqual(before);
    });
});
