// T001 Money: allocation (SPEC.md § Money, allocation rules; acceptance criteria 15–16).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Money } from "./index.js";
import { allocate, allocateByWeights, ore } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney, MAX, MAX_BIG, safeIntArb } from "../../tests/helpers/money.js";

/** Reference largest-remainder split of a non-negative amount; ties go to the lower index. */
function largestRemainder(m: bigint, weights: readonly number[]): bigint[] {
  const ws = weights.map(BigInt);
  const total = ws.reduce((a, b) => a + b, 0n);
  const parts = ws.map((w) => (m * w) / total);
  const remainders = ws.map((w, i) => ({ i, r: (m * w) % total }));
  let leftover = m - parts.reduce((a, b) => a + b, 0n);
  remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of remainders) {
    if (leftover === 0n) break;
    parts[i] = (parts[i] ?? 0n) + 1n;
    leftover -= 1n;
  }
  return parts;
}

/** Reference for a signed amount: a negative amount is split as its magnitude, each part negated. */
function expectedByWeights(m: number, weights: readonly number[]): number[] {
  const magnitude = BigInt(Math.abs(m));
  return largestRemainder(magnitude, weights).map((p) =>
    m < 0 && p !== 0n ? -Number(p) : Number(p),
  );
}

function expectAllValid(parts: readonly Money[]): void {
  for (const p of parts) expectValidMoney(p);
}

function bigSum(parts: readonly number[]): bigint {
  return parts.reduce((acc, p) => acc + BigInt(p), 0n);
}

const partCountArb = fc.integer({ min: 1, max: 40 });

describe("allocate(m, n): n parts summing to m, differing by at most 1 øre, larger magnitudes first, sign of m or zero", () => {
  it.each([
    [1000, 3, [334, 333, 333]],
    [-1000, 3, [-334, -333, -333]],
    [2, 3, [1, 1, 0]],
    [1000, 1, [1000]],
  ])("allocate(ore(%i), %i) is %j (synthetic examples)", (m, n, expected) => {
    expect(allocate(ore(m), n)).toEqual(expected);
  });

  it("allocate(ore(-2), 3) is [-1, -1, 0] with a real 0, not -0", () => {
    const parts = allocate(ore(-2), 3);
    expect(parts).toEqual([-1, -1, 0]);
    expectAllValid(parts);
  });

  it("allocate(ZERO-valued amount, 4) is four zeros", () => {
    const parts = allocate(ore(0), 4);
    expect(parts).toEqual([0, 0, 0, 0]);
    expectAllValid(parts);
  });

  it("satisfies every allocation property for any amount and part count (property)", () => {
    fc.assert(
      fc.property(safeIntArb, partCountArb, (m, n) => {
        const parts = allocate(ore(m), n);
        expect(parts).toHaveLength(n);
        expectAllValid(parts);
        expect(bigSum(parts)).toBe(BigInt(m));
        expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1);
        for (let i = 1; i < parts.length; i++) {
          expect(Math.abs(parts[i - 1] ?? 0)).toBeGreaterThanOrEqual(Math.abs(parts[i] ?? 0));
        }
        for (const p of parts) expect(p === 0 || Math.sign(p) === Math.sign(m)).toBe(true);
      }),
    );
  });

  it("allocate of a negative amount is allocate of its magnitude with each part negated (property)", () => {
    fc.assert(
      fc.property(
        safeIntArb.map((n) => Math.abs(n)),
        partCountArb,
        (m, n) => {
          const positive = allocate(ore(m), n);
          const negative = allocate(ore(-m), n);
          expect(negative).toEqual(positive.map((p) => (p === 0 ? 0 : -Number(p))));
        },
      ),
    );
  });

  it("splits the extreme amounts exactly", () => {
    expect(bigSum(allocate(ore(MAX), 7))).toBe(MAX_BIG);
    expect(bigSum(allocate(ore(-MAX), 7))).toBe(-MAX_BIG);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, MAX + 1])(
    "n = %d throws RangeError",
    (n) => {
      expect(() => allocate(ore(1), n)).toThrow(RangeError);
    },
  );
});

describe("allocateByWeights: one part per weight, summing to m, zero for a zero weight, largest remainder with ties to the lower index", () => {
  it.each([
    [100, [1, 2], [33, 67]],
    [1000, [1, 1, 1], [334, 333, 333]],
    [1000, [1, 0, 1], [500, 0, 500]],
  ])("allocateByWeights(ore(%i), %j) is %j (synthetic examples)", (m, weights, expected) => {
    expect(allocateByWeights(ore(m), weights)).toEqual(expected);
  });

  it("a negative amount is split like its magnitude with each part negated; zero weights get 0, not -0", () => {
    const parts = allocateByWeights(ore(-1000), [1, 0, 1, 1]);
    expect(parts).toEqual([-334, 0, -333, -333]);
    expectAllValid(parts);
  });

  it("ties in the remainder go to the lower index", () => {
    expect(allocateByWeights(ore(2), [1, 1, 1])).toEqual([1, 1, 0]);
    expect(allocateByWeights(ore(1), [0, 1, 1])).toEqual([0, 1, 0]);
  });

  it("the largest remainder gets the extra øre even at a higher index", () => {
    // 10 × 1/4 = 2.5 and 10 × 3/4 = 7.5: equal remainders, the lower index wins → [3, 7]
    expect(allocateByWeights(ore(10), [1, 3])).toEqual([3, 7]);
    // 10 × 1/3 = 3.33… and 10 × 2/3 = 6.66…: the larger remainder wins → [3, 7]
    expect(allocateByWeights(ore(10), [1, 2])).toEqual([3, 7]);
  });

  it("matches the largest-remainder reference for any amount and weights (property)", () => {
    const weightArb = fc.oneof(
      fc.integer({ min: 0, max: 10 }),
      fc.integer({ min: 0, max: 1_000_000 }),
      fc.maxSafeInteger().map((n) => Math.abs(n)),
    );
    const weightsArb = fc
      .array(weightArb, { minLength: 1, maxLength: 12 })
      .filter((ws) => ws.some((w) => w > 0));
    fc.assert(
      fc.property(safeIntArb, weightsArb, (m, weights) => {
        const parts = allocateByWeights(ore(m), weights);
        expect(parts).toHaveLength(weights.length);
        expectAllValid(parts);
        expect(bigSum(parts)).toBe(BigInt(m));
        weights.forEach((w, i) => {
          if (w === 0) expect(Object.is(parts[i], 0)).toBe(true);
        });
        expect(parts).toEqual(expectedByWeights(m, weights));
      }),
    );
  });

  it.each([
    ["an empty list", []],
    ["a negative weight", [1, -1]],
    ["a non-integer weight", [1, 0.5]],
    ["a NaN weight", [1, Number.NaN]],
    ["an infinite weight", [1, Number.POSITIVE_INFINITY]],
    ["an unsafe weight", [1, MAX + 1]],
    ["an all-zero list", [0, 0, 0]],
  ])("%s throws RangeError", (_label, weights) => {
    expect(() => allocateByWeights(ore(100), weights)).toThrow(RangeError);
  });
});
