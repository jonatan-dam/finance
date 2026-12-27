// Shared helpers for the Money tests (src/core/money.*.test.ts, T001).
// The reference functions here follow the SPEC's definitions directly (exact rationals in bigint,
// rounded once); they are a test oracle, not the implementation.
import * as fc from "fast-check";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { MoneyResult, RoundingMode } from "../../src/core/index.js";

// Deterministic property runs: a fixed seed, no time or randomness outside fast-check.
// includeErrorInReport puts the failing assertion or thrown error into the report.
fc.configureGlobal({ seed: 4242, numRuns: 200, includeErrorInReport: true });

export const MAX = Number.MAX_SAFE_INTEGER;
export const MAX_BIG = BigInt(Number.MAX_SAFE_INTEGER);

export const MODES: readonly RoundingMode[] = [
  "half-away-from-zero",
  "half-even",
  "floor",
  "ceil",
  "toward-zero",
];

/** A valid Money value: a safe integer that is not -0. */
export function isValidMoneyValue(x: unknown): boolean {
  return typeof x === "number" && Number.isSafeInteger(x) && !Object.is(x, -0);
}

/** Asserts that x is a safe integer and not -0, with a readable message. */
export function expectValidMoney(x: unknown): void {
  expect(typeof x, `not a number: ${String(x)}`).toBe("number");
  expect(Number.isSafeInteger(x), `not a safe integer: ${String(x)}`).toBe(true);
  expect(Object.is(x, -0), "is -0").toBe(false);
}

/** The ok value of a result; fails the test with the error if it is not ok. */
export function unwrap<T, E>(r: MoneyResult<T, E>): T {
  if (!r.ok) throw new Error(`expected ok, got error ${JSON.stringify(r.error)}`);
  return r.value;
}

/** Runs f; returns its value, or the string "RangeError" if it throws a RangeError. Other errors propagate. */
export function orRangeError<T>(f: () => T): T | "RangeError" {
  try {
    return f();
  } catch (e) {
    if (e instanceof RangeError) return "RangeError";
    throw e;
  }
}

/** Exact num ÷ den rounded once with the mode (SPEC § Money, rounding definitions). */
export function roundDiv(num: bigint, den: bigint, mode: RoundingMode): bigint {
  if (den === 0n) throw new Error("roundDiv: zero denominator");
  if (den < 0n) {
    num = -num;
    den = -den;
  }
  const truncated = num / den; // toward zero
  if (num % den === 0n) return truncated;
  const floor = num < 0n ? truncated - 1n : truncated;
  const ceil = floor + 1n;
  switch (mode) {
    case "floor":
      return floor;
    case "ceil":
      return ceil;
    case "toward-zero":
      return truncated;
    case "half-even":
    case "half-away-from-zero": {
      // Compare the fractional part (num/den − floor) with ½, without leaving integers.
      const twiceFraction = 2n * (num - floor * den);
      if (twiceFraction < den) return floor;
      if (twiceFraction > den) return ceil;
      if (mode === "half-even") return floor % 2n === 0n ? floor : ceil;
      return num < 0n ? floor : ceil;
    }
  }
}

/** The exact value of a strict decimal string `-?[0-9]+(\.[0-9]+)?` as num / den with den = 10^k. */
export function decimalToRational(s: string): { num: bigint; den: bigint } {
  const m = /^(-?)([0-9]+)(?:\.([0-9]+))?$/.exec(s);
  if (!m) throw new Error(`decimalToRational: not a strict decimal: ${s}`);
  const frac = m[3] ?? "";
  const magnitude = BigInt(`${m[2] ?? ""}${frac}`);
  return { num: m[1] === "-" ? -magnitude : magnitude, den: 10n ** BigInt(frac.length) };
}

/** n / 10^decimals as a decimal string with exactly `decimals` fractional digits ("-0.05", "33", "25.00"). */
export function formatScaled(n: bigint, decimals: number): string {
  const negative = n < 0n;
  const digits = (negative ? -n : n).toString().padStart(decimals + 1, "0");
  const intPart = digits.slice(0, digits.length - decimals);
  const fracPart = digits.slice(digits.length - decimals);
  return `${negative ? "-" : ""}${intPart}${decimals > 0 ? `.${fracPart}` : ""}`;
}

/** Converts a bigint øre result to the expected Money value, or "RangeError" outside the safe range. */
export function expectedMoney(n: bigint): number | "RangeError" {
  return n > MAX_BIG || n < -MAX_BIG ? "RangeError" : Number(n);
}

// ---- Arbitraries (plain numbers and strings; tests turn them into Money with ore()) ----

/** Safe integers across the whole range, with small values and the range limits well represented. */
export const safeIntArb: fc.Arbitrary<number> = fc.oneof(
  fc.integer({ min: -100_000, max: 100_000 }),
  fc.maxSafeInteger(),
  fc.constantFrom(0, 1, -1, 99, -99, 100, -100, MAX, -MAX, MAX - 1, -MAX + 1),
);

/** Safe integers small enough that sums of three of them stay in range. */
export const thirdRangeIntArb: fc.Arbitrary<number> = fc.oneof(
  fc.integer({ min: -100_000, max: 100_000 }),
  fc.integer({ min: -Math.floor(MAX / 3), max: Math.floor(MAX / 3) }),
);

export const nonNegativeSafeIntArb: fc.Arbitrary<number> = safeIntArb.map((n) => (n < 0 ? -n : n));

export const modeArb: fc.Arbitrary<RoundingMode> = fc.constantFrom(...MODES);

/** Strings of the strict rate grammar `-?[0-9]+(\.[0-9]{1,18})?`, with interesting values well represented. */
export const rateStringArb: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(
    "0",
    "-0",
    "1",
    "-1",
    "2",
    "0.5",
    "-0.5",
    "0.1",
    "0.25",
    "1.5",
    "0.999999999999999999",
    "1.000000000000000001",
    "0.000000000000000001",
  ),
  fc
    .tuple(
      fc.boolean(),
      fc.stringMatching(/^[0-9]{1,4}$/),
      fc.option(fc.stringMatching(/^[0-9]{1,18}$/)),
    )
    .map(([neg, int, frac]) => `${neg ? "-" : ""}${int}${frac === null ? "" : `.${frac}`}`),
);

/** Strings near the decimal grammar: valid forms, too many decimals, and assorted syntax errors. */
export const decimalLikeStringArb: fc.Arbitrary<string> = fc.oneof(
  fc.stringMatching(/^-?[0-9]{1,20}(\.[0-9]{0,22})?$/),
  fc.string({
    unit: fc.constantFrom(
      "0",
      "1",
      "5",
      "9",
      "-",
      "+",
      ".",
      ",",
      " ",
      "\t",
      "\u00a0",
      "'",
      "_",
      "e",
      "E",
      "N",
      "a",
      "I",
    ),
    maxLength: 24,
  }),
);
