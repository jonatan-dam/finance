// T037 loans: property tests of every invariant of the planned schedule functions
// (src/loans/SPEC.md § Invariants › Extra payments and payment holidays; acceptance criterion B17).
// Ranges from B17: the terms of A15 (principal 0–10¹⁰ øre, rate 0–30 % in steps of 0.01 %, termMonths
// 1–600, every rounding mode, fee 0–10⁵ øre) and the fixed payments of the T012 properties, with plans of
// 0–3 changes, 0–3 extras (rows 1 to termMonths + 2, amounts 1 to 2 × principal + 1) and 0–3 holidays
// (1–6 rows each, from rows 1 to termMonths + 2, both kinds), under all four option pairs, with maxRows
// up to 1 200. The reference (tests/helpers/planned.ts) follows the Plan rules row by row. Every value is
// synthetic. fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { RoundingMode } from "../core/index.js";
import { allocate } from "../core/index.js";
import type {
  AfterExtra,
  AfterHoliday,
  Amortisation,
  HolidayKind,
  LoanTerms,
  LoanTermsError,
  PlannedScheduleRow,
} from "./index.js";
import {
  amortisationSchedule,
  amortisationScheduleWithRateChanges,
  plannedAmortisationSchedule,
  plannedScheduleFromPayment,
  scheduleFromPayment,
  scheduleFromPaymentWithRateChanges,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bpArb,
  bpRate,
  conv,
  feeArb,
  m,
  modeArb,
  principalArb,
  referenceInterest,
  termArb,
} from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reachable } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type BpChange, bpOfRow, toChanges } from "../../tests/helpers/rate-changes.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type BpPlan,
  EMPTY_BP_PLAN,
  extraAt,
  holidayAt,
  OPTION_PAIRS,
  planned,
  referencePlannedPayment,
  referencePlannedTerm,
  toPlan,
} from "../../tests/helpers/planned.js";

type Result =
  { ok: true; value: readonly PlannedScheduleRow[] } | { ok: false; error: LoanTermsError };

// ---- Arbitraries ----

/** 0–3 changes with strictly increasing fromRow in 2…lastRow, some to the rate already in force. */
function changesArb(baseBp: number, lastRow: number): fc.Arbitrary<BpChange[]> {
  if (lastRow < 2) return fc.constant([]);
  return fc
    .array(fc.tuple(fc.integer({ min: 2, max: lastRow }), bpArb, fc.boolean()), { maxLength: 3 })
    .map((raw) => {
      const sorted = [...raw].sort((a, b) => a[0] - b[0]);
      const changes: BpChange[] = [];
      for (const [fromRow, bp, same] of sorted) {
        const last = changes.at(-1);
        if (last !== undefined && last.fromRow === fromRow) continue;
        changes.push({ fromRow, bp: same ? (last?.bp ?? baseBp) : bp });
      }
      return changes;
    });
}

/** 0–3 extras on distinct rows 1…lastRow, increasing, amounts 1 to 2 × balance + 1. */
function extrasArb(lastRow: number, balance: number): fc.Arbitrary<BpPlan["extras"]> {
  return fc
    .array(
      fc.record({
        row: fc.integer({ min: 1, max: lastRow }),
        amount: fc.oneof(
          fc.integer({ min: 1, max: 2 * balance + 1 }),
          fc.integer({ min: 1, max: Math.max(1, Math.floor(balance / 4)) }),
        ),
      }),
      { maxLength: 3 },
    )
    .map((raw) => {
      const sorted = [...raw].sort((a, b) => a.row - b.row);
      return sorted.filter((e, i) => i === 0 || sorted[i - 1]?.row !== e.row);
    });
}

/** 0–3 holidays of 1–6 rows each, starting in 1…lastRow, not overlapping, increasing, both kinds. */
function holidaysArb(lastRow: number): fc.Arbitrary<BpPlan["holidays"]> {
  return fc
    .array(
      fc.record({
        fromRow: fc.integer({ min: 1, max: lastRow }),
        length: fc.integer({ min: 1, max: 6 }),
        kind: fc.constantFrom<HolidayKind>("principal", "full"),
      }),
      { maxLength: 3 },
    )
    .map((raw) => {
      const holidays: { fromRow: number; toRow: number; kind: HolidayKind }[] = [];
      for (const h of [...raw].sort((a, b) => a.fromRow - b.fromRow)) {
        const last = holidays.at(-1);
        if (last !== undefined && h.fromRow <= last.toRow) continue;
        holidays.push({ fromRow: h.fromRow, toRow: h.fromRow + h.length - 1, kind: h.kind });
      }
      return holidays;
    });
}

function planArb(baseBp: number, lastRow: number, balance: number): fc.Arbitrary<BpPlan> {
  return fc.record({
    changes: changesArb(baseBp, lastRow),
    extras: extrasArb(lastRow, balance),
    holidays: holidaysArb(lastRow),
    afterExtra: fc.constantFrom<AfterExtra>("keep-term", "keep-payment"),
    afterHoliday: fc.constantFrom<AfterHoliday>("extend", "keep-end"),
  });
}

type TermCase = {
  principal: number;
  bp: number;
  termMonths: number;
  amortisation: Amortisation;
  fee: number;
  mode: RoundingMode;
  maxRows: number;
  plan: BpPlan;
};

const termCaseArb: fc.Arbitrary<TermCase> = fc
  .record({
    principal: principalArb,
    bp: bpArb,
    termMonths: termArb,
    amortisation: fc.constantFrom<Amortisation>("annuity", "serial"),
    fee: feeArb,
    mode: modeArb,
    spare: fc.oneof(fc.integer({ min: 0, max: 8 }), fc.constant(1200)),
  })
  .chain(({ spare, ...t }) =>
    planArb(t.bp, t.termMonths + 2, t.principal).map((plan) => ({
      ...t,
      maxRows: Math.min(1200, t.termMonths + spare),
      plan,
    })),
  );

type PaymentCase = {
  balance: number;
  bp: number;
  payment: number;
  fee: number;
  mode: RoundingMode;
  maxRows: number;
  plan: BpPlan;
};

/** A payment aimed at about k rows (balance ÷ k plus row 1's interest, nudged), or a small one. */
const paymentCaseArb: fc.Arbitrary<PaymentCase> = fc
  .record({
    balance: principalArb,
    bp: bpArb,
    mode: modeArb,
    maxRows: fc.oneof(fc.constantFrom(1, 2, 1200), fc.integer({ min: 1, max: 1200 })),
    k: fc.integer({ min: 1, max: 600 }),
    nudge: fc.integer({ min: -3, max: 3 }),
    small: fc.option(fc.integer({ min: 1, max: 2_000 }), { freq: 4 }),
    fee: feeArb,
  })
  .chain(({ balance, bp, mode, maxRows, k, nudge, small, fee }) => {
    const aimed = Math.ceil(balance / k) + referenceInterest(balance, bp, mode) + nudge;
    const payment = Math.max(1, small ?? aimed);
    return planArb(bp, Math.min(maxRows, k) + 2, balance).map((plan) => ({
      balance,
      bp,
      payment,
      fee,
      mode,
      maxRows,
      plan,
    }));
  });

function termsOf(t: TermCase): LoanTerms {
  return {
    principal: m(t.principal),
    annualRate: bpRate(t.bp),
    termMonths: t.termMonths,
    amortisation: t.amortisation,
    feePerPayment: m(t.fee),
  };
}

const runTerm = (t: TermCase, plan: BpPlan = t.plan): Result =>
  plannedAmortisationSchedule(termsOf(t), toPlan(plan), conv(t.mode, t.maxRows));

const runPayment = (p: PaymentCase, plan: BpPlan = p.plan): Result =>
  plannedScheduleFromPayment(
    m(p.balance),
    bpRate(p.bp),
    m(p.payment),
    m(p.fee),
    toPlan(plan),
    conv(p.mode, p.maxRows),
  );

const refTerm = (t: TermCase, plan: BpPlan = t.plan) => referencePlannedTerm(t, plan);
const refPayment = (p: PaymentCase, plan: BpPlan = p.plan) => referencePlannedPayment(p, plan);

/** The rows of an ok result, or null. */
const rowsOf = (r: Result): readonly PlannedScheduleRow[] | null => (r.ok ? r.value : null);

// ---- Row checks shared by both functions ----

/**
 * The row invariants: index 1…n; payment = interest + principal; interest + capitalised = the accrued
 * interest at the rate of the row; balanceAfter = opening − principal − extra + capitalised; fee; the
 * row kind; extra; only the last balanceAfter is 0; principal + extra − capitalised sums to the balance.
 */
function expectPlannedRowInvariants(
  rows: readonly PlannedScheduleRow[],
  c: { balance: number; bp: number; fee: number; mode: RoundingMode; plan: BpPlan },
): void {
  if (c.balance === 0) {
    expect(rows).toEqual([]);
    return;
  }
  expect(rows.length).toBeGreaterThan(0);
  let opening = c.balance;
  let repaid = 0;
  rows.forEach((r, i) => {
    const at = `row ${String(i + 1)}`;
    for (const v of [
      r.payment,
      r.interest,
      r.principal,
      r.fee,
      r.balanceAfter,
      r.extra,
      r.capitalised,
    ])
      expectValidMoney(v);
    expect(r.index, at).toBe(i + 1);
    expect(r.payment, `${at} payment = interest + principal`).toBe(r.interest + r.principal);
    expect(r.interest + r.capitalised, `${at} accrued interest`).toBe(
      referenceInterest(opening, bpOfRow(c.bp, c.plan.changes, r.index), c.mode),
    );
    expect(r.balanceAfter, `${at} balanceAfter`).toBe(
      opening - r.principal - r.extra + r.capitalised,
    );
    expect(r.fee, `${at} fee`).toBe(c.fee);
    // Row kinds.
    const kind = holidayAt(c.plan, r.index);
    expect(r.holiday, `${at} holiday`).toBe(kind);
    if (kind === null) {
      expect(r.principal, `${at} regular principal > 0`).toBeGreaterThan(0);
      expect(r.capitalised, `${at} regular capitalised`).toBe(0);
    } else {
      expect(r.principal, `${at} holiday principal`).toBe(0);
      if (kind === "principal") expect(r.capitalised, `${at} principal holiday`).toBe(0);
      else {
        expect(r.interest, `${at} full holiday interest`).toBe(0);
        expect(r.payment, `${at} full holiday payment`).toBe(0);
      }
    }
    // Extra.
    const plannedExtra = extraAt(c.plan, r.index);
    if (plannedExtra === 0) expect(r.extra, `${at} no planned extra`).toBe(0);
    else if (r.balanceAfter > 0) expect(r.extra, `${at} planned extra`).toBe(plannedExtra);
    else expect(r.extra, `${at} capped extra`).toBeLessThanOrEqual(plannedExtra);
    // Balance.
    if (i < rows.length - 1) expect(r.balanceAfter, `${at} not last, > 0`).toBeGreaterThan(0);
    else expect(r.balanceAfter, `${at} last = 0`).toBe(0);
    opening = r.balanceAfter;
    repaid += r.principal + r.extra - r.capitalised;
  });
  expect(repaid, "principal + extra − capitalised sums to the balance").toBe(c.balance);
}

const termCheck = (t: TermCase) => ({
  balance: t.principal,
  bp: t.bp,
  fee: t.fee,
  mode: t.mode,
  plan: t.plan,
});
const paymentCheck = (p: PaymentCase) => ({
  balance: p.balance,
  bp: p.bp,
  fee: p.fee,
  mode: p.mode,
  plan: p.plan,
});

// ---- Properties ----

// Measured locally on 2026-12-21: slowest loans property test 2.9 s in a full run; limit is at least 4 times that.
const PROPERTY_TIMEOUT_MS = 15_000;

describe("B17 the result follows the Plan rules (reference built row by row)", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("plannedAmortisationSchedule equals the reference, for serial and annuity, under all four option pairs", () => {
    fc.assert(
      fc.property(termCaseArb, (t) => {
        expect(runTerm(t)).toEqual(refTerm(t).result);
      }),
    );
  });

  it("plannedScheduleFromPayment equals the reference", () => {
    fc.assert(
      fc.property(paymentCaseArb, (p) => {
        expect(runPayment(p)).toEqual(refPayment(p));
      }),
    );
  });
});

describe("B17 an empty plan gives the T012 result and changes alone the T035 result, with extra 0, capitalised 0 and holiday null; extras and holidays beyond the last row change nothing", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  const asPlanned = (r: ReturnType<typeof amortisationSchedule>): Result =>
    r.ok ? { ok: true, value: r.value.map(planned) } : r;

  it("loan with a term, every option pair", () => {
    fc.assert(
      fc.property(termCaseArb, (t) => {
        const conventions = conv(t.mode, t.maxRows);
        for (const [afterExtra, afterHoliday] of OPTION_PAIRS) {
          const options = { afterExtra, afterHoliday };
          expect(runTerm(t, { ...EMPTY_BP_PLAN, ...options })).toEqual(
            asPlanned(amortisationSchedule(termsOf(t), conventions)),
          );
          expect(runTerm(t, { ...EMPTY_BP_PLAN, ...options, changes: t.plan.changes })).toEqual(
            asPlanned(
              amortisationScheduleWithRateChanges(
                termsOf(t),
                toChanges(t.plan.changes),
                conventions,
              ),
            ),
          );
        }
      }),
    );
  });

  it("fixed payment, every option pair", () => {
    fc.assert(
      fc.property(paymentCaseArb, (p) => {
        const conventions = conv(p.mode, p.maxRows);
        const args = [m(p.balance), bpRate(p.bp), m(p.payment), m(p.fee)] as const;
        for (const [afterExtra, afterHoliday] of OPTION_PAIRS) {
          const options = { afterExtra, afterHoliday };
          expect(runPayment(p, { ...EMPTY_BP_PLAN, ...options })).toEqual(
            asPlanned(scheduleFromPayment(...args, conventions)),
          );
          expect(runPayment(p, { ...EMPTY_BP_PLAN, ...options, changes: p.plan.changes })).toEqual(
            asPlanned(
              scheduleFromPaymentWithRateChanges(...args, toChanges(p.plan.changes), conventions),
            ),
          );
        }
      }),
    );
  });

  /** The plan with an extra and a holiday added after row n. */
  const beyond = (plan: BpPlan, n: number, amount: number, kind: HolidayKind): BpPlan => {
    const lastExtra = plan.extras.at(-1)?.row ?? 0;
    const lastHoliday = plan.holidays.at(-1)?.toRow ?? 0;
    return {
      ...plan,
      extras: [...plan.extras, { row: Math.max(n, lastExtra) + 1, amount }],
      holidays: [
        ...plan.holidays,
        { fromRow: Math.max(n, lastHoliday) + 1, toRow: Math.max(n, lastHoliday) + 3, kind },
      ],
    };
  };

  it("loan with a term: adding an extra and a holiday after the last row changes nothing", () => {
    fc.assert(
      fc.property(
        termCaseArb,
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.constantFrom<HolidayKind>("principal", "full"),
        (t, amount, kind) => {
          const before = runTerm(t);
          const rows = rowsOf(before);
          if (rows === null) return;
          expect(runTerm(t, beyond(t.plan, rows.length, amount, kind))).toEqual(before);
        },
      ),
    );
  });

  it("fixed payment: adding an extra and a holiday after the last row changes nothing", () => {
    fc.assert(
      fc.property(
        paymentCaseArb,
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.constantFrom<HolidayKind>("principal", "full"),
        (p, amount, kind) => {
          const before = runPayment(p);
          const rows = rowsOf(before);
          if (rows === null) return;
          expect(runPayment(p, beyond(p.plan, rows.length, amount, kind))).toEqual(before);
        },
      ),
    );
  });
});

describe("B17 row invariants: index 1…n, payment = interest + principal, interest + capitalised = accrued interest, balanceAfter chain, fee, row kinds, extra, only the last row at 0, repaid sum", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("loan with a term", () => {
    fc.assert(
      fc.property(termCaseArb, (t) => {
        const rows = rowsOf(runTerm(t));
        if (rows !== null) expectPlannedRowInvariants(rows, termCheck(t));
      }),
    );
  });

  it("fixed payment", () => {
    fc.assert(
      fc.property(paymentCaseArb, (p) => {
        const rows = rowsOf(runPayment(p));
        if (rows !== null) expectPlannedRowInvariants(rows, paymentCheck(p));
      }),
    );
  });
});

describe("B17 fixed payment: every regular row but the last pays payment, the last regular row at most payment; at most maxRows rows", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("holds for every ok result", () => {
    fc.assert(
      fc.property(paymentCaseArb, (p) => {
        const rows = rowsOf(runPayment(p));
        if (rows === null) return;
        expect(rows.length).toBeLessThanOrEqual(p.maxRows);
        const regular = rows.filter((r) => r.holiday === null);
        regular.forEach((r, i) => {
          if (i < regular.length - 1) expect(r.payment, `row ${String(r.index)}`).toBe(p.payment);
          else expect(r.payment, "last regular row").toBeLessThanOrEqual(p.payment);
        });
      }),
    );
  });
});

describe("B17 loan with a term: at most maxRows rows, never payment-too-low, at most termMonths regular rows; extend adds at most the holiday rows; keep-end ends by termMonths when no holiday reaches it", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("holds for every result", () => {
    fc.assert(
      fc.property(termCaseArb, (t) => {
        const result = runTerm(t);
        if (!result.ok) {
          expect(result.error).toEqual({ kind: "invalid-terms", field: "termMonths" });
          return;
        }
        const rows = result.value;
        const holidayRows = rows.filter((r) => r.holiday !== null).length;
        expect(rows.length, "rows ≤ maxRows").toBeLessThanOrEqual(t.maxRows);
        expect(rows.length - holidayRows, "regular rows ≤ termMonths").toBeLessThanOrEqual(
          t.termMonths,
        );
        if (t.plan.afterHoliday === "extend")
          expect(rows.length, "extend").toBeLessThanOrEqual(t.termMonths + holidayRows);
        else if (t.plan.holidays.every((h) => h.toRow < t.termMonths))
          expect(rows.length, "keep-end").toBeLessThanOrEqual(t.termMonths);
      }),
    );
  });
});

describe("B17 annuity with a term: between two recomputes (rule 1), every regular row but the schedule's last has the same payment", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("holds for every ok annuity result", () => {
    fc.assert(
      fc.property(
        termCaseArb.filter((t) => t.amortisation === "annuity"),
        (t) => {
          const rows = rowsOf(runTerm(t));
          if (rows === null) return;
          const { recomputedAt } = refTerm(t);
          let level: number | null = null;
          rows.forEach((r, i) => {
            if (r.holiday !== null) return;
            if (recomputedAt.includes(r.index)) level = r.payment;
            if (i < rows.length - 1) expect(r.payment, `row ${String(r.index)}`).toBe(level);
          });
        },
      ),
    );
  });
});

describe("B17 serial: with no extras and no full holidays under extend, the regular rows' principal parts are allocate(B, termMonths) in order", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("holds for every ok serial result", () => {
    fc.assert(
      fc.property(
        termCaseArb.filter((t) => t.amortisation === "serial"),
        (t) => {
          const plan: BpPlan = {
            ...t.plan,
            extras: [],
            holidays: t.plan.holidays.filter((h) => h.kind === "principal"),
            afterHoliday: "extend",
          };
          const rows = rowsOf(runTerm(t, plan));
          if (rows === null || t.principal === 0) return;
          const parts = allocate(m(t.principal), t.termMonths).filter((x) => x > 0);
          expect(rows.filter((r) => r.holiday === null).map((r) => r.principal)).toEqual(parts);
        },
      ),
    );
  });
});

describe("B17 fixed payment: adding an extra to an ok plan gives ok, at most as many rows, and no higher opening balance on any row", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("holds for every ok result", () => {
    fc.assert(
      fc.property(
        paymentCaseArb,
        fc.integer({ min: 1, max: 600 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        (p, rowPick, amount) => {
          const base = rowsOf(runPayment(p));
          if (base === null || base.length === 0) return;
          const row = ((rowPick - 1) % (base.length + 2)) + 1;
          if (p.plan.extras.some((e) => e.row === row)) return;
          const extras = [...p.plan.extras, { row, amount }].sort((a, b) => a.row - b.row);
          const result = runPayment(p, { ...p.plan, extras });
          expect(result.ok, "still ok").toBe(true);
          const rows = rowsOf(result) ?? [];
          expect(rows.length, "no more rows").toBeLessThanOrEqual(base.length);
          let opening = p.balance;
          let baseOpening = p.balance;
          rows.forEach((r, i) => {
            expect(opening, `row ${String(r.index)} opening`).toBeLessThanOrEqual(baseOpening);
            opening = r.balanceAfter;
            baseOpening = base[i]?.balanceAfter ?? 0;
          });
        },
      ),
    );
  });
});

describe("B17 pure and deterministic: the same input gives the same result; the plan, its arrays and the other inputs are not mutated", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("deeply frozen inputs, two calls, loan with a term", () => {
    fc.assert(
      fc.property(termCaseArb, (t) => {
        const terms = termsOf(t);
        const plan = toPlan(t.plan);
        const conventions = conv(t.mode, t.maxRows);
        const before = structuredClone({ terms, plan, conventions });
        for (const part of reachable({ terms, plan, conventions })) Object.freeze(part);
        const first = plannedAmortisationSchedule(terms, plan, conventions);
        expect(plannedAmortisationSchedule(terms, plan, conventions)).toEqual(first);
        expect({ terms, plan, conventions }).toEqual(before);
      }),
    );
  });

  it("deeply frozen inputs, two calls, fixed payment", () => {
    fc.assert(
      fc.property(paymentCaseArb, (p) => {
        const plan = toPlan(p.plan);
        const conventions = conv(p.mode, p.maxRows);
        const before = structuredClone({ plan, conventions });
        for (const part of reachable({ plan, conventions })) Object.freeze(part);
        const call = () =>
          plannedScheduleFromPayment(
            m(p.balance),
            bpRate(p.bp),
            m(p.payment),
            m(p.fee),
            plan,
            conventions,
          );
        expect(call()).toEqual(call());
        expect({ plan, conventions }).toEqual(before);
      }),
    );
  });
});
