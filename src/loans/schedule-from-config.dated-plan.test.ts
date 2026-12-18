// T040 loans: loanScheduleFromConfig applies the loan's dated extras and holidays (src/loans/SPEC.md
// § Dated plan in the schedule from config; acceptance criteria D1–D10, D12–D16, E14–E16 of D11, and the
// E examples of § Synthetic examples). Loans C, AC(r, n) and CH are in tests/helpers/dated-plan.ts; index FY as in
// T035. Unless stated: balance 1 200 000, asOf 2030-01-10, "keep-term" and "extend". Every value is
// synthetic.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import { parseConfig } from "../config/index.js";
import type { FactIndex } from "../facts/index.js";
import { DEFAULT_SCHEDULE_PLAN, loanScheduleFromConfig } from "./index.js";
import type { PlannedScheduleRow, ScheduleRow } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { VALID_CONFIG_FILE, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, row, unwrap } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { OPTION_PAIRS, planned, prow } from "../../tests/helpers/planned.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  H15_ROWS,
  H2_ROWS,
  H3_ROWS,
  H5_ROWS,
  H6_ROWS,
  H7_ROWS,
  H8_ROWS,
  H9_ROWS,
} from "../../tests/helpers/planned-examples.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fyIndex, LOAN_A, LOAN_G, RATES, step } from "../../tests/helpers/index-fy.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  composeReference,
  composeT035Reference,
  emptyIndex,
  LOAN_F,
  LOAN_Q,
  loanFWithPrefix,
  withConfigRate,
} from "../../tests/helpers/schedule-from-config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  extra,
  frozenLoan,
  holiday,
  LOAN_C,
  loanAC,
  loanCH,
  withDated,
} from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { pct } from "../../tests/helpers/loans.js";

const FY = fyIndex();
const AS_OF = "2030-01-10";

const run = (loan: LoanConfig, balance = 1_200_000, asOf: IsoDate = AS_OF, facts: FactIndex = FY) =>
  loanScheduleFromConfig(loan, m(balance), asOf, facts);

const rowsOf = (loan: LoanConfig, balance = 1_200_000, asOf: IsoDate = AS_OF) =>
  unwrap(run(loan, balance, asOf)).rows;

const fail = (error: object) => ({ ok: false, error });

/** Planned serial rows with principal 100 000 and the given interest per row, from `start`, first index `from`. */
function serial(start: number, interest: readonly number[], from = 1) {
  return interest.map((int, i) =>
    planned(row(from + i, 100_000 + int, int, 100_000, 0, start - 100_000 * (i + 1))),
  );
}

/** Loan C's rows without entries: 12 rows, principal 100 000, interest 12 000 … 1 000. */
const LOAN_C_ROWS = serial(
  1_200_000,
  Array.from({ length: 12 }, (_, i) => 12_000 - 1_000 * i),
);

/** Loan Q with the config rate 12 % (E13). */
const LOAN_Q12 = withConfigRate(LOAN_Q, pct("12"));

describe("D1: without dated entries, the same rate, input, rateSteps and rows as before T040, under all four option pairs", () => {
  const LOAN_Q_FACT: LoanConfig = {
    ...LOAN_Q,
    rate: { source: "fact", fact_prefix: "example.loan_rate" },
  };
  const cases: [string, LoanConfig, number, IsoDate, FactIndex][] = [
    ["V1", LOAN_F, 600_000, "2030-06-25", FY],
    ["V2 (Z1)", LOAN_F, 1_200_000, "2030-01-10", FY],
    ["V3", { ...LOAN_F, payment_day: 1 }, 1_200_000, "2030-01-10", FY],
    ["V4", { ...LOAN_F, payment_day: 30 }, 1_200_000, "2030-01-10", FY],
    ["V5", LOAN_G, 1_200_000, "2030-06-15", FY],
    ["V6", loanFWithPrefix("example.step_rate"), 1_200_000, "2030-01-10", FY],
    [
      "V7",
      { ...LOAN_A, rate: { source: "fact", fact_prefix: "example.same_rate" } },
      1_200_000,
      "2030-01-10",
      FY,
    ],
    ["V8", LOAN_A, 1_200_000, "2030-01-10", FY],
    ["V9", loanFWithPrefix("example.neg_later"), 1_200_000, "2030-01-10", FY],
    ["V10", LOAN_Q_FACT, 1_000_000, "2030-05-31", FY],
    ["V11 (Z12)", LOAN_Q, 1_000_000, "2026-12-31", emptyIndex()],
    ["V12", LOAN_F, 0, "2030-01-10", FY],
    ["Z2", LOAN_F, 600_000, "2030-06-30", FY],
    ["Z3", LOAN_F, 600_000, "2030-07-01", FY],
  ];
  for (const [name, loan, balance, asOf, facts] of cases)
    for (const [afterExtra, afterHoliday] of OPTION_PAIRS)
      it(`${name} under ${afterExtra} and ${afterHoliday}: the T035 result with rows planned (extra 0, capitalised 0, holiday null)`, () => {
        const before = unwrap(composeT035Reference(loan, m(balance), asOf, facts));
        const result = run(withDated(loan, { afterExtra, afterHoliday }), balance, asOf, facts);
        expect(result).toEqual({ ok: true, value: { ...before, rows: before.rows.map(planned) } });
      });

  // These failures are unchanged by T040; the tests pass before and after it (regression guard).
  const failures: [string, LoanConfig, number, IsoDate, FactIndex][] = [
    ["Z4", LOAN_F, 1_200_000, "2029-12-31", FY],
    ["Z5", LOAN_F, 100_000, "2031-01-01", FY],
    ["Z6", LOAN_F, 100_000, "2030-12-20", FY],
    ["Z7", loanFWithPrefix("example.missing"), 1_200_000, "2030-01-10", FY],
    ["Z8", loanFWithPrefix("example.flat_rate"), 1_200_000, "2030-01-10", FY],
    ["Z9", loanFWithPrefix("example.open_rate"), 1_200_000, "2030-01-10", FY],
    ["Z10", loanFWithPrefix("example.neg_rate"), 1_200_000, "2030-01-10", FY],
    ["Z11", loanFWithPrefix("example.missing"), -1, "2030-01-10", FY],
    ["Z13", LOAN_Q12, 100_000_000, "2026-12-31", emptyIndex()],
    ["Z14", { ...LOAN_F, max_schedule_rows: 6 }, 1_200_000, "2030-01-10", FY],
  ];
  for (const [name, loan, balance, asOf, facts] of failures)
    it(`${name}: the failure is unchanged under all four option pairs`, () => {
      const before = composeT035Reference(loan, m(balance), asOf, facts);
      expect(before.ok).toBe(false);
      for (const [afterExtra, afterHoliday] of OPTION_PAIRS)
        expect(run(withDated(loan, { afterExtra, afterHoliday }), balance, asOf, facts)).toEqual(
          before,
        );
    });
});

describe("D2: an extra goes with the first payment day on or after its date; extras on one row are added", () => {
  const lists = {
    "on a payment day (2030-06-20)": [extra("2030-06-20", 300_000)],
    "the day after the previous payment day (2030-05-21)": [extra("2030-05-21", 300_000)],
    "two added together (2030-05-21 and 2030-06-20)": [
      extra("2030-05-21", 100_000),
      extra("2030-06-20", 200_000),
    ],
  };
  for (const [what, extras] of Object.entries(lists))
    it(`E1 ${what}: H5's rows (extra 300 000 on row 6; rows 7–12 principal 50 000)`, () => {
      expect(rowsOf(withDated(LOAN_C, { extras }))).toEqual(H5_ROWS);
    });

  it("an extra dated 2030-06-21 is on row 7 and on no other row", () => {
    // Read as ScheduleRow first, so that the cast is valid before and after the row type changes (D14).
    const built: readonly ScheduleRow[] = rowsOf(
      withDated(LOAN_C, { extras: [extra("2030-06-21", 300_000)] }),
    );
    const rows = built as readonly PlannedScheduleRow[];
    expect(rows.filter((r) => r.extra > 0).map((r) => [r.index, r.extra])).toEqual([[7, 300_000]]);
  });
});

describe("D3: after_extra_payment is passed on as the plan's afterExtra", () => {
  const e1 = [extra("2030-06-20", 300_000)];
  it("E1 (serial, keep-term): H5's rows", () => {
    expect(rowsOf(withDated(LOAN_C, { extras: e1, afterExtra: "keep-term" }))).toEqual(H5_ROWS);
  });
  for (const extras of [
    e1,
    [extra("2030-05-21", 300_000)],
    [extra("2030-05-21", 100_000), extra("2030-06-20", 200_000)],
  ])
    it(`E2 (serial, keep-payment) with extras ${JSON.stringify(extras.map((e) => e.date))}: H6's rows (9 rows)`, () => {
      expect(rowsOf(withDated(LOAN_C, { extras, afterExtra: "keep-payment" }))).toEqual(H6_ROWS);
    });
  it("E3: Loan AC(0 %, 3), balance 1 200, extra 2030-01-20: 400: H2's rows; with keep-payment H3's rows", () => {
    const loan = withDated(loanAC(0, 3), { extras: [extra("2030-01-20", 400)] });
    expect(rowsOf(loan, 1_200)).toEqual(H2_ROWS);
    expect(rowsOf(withDated(loan, { afterExtra: "keep-payment" }), 1_200)).toEqual(H3_ROWS);
  });
});

describe("D4: extras dated on or before asOf are skipped", () => {
  it("E4: extras 2029-12-01 and 2030-01-10 (asOf) and a holiday that ended on asOf give Loan C's rows without entries", () => {
    const loan = withDated(LOAN_C, {
      extras: [extra("2029-12-01", 100_000), extra("2030-01-10", 100_000)],
      holidays: [holiday("2029-11-01", "2030-01-10", "full")],
    });
    expect(rowsOf(loan)).toEqual(LOAN_C_ROWS);
  });
  it("E4: an extra dated the day after asOf (2030-01-11) is on row 1: 112 000 / 100 000 / 300 000 / 800 000", () => {
    const rows = rowsOf(withDated(LOAN_C, { extras: [extra("2030-01-11", 300_000)] }));
    expect(rows[0]).toEqual(prow(1, 112_000, 100_000, 300_000, 800_000));
  });
  it("E5: as of 2029-06-15, an extra 2029-08-01 (before the first payment) is on row 1; keep-payment gives 9 rows", () => {
    const loan = withDated(LOAN_C, {
      extras: [extra("2029-08-01", 300_000)],
      afterExtra: "keep-payment",
    });
    const result = unwrap(run(loan, 1_200_000, "2029-06-15"));
    expect(result.input.kind === "term" && result.input.terms.termMonths).toBe(12);
    expect(result.rows).toEqual([
      prow(1, 112_000, 100_000, 300_000, 800_000),
      ...serial(800_000, [8_000, 7_000, 6_000, 5_000, 4_000, 3_000, 2_000, 1_000], 2),
    ]);
  });
});

describe("D5: a sum of extras above the safe range", () => {
  it("E6: two extras of Number.MAX_SAFE_INTEGER on row 6: rows 1–5 as without entries, row 6 107 000 / 100 000 / 600 000 / 0; nothing thrown", () => {
    const loan = withDated(LOAN_C, {
      extras: [
        extra("2030-05-25", Number.MAX_SAFE_INTEGER),
        extra("2030-06-10", Number.MAX_SAFE_INTEGER),
      ],
    });
    expect(rowsOf(loan)).toEqual([
      ...LOAN_C_ROWS.slice(0, 5),
      prow(6, 107_000, 100_000, 600_000, 0),
    ]);
  });
});

describe("D6: a holiday covers the rows whose payment day is in its range, both ends included", () => {
  it("E7: Loan C with fee 5 000, holiday 2030-01-20..2030-02-20 full: H9's rows (14 rows)", () => {
    const loan = withDated(
      { ...LOAN_C, fees_per_payment_ore: m(5_000) },
      { holidays: [holiday("2030-01-20", "2030-02-20", "full")] },
    );
    expect(rowsOf(loan)).toEqual(H9_ROWS);
  });
  it("a holiday 2030-01-21..2030-02-19, which contains no payment day, gives the rows without a holiday", () => {
    const loan = withDated(LOAN_C, { holidays: [holiday("2030-01-21", "2030-02-19", "full")] });
    expect(rowsOf(loan)).toEqual(LOAN_C_ROWS);
  });
});

describe("D7: after_payment_holiday is passed on; an extra on a holiday row is applied there", () => {
  const e8 = withDated(loanAC(1200, 2), {
    holidays: [holiday("2030-01-01", "2030-01-31", "principal")],
  });
  it("E8: Loan AC(12 %, 2), balance 100 000, holiday on row 1, extend: H7's rows (3 rows)", () => {
    expect(rowsOf(e8, 100_000)).toEqual(H7_ROWS);
  });
  it("E8 with keep-end: H8's rows (2 rows)", () => {
    expect(rowsOf(withDated(e8, { afterHoliday: "keep-end" }), 100_000)).toEqual(H8_ROWS);
  });
  it("E9: Loan AC(0 %, 3), balance 1 200, full holiday on row 1 with an extra 2030-01-15: 600: H15's rows", () => {
    const loan = withDated(loanAC(0, 3), {
      holidays: [holiday("2030-01-01", "2030-01-31", "full")],
      extras: [extra("2030-01-15", 600)],
    });
    expect(rowsOf(loan, 1_200)).toEqual(H15_ROWS);
  });
});

describe("D8: short months", () => {
  it("E10: payment_day 31: holiday 2030-02-28 on row 2, extra 2030-04-30 on row 4, keep-payment: 10 rows", () => {
    const loan = withDated(
      { ...LOAN_C, payment_day: 31 },
      {
        holidays: [holiday("2030-02-28", "2030-02-28", "principal")],
        extras: [extra("2030-04-30", 300_000)],
        afterExtra: "keep-payment",
      },
    );
    expect(rowsOf(loan)).toEqual([
      prow(1, 112_000, 100_000, 0, 1_100_000),
      prow(2, 11_000, 0, 0, 1_100_000, { holiday: "principal" }),
      prow(3, 111_000, 100_000, 0, 1_000_000),
      prow(4, 110_000, 100_000, 300_000, 600_000),
      ...serial(600_000, [6_000, 5_000, 4_000, 3_000, 2_000, 1_000], 5),
    ]);
  });
});

describe("D9: rates past the original term follow the Row rate rules", () => {
  it("E11: Loan F, holiday 2030-01-20..2030-03-20 principal: 15 rows; steps {1, p1}, {8, p2}, {14, p2, no-period}", () => {
    const loan = withDated(LOAN_F, {
      holidays: [holiday("2030-01-20", "2030-03-20", "principal")],
    });
    const result = unwrap(run(loan));
    expect(result.input.kind === "term" && result.input.terms.termMonths).toBe(12);
    expect(result.rows).toEqual([
      prow(1, 4_000, 0, 0, 1_200_000, { holiday: "principal" }),
      prow(2, 4_000, 0, 0, 1_200_000, { holiday: "principal" }),
      prow(3, 4_000, 0, 0, 1_200_000, { holiday: "principal" }),
      ...serial(
        1_200_000,
        [4_000, 3_667, 3_333, 3_000, 3_333, 2_917, 2_500, 2_083, 1_667, 1_250, 833, 417],
        4,
      ),
    ]);
    expect(result.rateSteps).toEqual([
      step(1, RATES.p1),
      step(8, RATES.p2),
      step(14, RATES.p2, { reason: "no-period" }),
    ]);
  });
  it("E12: prefix example.step_rate, term 4, holiday 2030-01-20..2030-06-20: 10 rows; steps {1, sp1}, {5, sp1, unknown-value}, {8, sp3}", () => {
    const loan = withDated(
      { ...loanFWithPrefix("example.step_rate"), term_months: 4 },
      { holidays: [holiday("2030-01-20", "2030-06-20", "principal")] },
    );
    const result = unwrap(run(loan));
    expect(result.input.kind === "term" && result.input.terms.termMonths).toBe(4);
    const holidayRows = [1, 2, 3, 4, 5, 6].map((i) =>
      prow(i, 4_000, 0, 0, 1_200_000, { holiday: "principal" }),
    );
    expect(result.rows).toEqual([
      ...holidayRows,
      prow(7, 304_000, 300_000, 0, 900_000),
      prow(8, 304_500, 300_000, 0, 600_000),
      prow(9, 303_000, 300_000, 0, 300_000),
      prow(10, 301_500, 300_000, 0, 0),
    ]);
    expect(result.rateSteps).toEqual([
      step(1, RATES.sp1),
      step(5, RATES.sp1, { reason: "unknown-value", factId: "example.step_rate.p2" }),
      step(8, RATES.sp3),
    ]);
  });
});

describe("D10: a fixed payment ignores both options", () => {
  const e13 = withDated(LOAN_Q12, {
    holidays: [holiday("2030-07-01", "2030-07-31", "full")],
    extras: [extra("2030-07-01", 100_000)],
  });
  const fee = { fee: 5_000 };
  const E13_ROWS = [
    prow(1, 250_000, 240_000, 0, 760_000, fee),
    prow(2, 0, 0, 100_000, 667_600, { ...fee, capitalised: 7_600, holiday: "full" }),
    prow(3, 250_000, 243_324, 0, 424_276, fee),
    prow(4, 250_000, 245_757, 0, 178_519, fee),
    prow(5, 180_304, 178_519, 0, 0, fee),
  ];
  for (const [afterExtra, afterHoliday] of OPTION_PAIRS)
    it(`E13 under ${afterExtra} and ${afterHoliday}: the stated 5 rows (extra on the full holiday row 2)`, () => {
      const loan = withDated(e13, { afterExtra, afterHoliday });
      expect(rowsOf(loan, 1_000_000, "2030-05-31")).toEqual(E13_ROWS);
    });
});

describe("D11: past holidays in loanScheduleFromConfig (E14–E16)", () => {
  it("E14 extend: Loan CH, balance 1 000 000, as of 2030-06-01: 10 rows, interest 10 000 … 1 000", () => {
    expect(rowsOf(loanCH("extend"), 1_000_000, "2030-06-01")).toEqual(
      serial(1_000_000, [10_000, 9_000, 8_000, 7_000, 6_000, 5_000, 4_000, 3_000, 2_000, 1_000]),
    );
  });
  it("E14 keep-end: 7 rows, principal 142 858 then 142 857 six times; row 1 interest 10 000, payment 152 858", () => {
    const rows = rowsOf(loanCH("keep-end"), 1_000_000, "2030-06-01");
    expect(rows).toHaveLength(7);
    expect(rows.map((r) => r.principal)).toEqual([142_858, ...Array<number>(6).fill(142_857)]);
    expect(rows[0]).toEqual(prow(1, 152_858, 142_858, 0, 857_142));
  });
  it("E15 extend: as of 2030-04-10 (inside the holiday): termMonths 10; rows 1–2 holiday; 12 rows", () => {
    const result = unwrap(run(loanCH("extend"), 1_000_000, "2030-04-10"));
    expect(result.input.kind === "term" && result.input.terms.termMonths).toBe(10);
    expect(result.rows).toEqual([
      prow(1, 10_000, 0, 0, 1_000_000, { holiday: "principal" }),
      prow(2, 10_000, 0, 0, 1_000_000, { holiday: "principal" }),
      ...serial(
        1_000_000,
        [10_000, 9_000, 8_000, 7_000, 6_000, 5_000, 4_000, 3_000, 2_000, 1_000],
        3,
      ),
    ]);
  });
  it("E15 keep-end: termMonths 9; rows 1–2 holiday; rows 3–9 principal 142 858 then 142 857; 9 rows", () => {
    const result = unwrap(run(loanCH("keep-end"), 1_000_000, "2030-04-10"));
    expect(result.input.kind === "term" && result.input.terms.termMonths).toBe(9);
    expect(result.rows.slice(0, 2)).toEqual([
      prow(1, 10_000, 0, 0, 1_000_000, { holiday: "principal" }),
      prow(2, 10_000, 0, 0, 1_000_000, { holiday: "principal" }),
    ]);
    expect(result.rows.slice(2).map((r) => r.principal)).toEqual([
      142_858,
      ...Array<number>(6).fill(142_857),
    ]);
  });
  it("E16 extend: balance 300 000 as of 2031-01-10: 3 rows, interest 3 000, 2 000, 1 000", () => {
    expect(rowsOf(loanCH("extend"), 300_000, "2031-01-10")).toEqual(
      serial(300_000, [3_000, 2_000, 1_000]),
    );
  });
  it("E16 keep-end: term-ended", () => {
    expect(run(loanCH("keep-end"), 300_000, "2031-01-10")).toEqual(fail({ kind: "term-ended" }));
  });
});

describe("D12: row cap and a fixed payment that is too low", () => {
  const e17 = withDated(LOAN_C, { holidays: [holiday("2030-03-01", "2030-03-31", "principal")] });
  it("E17: Loan C with max_schedule_rows 12 and a holiday on row 3: invalid-terms termMonths", () => {
    expect(run({ ...e17, max_schedule_rows: 12 })).toEqual(
      fail({ kind: "invalid-terms", field: "termMonths" }),
    );
  });
  it("E17: with max_schedule_rows 13: ok with 13 rows", () => {
    expect(rowsOf({ ...e17, max_schedule_rows: 13 })).toHaveLength(13);
  });
  it("E17: E13 with max_schedule_rows 4: payment-too-low", () => {
    const loan = withDated(
      { ...LOAN_Q12, max_schedule_rows: 4 },
      {
        holidays: [holiday("2030-07-01", "2030-07-31", "full")],
        extras: [extra("2030-07-01", 100_000)],
      },
    );
    expect(run(loan, 1_000_000, "2030-05-31")).toEqual(fail({ kind: "payment-too-low" }));
  });
});

describe("D13: bounded work", () => {
  it("E18: max_schedule_rows 1 000 000 000, holiday 2031-01-01..9999-12-31 full, extra 9999-12-31: Loan C's rows without entries", () => {
    const loan = withDated(
      { ...LOAN_C, max_schedule_rows: 1_000_000_000 },
      {
        holidays: [holiday("2031-01-01", "9999-12-31", "full")],
        extras: [extra("9999-12-31", 100_000)],
      },
    );
    expect(rowsOf(loan)).toEqual(LOAN_C_ROWS);
  });
});

describe("D14: the result is the composition of steps 1–7, with exactly four keys", () => {
  const e1 = withDated(LOAN_C, { extras: [extra("2030-06-20", 300_000)] });
  const cases: [string, LoanConfig, number, IsoDate][] = [
    ["E1", e1, 1_200_000, AS_OF],
    ["E2", withDated(e1, { afterExtra: "keep-payment" }), 1_200_000, AS_OF],
    ["E3", withDated(loanAC(0, 3), { extras: [extra("2030-01-20", 400)] }), 1_200, AS_OF],
    ["E4", withDated(LOAN_C, { extras: [extra("2030-01-11", 300_000)] }), 1_200_000, AS_OF],
    [
      "E5",
      withDated(LOAN_C, { extras: [extra("2029-08-01", 300_000)], afterExtra: "keep-payment" }),
      1_200_000,
      "2029-06-15",
    ],
    [
      "E6",
      withDated(LOAN_C, {
        extras: [
          extra("2030-05-25", Number.MAX_SAFE_INTEGER),
          extra("2030-06-10", Number.MAX_SAFE_INTEGER),
        ],
      }),
      1_200_000,
      AS_OF,
    ],
    [
      "E7",
      withDated(
        { ...LOAN_C, fees_per_payment_ore: m(5_000) },
        { holidays: [holiday("2030-01-20", "2030-02-20", "full")] },
      ),
      1_200_000,
      AS_OF,
    ],
    [
      "E8",
      withDated(loanAC(1200, 2), { holidays: [holiday("2030-01-01", "2030-01-31", "principal")] }),
      100_000,
      AS_OF,
    ],
    [
      "E9",
      withDated(loanAC(0, 3), {
        holidays: [holiday("2030-01-01", "2030-01-31", "full")],
        extras: [extra("2030-01-15", 600)],
      }),
      1_200,
      AS_OF,
    ],
    [
      "E10",
      withDated(
        { ...LOAN_C, payment_day: 31 },
        {
          holidays: [holiday("2030-02-28", "2030-02-28", "principal")],
          extras: [extra("2030-04-30", 300_000)],
          afterExtra: "keep-payment",
        },
      ),
      1_200_000,
      AS_OF,
    ],
    [
      "E11",
      withDated(LOAN_F, { holidays: [holiday("2030-01-20", "2030-03-20", "principal")] }),
      1_200_000,
      AS_OF,
    ],
    [
      "E12",
      withDated(
        { ...loanFWithPrefix("example.step_rate"), term_months: 4 },
        { holidays: [holiday("2030-01-20", "2030-06-20", "principal")] },
      ),
      1_200_000,
      AS_OF,
    ],
    [
      "E13",
      withDated(LOAN_Q12, {
        holidays: [holiday("2030-07-01", "2030-07-31", "full")],
        extras: [extra("2030-07-01", 100_000)],
      }),
      1_000_000,
      "2030-05-31",
    ],
    ["E14 extend", loanCH("extend"), 1_000_000, "2030-06-01"],
    ["E14 keep-end", loanCH("keep-end"), 1_000_000, "2030-06-01"],
    ["E15 extend", loanCH("extend"), 1_000_000, "2030-04-10"],
    ["E15 keep-end", loanCH("keep-end"), 1_000_000, "2030-04-10"],
    ["E16 extend", loanCH("extend"), 300_000, "2031-01-10"],
  ];
  for (const [name, loan, balance, asOf] of cases)
    it(`${name}: equals the reference composition (planned function with the plan of step 5), keys rate, input, rateSteps, rows`, () => {
      const result = unwrap(run(loan, balance, asOf));
      expect(result).toEqual(unwrap(composeReference(loan, m(balance), asOf, FY)));
      expect(Object.keys(result).sort()).toEqual(["input", "rate", "rateSteps", "rows"]);
    });
});

describe("D15: the config defaults are the defaults of the empty plan", () => {
  it("every loan parsed by parseConfig without the four T038 fields has DEFAULT_SCHEDULE_PLAN's afterExtra and afterHoliday", () => {
    const doc = validConfig();
    for (const loan of doc.loans as JsonObject[])
      for (const field of [
        "after_extra_payment",
        "after_payment_holiday",
        "extra_payments",
        "payment_holidays",
      ])
        expect(loan, "the fixture has no T038 field").not.toHaveProperty(field);
    const { loans } = valueOf(parseConfig(doc, VALID_CONFIG_FILE));
    expect(loans.length).toBeGreaterThan(0);
    for (const loan of loans) {
      expect(loan.after_extra_payment).toBe(DEFAULT_SCHEDULE_PLAN.afterExtra);
      expect(loan.after_payment_holiday).toBe(DEFAULT_SCHEDULE_PLAN.afterHoliday);
    }
  });
});

describe("D16: the loan and its lists are not mutated; frozen lists as config returns them are accepted", () => {
  it("E1 with the loan, its lists and entries frozen gives H5's rows, and the loan is unchanged", () => {
    const loan = frozenLoan(withDated(LOAN_C, { extras: [extra("2030-06-20", 300_000)] }));
    const copy = structuredClone(loan);
    expect(rowsOf(loan)).toEqual(H5_ROWS);
    expect(loan).toEqual(copy);
  });
  it("E7 with frozen lists gives H9's rows, and the loan is unchanged", () => {
    const loan = frozenLoan(
      withDated(
        { ...LOAN_C, fees_per_payment_ore: m(5_000) },
        { holidays: [holiday("2030-01-20", "2030-02-20", "full")] },
      ),
    );
    const copy = structuredClone(loan);
    expect(rowsOf(loan)).toEqual(H9_ROWS);
    expect(loan).toEqual(copy);
  });
});
