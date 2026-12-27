// T017 loans Amortisation: property tests of every invariant (src/loans/SPEC.md § Invariants ›
// Amortisation; acceptance criterion A15, with A2, A3, A4, A6, A8, A9, A10 over generated terms).
// Ranges from A15: principal 0–10¹⁰ øre, rate 0–30 % in steps of 0.01 %, termMonths 1–600, every
// rounding mode, fee 0–10⁵ øre. fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { allocate } from "../core/index.js";
import type { Amortisation, LoanTerms } from "./index.js";
import { amortisationSchedule, scheduleFromPayment } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bpArb,
  bpRate,
  conv,
  expectLevelPayments,
  expectScheduleInvariants,
  feeArb,
  m,
  modeArb,
  principalArb,
  referenceFixedPayment,
  referenceInterest,
  termArb,
  unwrap,
  withoutFees,
} from "../../tests/helpers/loans.js";

const TOO_LOW = { ok: false, error: { kind: "payment-too-low" } } as const;
const kindArb = fc.constantFrom<Amortisation>("annuity", "serial");

function terms(
  principal: number,
  bp: number,
  termMonths: number,
  amortisation: Amortisation,
  fee: number,
): LoanTerms {
  return {
    principal: m(principal),
    annualRate: bpRate(bp),
    termMonths,
    amortisation,
    feePerPayment: m(fee),
  };
}

/**
 * Inputs for scheduleFromPayment: a payment aimed at about `k` rows (balance ÷ k plus row 1's
 * interest, nudged by a few øre), so both clearing and too-low payments are common; or a small payment.
 */
const fixedPaymentArb = fc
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
  .map(({ balance, bp, mode, maxRows, k, nudge, small, fee }) => {
    const perRow = Number((BigInt(balance) + BigInt(k) - 1n) / BigInt(k)); // ceil, in integers
    const aimed = perRow + referenceInterest(balance, bp, mode) + nudge;
    return { balance, bp, mode, maxRows, fee, payment: small ?? Math.max(1, aimed) };
  });

// Measured locally on 2026-12-21: slowest loans property test 2.9 s in a full run; limit is at least 4 times that.
const PROPERTY_TIMEOUT_MS = 15_000;

describe("A15 serial invariants over generated terms (A2)", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("rows follow the general invariants, number min(termMonths, principal), parts = allocate", () => {
    fc.assert(
      fc.property(principalArb, bpArb, termArb, modeArb, feeArb, (p, bp, n, mode, fee) => {
        const rows = unwrap(amortisationSchedule(terms(p, bp, n, "serial", fee), conv(mode, 1200)));
        if (p === 0) {
          expect(rows).toEqual([]);
          return;
        }
        expectScheduleInvariants(rows, p, bp, fee, mode);
        expect(rows.length).toBe(Math.min(n, p));
        expect(rows.length).toBeLessThanOrEqual(n);
        expect(rows.map((r) => r.principal)).toEqual(allocate(m(p), n).slice(0, rows.length));
        for (const r of rows)
          expect(Math.abs(r.principal - (rows[0]?.principal ?? 0))).toBeLessThanOrEqual(1);
      }),
    );
  });
});

describe("A15 annuity invariants over generated terms (A3, A4)", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("rows follow the general invariants, ≤ termMonths rows, level payments, falling interest", () => {
    fc.assert(
      fc.property(principalArb, bpArb, termArb, modeArb, feeArb, (p, bp, n, mode, fee) => {
        const rows = unwrap(
          amortisationSchedule(terms(p, bp, n, "annuity", fee), conv(mode, 1200)),
        );
        if (p === 0) {
          expect(rows).toEqual([]);
          return;
        }
        expectScheduleInvariants(rows, p, bp, fee, mode);
        expect(rows.length).toBeLessThanOrEqual(n);
        expectLevelPayments(rows);
      }),
    );
  });

  it("A4: the payment P is the smallest that clears within termMonths, and the rows are the fixed-payment rows for P", () => {
    fc.assert(
      fc.property(principalArb, bpArb, termArb, modeArb, feeArb, (p, bp, n, mode, fee) => {
        fc.pre(p > 0);
        const rate = bpRate(bp);
        const rows = unwrap(
          amortisationSchedule(terms(p, bp, n, "annuity", fee), conv(mode, 1200)),
        );
        const level = rows[0]?.payment ?? m(0);
        expect(rows).toEqual(referenceFixedPayment(p, bp, level, fee, mode, n));
        expect(scheduleFromPayment(m(p), rate, level, m(fee), conv(mode, 1200))).toEqual({
          ok: true,
          value: rows,
        });
        if (level > 1)
          expect(scheduleFromPayment(m(p), rate, m(level - 1), m(fee), conv(mode, n))).toEqual(
            TOO_LOW,
          );
      }),
    );
  });
});

describe("A15 fixed-payment invariants over generated inputs (A6, A8)", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("the result equals the Rules' row loop: the same rows, or payment-too-low beyond maxRows", () => {
    fc.assert(
      fc.property(fixedPaymentArb, ({ balance, bp, mode, maxRows, fee, payment }) => {
        const result = scheduleFromPayment(
          m(balance),
          bpRate(bp),
          m(payment),
          m(fee),
          conv(mode, maxRows),
        );
        const expected = referenceFixedPayment(balance, bp, payment, fee, mode, maxRows);
        if (expected === "payment-too-low") {
          expect(result).toEqual(TOO_LOW);
          return;
        }
        expect(result).toEqual({ ok: true, value: expected });
      }),
    );
  });

  it("a successful schedule follows the general invariants, has ≤ maxRows rows and level payments", () => {
    fc.assert(
      fc.property(fixedPaymentArb, ({ balance, bp, mode, maxRows, fee, payment }) => {
        const result = scheduleFromPayment(
          m(balance),
          bpRate(bp),
          m(payment),
          m(fee),
          conv(mode, maxRows),
        );
        fc.pre(balance > 0);
        if (!result.ok) return; // too-low results are checked against the row loop above
        expectScheduleInvariants(result.value, balance, bp, fee, mode);
        expect(result.value.length).toBeLessThanOrEqual(maxRows);
        expectLevelPayments(result.value);
        result.value.slice(0, -1).forEach((r) => {
          expect(r.payment).toBe(payment);
        });
      }),
    );
  });
});

describe("A15 the fee changes nothing but the fee column (A9), for every kind", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("amortisationSchedule with fee f equals the schedule with fee 0 except fee = f on every row", () => {
    fc.assert(
      fc.property(
        principalArb,
        bpArb,
        termArb,
        modeArb,
        feeArb,
        kindArb,
        (p, bp, n, mode, fee, kind) => {
          const withFee = unwrap(
            amortisationSchedule(terms(p, bp, n, kind, fee), conv(mode, 1200)),
          );
          const noFee = unwrap(amortisationSchedule(terms(p, bp, n, kind, 0), conv(mode, 1200)));
          expect(withoutFees(withFee)).toEqual(noFee);
          expect(withFee.every((r) => r.fee === fee)).toBe(true);
        },
      ),
    );
  });

  it("scheduleFromPayment with fee f equals the schedule with fee 0 except fee = f on every row", () => {
    fc.assert(
      fc.property(fixedPaymentArb, ({ balance, bp, mode, maxRows, fee, payment }) => {
        const run = (f: number) =>
          scheduleFromPayment(m(balance), bpRate(bp), m(payment), m(f), conv(mode, maxRows));
        const withFee = run(fee);
        const noFee = run(0);
        expect(withFee.ok).toBe(noFee.ok);
        if (withFee.ok && noFee.ok) {
          expect(withoutFees(withFee.value)).toEqual(noFee.value);
          expect(withFee.value.every((r) => r.fee === fee)).toBe(true);
        }
      }),
    );
  });
});

describe("A15 pure and deterministic: same input, same rows; inputs are not mutated", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("amortisationSchedule on frozen inputs, twice, gives equal results and leaves the inputs unchanged", () => {
    fc.assert(
      fc.property(
        principalArb,
        bpArb,
        termArb,
        modeArb,
        feeArb,
        kindArb,
        (p, bp, n, mode, fee, kind) => {
          const t = Object.freeze(terms(p, bp, n, kind, fee));
          const c = Object.freeze(conv(mode, 1200));
          const before = { ...t };
          const first = amortisationSchedule(t, c);
          const second = amortisationSchedule(t, c);
          expect(second).toEqual(first);
          expect(first).not.toBe(second);
          expect({ ...t }).toEqual(before);
          expect(t.annualRate).toBe(before.annualRate);
          expect({ ...c }).toEqual({ interestRounding: mode, maxRows: 1200 });
        },
      ),
      { numRuns: 50 },
    );
  });

  it("scheduleFromPayment on frozen conventions, twice, gives equal results", () => {
    fc.assert(
      fc.property(fixedPaymentArb, ({ balance, bp, mode, maxRows, fee, payment }) => {
        const c = Object.freeze(conv(mode, maxRows));
        const rate = bpRate(bp);
        const first = scheduleFromPayment(m(balance), rate, m(payment), m(fee), c);
        const second = scheduleFromPayment(m(balance), rate, m(payment), m(fee), c);
        expect(second).toEqual(first);
        expect({ ...c }).toEqual({ interestRounding: mode, maxRows });
      }),
      { numRuns: 50 },
    );
  });
});

describe("A10 zero principal over generated valid terms gives ok with no rows", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("both kinds and scheduleFromPayment", () => {
    fc.assert(
      fc.property(bpArb, termArb, modeArb, feeArb, kindArb, (bp, n, mode, fee, kind) => {
        expect(amortisationSchedule(terms(0, bp, n, kind, fee), conv(mode, 1200))).toEqual({
          ok: true,
          value: [],
        });
        expect(scheduleFromPayment(m(0), bpRate(bp), m(1), m(fee), conv(mode, n))).toEqual({
          ok: true,
          value: [],
        });
      }),
      { numRuns: 50 },
    );
  });
});
