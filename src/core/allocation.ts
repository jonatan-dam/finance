// Allocation of Money into parts that sum exactly to the whole (SPEC.md § Money, T001).
// All arithmetic on amounts is bigint: |m| × weight can exceed the safe integer range.

import { moneyFromBig } from "./exact.js";
import type { Money } from "./types.js";

/** |m| as a bigint, and a function that gives a part the sign of m (a zero part stays 0, never -0). */
function magnitudeAndSign(m: Money): {
  readonly magnitude: bigint;
  readonly signed: (p: bigint) => Money;
} {
  const value = BigInt(m);
  const negative = value < 0n;
  return {
    magnitude: negative ? -value : value,
    signed: (p) => moneyFromBig(negative ? -p : p),
  };
}

/** Split m into n parts (n ≥ 1 integer) that sum to m and differ by at most 1 øre; larger magnitudes first. */
export function allocate(m: Money, n: number): Money[] {
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new RangeError("allocate: the part count must be a positive safe integer");
  }
  const { magnitude, signed } = magnitudeAndSign(m);
  const count = BigInt(n);
  const base = magnitude / count;
  const extra = magnitude % count; // the first `extra` parts get one øre more
  const parts: Money[] = [];
  for (let i = 0; i < n; i++) {
    parts.push(signed(BigInt(i) < extra ? base + 1n : base));
  }
  return parts;
}

/** Split m by non-negative safe-integer weights (sum > 0) using largest remainder; ties go to the lower index. */
export function allocateByWeights(m: Money, weights: readonly number[]): Money[] {
  if (weights.length === 0) throw new RangeError("allocateByWeights: no weights");
  for (const w of weights) {
    if (!Number.isSafeInteger(w) || w < 0) {
      throw new RangeError("allocateByWeights: every weight must be a non-negative safe integer");
    }
  }
  const ws = weights.map((w) => BigInt(w));
  const total = ws.reduce((a, b) => a + b, 0n);
  if (total === 0n) throw new RangeError("allocateByWeights: the weights sum to zero");

  const { magnitude, signed } = magnitudeAndSign(m);
  const parts = ws.map((w) => (magnitude * w) / total);
  const remainders = ws.map((w, index) => ({ index, remainder: (magnitude * w) % total }));
  let leftover = magnitude - parts.reduce((a, b) => a + b, 0n);

  // Largest remainder first; equal remainders keep the lower index first.
  remainders.sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  );
  // leftover < number of positive remainders, so a zero weight (remainder 0) never gets an extra øre.
  for (const { index, remainder } of remainders) {
    if (leftover === 0n || remainder === 0n) break;
    parts[index] = (parts[index] ?? 0n) + 1n;
    leftover -= 1n;
  }
  return parts.map(signed);
}
