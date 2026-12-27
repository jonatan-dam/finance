// Shared helpers for the loans Amortisation tests (src/loans/amortisation.*.test.ts, T017).
// The reference functions follow the Rules of src/loans/SPEC.md § Amortisation directly (exact
// rationals in bigint, rounded once); they are a test oracle, not the implementation.
import * as fc from "fast-check";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { Money, Rate, RoundingMode } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { ore, parsePercent } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type { LoanConventions, ScheduleRow } from "../../src/loans/index.js";
import { expectValidMoney, formatScaled, MODES, roundDiv, unwrap } from "./money.js";

export { MODES, unwrap };

/** A Rate from a percent string, e.g. pct("12") is 12 % (the factor 0.12). */
export function pct(s: string): Rate {
  return unwrap(parsePercent(s));
}

/** A Rate of `bp` hundredths of a percent (basis points): bpRate(1200) is 12 %. */
export function bpRate(bp: number): Rate {
  return pct(formatScaled(BigInt(bp), 2));
}

/** Conventions with the given mode and row cap. */
export function conv(interestRounding: RoundingMode, maxRows: number): LoanConventions {
  return { interestRounding, maxRows };
}

/** Exact b × (bp ÷ 10 000) ÷ 12, rounded once with the mode (SPEC Rules, Interest). */
export function referenceInterest(balance: number, bp: number, mode: RoundingMode): number {
  return Number(roundDiv(BigInt(balance) * BigInt(bp), 10_000n * 12n, mode));
}

/** A plain row object, for comparison with toEqual. */
export function row(
  index: number,
  payment: number,
  interest: number,
  principal: number,
  fee: number,
  balanceAfter: number,
): ScheduleRow {
  return {
    index,
    payment: ore(payment),
    interest: ore(interest),
    principal: ore(principal),
    fee: ore(fee),
    balanceAfter: ore(balanceAfter),
  };
}

/**
 * The fixed-payment schedule of the Rules (`p_i = min(P − I, b)`, stop at balance 0), or
 * "payment-too-low" when more than maxRows rows would be needed. Loops at most maxRows times,
 * so keep maxRows small in tests.
 */
export function referenceFixedPayment(
  balance: number,
  bp: number,
  payment: number,
  fee: number,
  mode: RoundingMode,
  maxRows: number,
): ScheduleRow[] | "payment-too-low" {
  const rows: ScheduleRow[] = [];
  let b = balance;
  while (b > 0) {
    if (rows.length === maxRows) return "payment-too-low";
    const interest = referenceInterest(b, bp, mode);
    const principal = Math.min(payment - interest, b);
    if (principal <= 0) return "payment-too-low";
    b -= principal;
    rows.push(row(rows.length + 1, interest + principal, interest, principal, fee, b));
  }
  return rows;
}

/**
 * Checks the general Amortisation invariants (SPEC § Invariants) on a successful schedule of a
 * balance B > 0: indices 1…n, payment = interest + principal, principal > 0, interest ≥ 0,
 * fee = feePerPayment, balanceAfter chain falling strictly to 0 with only the last row at 0,
 * principal sum B, interest = the exact rounded interest on the opening balance, valid Money everywhere.
 */
export function expectScheduleInvariants(
  rows: readonly ScheduleRow[],
  balance: number,
  bp: number,
  fee: number,
  mode: RoundingMode,
): void {
  expect(rows.length, "a positive balance gives at least one row").toBeGreaterThan(0);
  let opening = balance;
  let principalSum = 0;
  rows.forEach((r, i) => {
    const at = `row ${String(i + 1)}`;
    for (const m of [r.payment, r.interest, r.principal, r.fee, r.balanceAfter])
      expectValidMoney(m);
    expect(r.index, `${at} index`).toBe(i + 1);
    expect(r.payment, `${at} payment = interest + principal`).toBe(r.interest + r.principal);
    expect(r.principal, `${at} principal > 0`).toBeGreaterThan(0);
    expect(r.interest, `${at} interest ≥ 0`).toBeGreaterThanOrEqual(0);
    expect(r.fee, `${at} fee`).toBe(fee);
    expect(r.interest, `${at} interest on opening balance ${String(opening)}`).toBe(
      referenceInterest(opening, bp, mode),
    );
    if (bp === 0) expect(r.interest, `${at} interest at rate 0`).toBe(0);
    expect(r.balanceAfter, `${at} balanceAfter = opening − principal`).toBe(opening - r.principal);
    expect(r.balanceAfter, `${at} balanceAfter ≥ 0`).toBeGreaterThanOrEqual(0);
    if (i < rows.length - 1)
      expect(r.balanceAfter, `${at} not the last, so > 0`).toBeGreaterThan(0);
    else expect(r.balanceAfter, `${at} last row ends at 0`).toBe(0);
    opening = r.balanceAfter;
    principalSum += r.principal;
  });
  expect(principalSum, "principal sum = balance").toBe(balance);
}

/** Annuity and fixed payment: every row but the last has the same payment, the last is ≤ it, interest never rises. */
export function expectLevelPayments(rows: readonly ScheduleRow[]): void {
  const first = rows[0];
  if (first === undefined) return;
  rows.forEach((r, i) => {
    if (i < rows.length - 1) expect(r.payment, `row ${String(i + 1)} payment`).toBe(first.payment);
    else expect(r.payment, "last payment ≤ the level payment").toBeLessThanOrEqual(first.payment);
    const prev = rows[i - 1];
    if (prev !== undefined)
      expect(r.interest, `row ${String(i + 1)} interest ≤ previous`).toBeLessThanOrEqual(
        prev.interest,
      );
  });
}

/** Rows with every fee replaced by 0, to compare schedules that differ only in the fee. */
export function withoutFees(rows: readonly ScheduleRow[]): ScheduleRow[] {
  return rows.map((r) => ({ ...r, fee: ore(0) }));
}

/** A Money from a plain number (tests only; throws for a non-safe-integer through core). */
export function m(n: number): Money {
  return ore(n);
}

// ---- Arbitraries for the property tests (SPEC A15 ranges) ----

/** Principal or balance 0–10¹⁰ øre, with 0, 1 and small values well represented. */
export const principalArb: fc.Arbitrary<number> = fc.oneof(
  fc.constantFrom(0, 1, 2, 99, 100, 10_000_000_000),
  fc.integer({ min: 0, max: 1_000_000 }),
  fc.integer({ min: 0, max: 10_000_000_000 }),
);

/** Annual rate 0–30 % in steps of 0.01 %, as basis points 0–3000, with 0 well represented. */
export const bpArb: fc.Arbitrary<number> = fc.oneof(
  fc.constantFrom(0, 1, 1200, 3000),
  fc.integer({ min: 0, max: 3000 }),
);

/** termMonths 1–600. */
export const termArb: fc.Arbitrary<number> = fc.oneof(
  fc.constantFrom(1, 2, 12, 600),
  fc.integer({ min: 1, max: 600 }),
);

/** Fee per payment 0–10⁵ øre. */
export const feeArb: fc.Arbitrary<number> = fc.oneof(
  fc.constant(0),
  fc.integer({ min: 0, max: 100_000 }),
);

export const modeArb: fc.Arbitrary<RoundingMode> = fc.constantFrom(...MODES);
