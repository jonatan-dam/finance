// T035 loans: property tests of every invariant of the rate-change schedule functions
// (src/loans/SPEC.md § Invariants › Rate changes within a schedule, first list; acceptance criterion
// K18, Amortisation part). Ranges from K18: the terms of A15 (principal 0–10¹⁰ øre, rate 0–30 % in steps
// of 0.01 %, termMonths 1–600, every rounding mode, fee 0–10⁵ øre) with 0–5 changes, fromRow 2 to
// termMonths + 2, rates 0–30 % in steps of 0.01 %, some changes to the value in force. Every value is
// synthetic. fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { RoundingMode } from "../core/index.js";
import { allocate } from "../core/index.js";
import type { Amortisation, LoanConventions, LoanTerms, ScheduleRow } from "./index.js";
import {
  amortisationSchedule,
  amortisationScheduleWithRateChanges,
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
  unwrap,
} from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type BpChange,
  bpOfRow,
  referenceFixedPaymentWithChanges,
  referenceTermWithChanges,
  toChanges,
} from "../../tests/helpers/rate-changes.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reachable } from "../../tests/helpers/json.js";

const TOO_LOW = { ok: false, error: { kind: "payment-too-low" } } as const;

/**
 * 0–5 changes with strictly increasing fromRow in 2…lastRow, each to a generated rate or, now and
 * then, to the rate already in force (the base or the change before).
 */
function changesArb(baseBp: number, lastRow: number): fc.Arbitrary<BpChange[]> {
  if (lastRow < 2) return fc.constant([]);
  return fc
    .tuple(
      fc.uniqueArray(fc.integer({ min: 2, max: lastRow }), { minLength: 0, maxLength: 5 }),
      fc.array(fc.tuple(bpArb, fc.integer({ min: 0, max: 3 })), { minLength: 5, maxLength: 5 }),
    )
    .map(([rows, rates]) => {
      const sorted = [...rows].sort((a, b) => a - b);
      const changes: BpChange[] = [];
      sorted.forEach((fromRow, i) => {
        const [bp, same] = rates[i] ?? [0, 1];
        const inForce = changes.at(-1)?.bp ?? baseBp;
        changes.push({ fromRow, bp: same === 0 ? inForce : bp });
      });
      return changes;
    });
}

type TermCase = {
  principal: number;
  bp: number;
  termMonths: number;
  amortisation: Amortisation;
  fee: number;
  mode: RoundingMode;
  changes: BpChange[];
};

const termCaseArb: fc.Arbitrary<TermCase> = fc
  .record({
    principal: principalArb,
    bp: bpArb,
    termMonths: termArb,
    amortisation: fc.constantFrom<Amortisation>("annuity", "serial"),
    fee: feeArb,
    mode: modeArb,
  })
  .chain((t) => changesArb(t.bp, t.termMonths + 2).map((changes) => ({ ...t, changes })));

function termsOf(t: TermCase): LoanTerms {
  return {
    principal: m(t.principal),
    annualRate: bpRate(t.bp),
    termMonths: t.termMonths,
    amortisation: t.amortisation,
    feePerPayment: m(t.fee),
  };
}

const conventionsOf = (t: { mode: RoundingMode }, maxRows = 1200): LoanConventions =>
  conv(t.mode, maxRows);

type PaymentCase = {
  balance: number;
  bp: number;
  payment: number;
  fee: number;
  mode: RoundingMode;
  maxRows: number;
  changes: BpChange[];
};

/** A payment aimed at about k rows (balance ÷ k plus row 1's interest, nudged), or a small one. */
const paymentCaseArb: fc.Arbitrary<PaymentCase> = fc
  .record({
    balance: principalArb,
    bp: bpArb,
    mode: modeArb,
    maxRows: fc.oneof(fc.constantFrom(1, 2, 600), fc.integer({ min: 1, max: 600 })),
    k: fc.integer({ min: 1, max: 600 }),
    nudge: fc.integer({ min: -3, max: 3 }),
    small: fc.option(fc.integer({ min: 1, max: 2_000 }), { freq: 4 }),
    fee: feeArb,
  })
  .chain(({ balance, bp, mode, maxRows, k, nudge, small, fee }) => {
    const aimed = Math.ceil(balance / k) + referenceInterest(balance, bp, mode) + nudge;
    const payment = Math.max(1, small ?? aimed);
    return changesArb(bp, Math.min(maxRows, k) + 2).map((changes) => ({
      balance,
      bp,
      payment,
      fee,
      mode,
      maxRows,
      changes,
    }));
  });

const runTerm = (t: TermCase, changes = t.changes) =>
  amortisationScheduleWithRateChanges(termsOf(t), toChanges(changes), conventionsOf(t));

const runPayment = (p: PaymentCase, changes = p.changes) =>
  scheduleFromPaymentWithRateChanges(
    m(p.balance),
    bpRate(p.bp),
    m(p.payment),
    m(p.fee),
    toChanges(changes),
    conventionsOf(p, p.maxRows),
  );

/** The T012 row invariants except the equal payment, with each row's interest at that row's rate. */
function expectRowInvariants(
  rows: readonly ScheduleRow[],
  balance: number,
  bp: number,
  changes: readonly BpChange[],
  fee: number,
  mode: RoundingMode,
): void {
  if (balance === 0) {
    expect(rows).toEqual([]);
    return;
  }
  expect(rows.length).toBeGreaterThan(0);
  let opening = balance;
  let principalSum = 0;
  rows.forEach((r, i) => {
    const at = `row ${String(i + 1)}`;
    for (const value of [r.payment, r.interest, r.principal, r.fee, r.balanceAfter])
      expectValidMoney(value);
    expect(r.index, at).toBe(i + 1);
    expect(r.payment, `${at} payment = interest + principal`).toBe(r.interest + r.principal);
    expect(r.principal, `${at} principal > 0`).toBeGreaterThan(0);
    expect(r.interest, `${at} interest ≥ 0`).toBeGreaterThanOrEqual(0);
    expect(r.fee, `${at} fee`).toBe(fee);
    expect(r.interest, `${at} interest at the rate of the row`).toBe(
      referenceInterest(opening, bpOfRow(bp, changes, i + 1), mode),
    );
    expect(r.balanceAfter, `${at} balanceAfter`).toBe(opening - r.principal);
    if (i < rows.length - 1) expect(r.balanceAfter, at).toBeGreaterThan(0);
    else expect(r.balanceAfter, `${at} last`).toBe(0);
    opening = r.balanceAfter;
    principalSum += r.principal;
  });
  expect(principalSum, "principal sum").toBe(balance);
}

// Measured locally on 2026-12-21: slowest loans property test 2.9 s in a full run; limit is at least 4 times that.
const PROPERTY_TIMEOUT_MS = 15_000;

describe("K18 the result follows the Rate-change rules (reference built row by row)", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("amortisationScheduleWithRateChanges equals the reference for serial and annuity", () => {
    fc.assert(
      fc.property(termCaseArb, (t) => {
        expect(runTerm(t)).toEqual({
          ok: true,
          value: referenceTermWithChanges(
            t.principal,
            t.bp,
            t.termMonths,
            t.amortisation,
            t.fee,
            t.changes,
            t.mode,
          ),
        });
      }),
    );
  });

  it("scheduleFromPaymentWithRateChanges equals the reference, payment-too-low included", () => {
    fc.assert(
      fc.property(paymentCaseArb, (p) => {
        const expected = referenceFixedPaymentWithChanges(
          p.balance,
          p.bp,
          p.payment,
          p.fee,
          p.changes,
          p.mode,
          p.maxRows,
        );
        expect(runPayment(p)).toEqual(
          expected === "payment-too-low" ? TOO_LOW : { ok: true, value: expected },
        );
      }),
    );
  });
});

describe("K18 no changes, changes to the value in force and changes beyond the last row change nothing", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("with [] both functions equal amortisationSchedule and scheduleFromPayment, failures included (maxRows 1–600)", () => {
    fc.assert(
      fc.property(termCaseArb, fc.integer({ min: 1, max: 600 }), (t, maxRows) => {
        const conventions = conventionsOf(t, maxRows);
        expect(amortisationScheduleWithRateChanges(termsOf(t), [], conventions)).toEqual(
          amortisationSchedule(termsOf(t), conventions),
        );
      }),
    );
    fc.assert(
      fc.property(paymentCaseArb, (p) => {
        expect(runPayment(p, [])).toEqual(
          scheduleFromPayment(
            m(p.balance),
            bpRate(p.bp),
            m(p.payment),
            m(p.fee),
            conventionsOf(p, p.maxRows),
          ),
        );
      }),
    );
  });

  it("only changes to the value in force give the single-rate result", () => {
    const same = (changes: BpChange[], bp: number) => changes.map((c) => ({ ...c, bp }));
    fc.assert(
      fc.property(termCaseArb, (t) => {
        expect(runTerm(t, same(t.changes, t.bp))).toEqual(runTerm(t, []));
      }),
    );
    fc.assert(
      fc.property(paymentCaseArb, (p) => {
        expect(runPayment(p, same(p.changes, p.bp))).toEqual(runPayment(p, []));
      }),
    );
  });

  it("changes whose fromRow is beyond the last row change nothing", () => {
    fc.assert(
      fc.property(termCaseArb, bpArb, (t, bp) => {
        const result = runTerm(t);
        if (!result.ok) return;
        const after = [
          ...t.changes,
          // fromRow is at least 2 (SPEC Validation), also for an empty schedule.
          { fromRow: Math.max(1, result.value.length, ...t.changes.map((c) => c.fromRow)) + 1, bp },
        ];
        expect(runTerm(t, after)).toEqual(result);
      }),
    );
    fc.assert(
      fc.property(paymentCaseArb, bpArb, (p, bp) => {
        const result = runPayment(p);
        if (!result.ok) return;
        const after = [
          ...p.changes,
          // fromRow is at least 2 (SPEC Validation), also for an empty schedule.
          { fromRow: Math.max(1, result.value.length, ...p.changes.map((c) => c.fromRow)) + 1, bp },
        ];
        expect(runPayment(p, after)).toEqual(result);
      }),
    );
  });
});

describe("K18 row invariants (all T012 invariants except the equal payment)", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("every successful schedule of either function keeps the row invariants, with interest at the rate of the row", () => {
    fc.assert(
      fc.property(termCaseArb, (t) => {
        const rows = unwrap(runTerm(t));
        expectRowInvariants(rows, t.principal, t.bp, t.changes, t.fee, t.mode);
      }),
    );
    fc.assert(
      fc.property(paymentCaseArb, (p) => {
        const result = runPayment(p);
        if (!result.ok) {
          expect(result).toEqual(TOO_LOW);
          return;
        }
        expectRowInvariants(result.value, p.balance, p.bp, p.changes, p.fee, p.mode);
      }),
    );
  });
});

describe("K18 serial: principal parts are allocate(B, termMonths) and the row count does not depend on the changes", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("serial schedules with changes", () => {
    fc.assert(
      fc.property(termCaseArb, (t) => {
        const serial = { ...t, amortisation: "serial" as const };
        const rows = unwrap(runTerm(serial));
        const parts = allocate(m(serial.principal), serial.termMonths).slice(0, rows.length);
        expect(rows.map((r) => r.principal)).toEqual(parts);
        expect(rows).toHaveLength(unwrap(runTerm(serial, [])).length);
      }),
    );
  });
});

describe("K18 annuity with a term: at most termMonths rows, never payment-too-low, equal payment within a run", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("annuity schedules with changes", () => {
    fc.assert(
      fc.property(termCaseArb, (t) => {
        const annuity = { ...t, amortisation: "annuity" as const };
        const result = runTerm(annuity);
        expect(result.ok, "never payment-too-low").toBe(true);
        const rows = unwrap(result);
        expect(rows.length).toBeLessThanOrEqual(annuity.termMonths);
        rows.forEach((r, i) => {
          const previous = rows[i - 1];
          if (previous === undefined) return;
          const changed =
            bpOfRow(annuity.bp, annuity.changes, i + 1) !== bpOfRow(annuity.bp, annuity.changes, i);
          if (changed) return;
          if (i === rows.length - 1)
            expect(r.payment, "last row ≤ the payment of its run").toBeLessThanOrEqual(
              previous.payment,
            );
          else
            expect(r.payment, `row ${String(i + 1)} keeps the run's payment`).toBe(
              previous.payment,
            );
        });
      }),
    );
  });
});

describe("K18 fixed payment: every row but the last pays payment, the last ≤ it, at most maxRows rows", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("fixed-payment schedules with changes", () => {
    fc.assert(
      fc.property(paymentCaseArb, (p) => {
        const result = runPayment(p);
        if (!result.ok) return;
        const rows = result.value;
        expect(rows.length).toBeLessThanOrEqual(p.maxRows);
        rows.forEach((r, i) => {
          if (i < rows.length - 1) expect(r.payment).toBe(p.payment);
          else expect(r.payment).toBeLessThanOrEqual(p.payment);
        });
      }),
    );
  });
});

describe("K18 pure and deterministic: the same input gives the same result; the changes and other inputs are not mutated", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("deeply frozen inputs, two calls", () => {
    fc.assert(
      fc.property(termCaseArb, (t) => {
        const terms = termsOf(t);
        const changes = toChanges(t.changes);
        const conventions = conventionsOf(t);
        const before = structuredClone({ terms, changes, conventions });
        for (const part of reachable({ terms, changes, conventions })) Object.freeze(part);
        const first = amortisationScheduleWithRateChanges(terms, changes, conventions);
        expect(amortisationScheduleWithRateChanges(terms, changes, conventions)).toEqual(first);
        expect({ terms, changes, conventions }).toEqual(before);
      }),
    );
    fc.assert(
      fc.property(paymentCaseArb, (p) => {
        const changes = toChanges(p.changes);
        const conventions = conventionsOf(p, p.maxRows);
        const before = structuredClone({ changes, conventions });
        for (const part of reachable({ changes, conventions })) Object.freeze(part);
        const call = () =>
          scheduleFromPaymentWithRateChanges(
            m(p.balance),
            bpRate(p.bp),
            m(p.payment),
            m(p.fee),
            changes,
            conventions,
          );
        expect(call()).toEqual(call());
        expect({ changes, conventions }).toEqual(before);
      }),
    );
  });
});
