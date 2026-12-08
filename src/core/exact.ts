// Internal exact-arithmetic helpers for Money (T001, ADR 0002). Not exported from index.ts.
// All rounding of a rational value happens here, once, in bigint.

import type { Money, RoundingMode } from "./types.js";

/** Number.MAX_SAFE_INTEGER as a bigint: the largest |Money|. */
export const MAX_SAFE_BIG = BigInt(Number.MAX_SAFE_INTEGER);

/** Money from an exact bigint øre value; throws RangeError outside the safe range. Never -0 (bigint has no -0). */
export function moneyFromBig(n: bigint): Money {
  if (n > MAX_SAFE_BIG || n < -MAX_SAFE_BIG) {
    throw new RangeError("Money result is outside the safe integer range");
  }
  return Number(n) as Money;
}

/** Exact num ÷ den rounded once to an integer with the named mode. Throws RangeError for den = 0. */
export function roundDiv(num: bigint, den: bigint, mode: RoundingMode): bigint {
  if (den === 0n) throw new RangeError("division by zero");
  if (den < 0n) {
    num = -num;
    den = -den;
  }
  const truncated = num / den; // bigint division truncates toward zero
  const remainder = num % den; // same sign as num
  if (remainder === 0n) return truncated;
  const floor = num < 0n ? truncated - 1n : truncated;
  const ceil = floor + 1n;
  switch (mode) {
    case "floor":
      return floor;
    case "ceil":
      return ceil;
    case "toward-zero":
      return truncated;
    case "half-away-from-zero":
    case "half-even": {
      // Distance of num/den above floor, doubled, compared with den (stays in integers).
      const twiceFraction = 2n * (num - floor * den);
      if (twiceFraction < den) return floor;
      if (twiceFraction > den) return ceil;
      if (mode === "half-even") return floor % 2n === 0n ? floor : ceil;
      return num < 0n ? floor : ceil;
    }
    default: {
      const unknownMode: never = mode;
      throw new RangeError(`unknown rounding mode: ${String(unknownMode)}`);
    }
  }
}

/** Parts of a decimal string that matched the strict grammar `-?[0-9]+(\.[0-9]+)?`. */
export type DecimalParts = {
  readonly negative: boolean;
  readonly intDigits: string;
  readonly fracDigits: string;
};

export type DecimalParseResult =
  | { readonly ok: true; readonly value: DecimalParts }
  | { readonly ok: false; readonly kind: "empty" | "syntax" | "too-many-decimals" };

const DECIMAL_GRAMMAR = /^(-?)([0-9]+)(?:\.([0-9]+))?$/;

/**
 * Strict decimal grammar shared by parseMoney and parseRate. Checks in order: "" is `empty`, no grammar
 * match is `syntax`, more than `maxDecimals` fractional digits is `too-many-decimals` (decision D2).
 */
export function parseDecimal(s: string, maxDecimals: number): DecimalParseResult {
  if (s === "") return { ok: false, kind: "empty" };
  const match = DECIMAL_GRAMMAR.exec(s);
  if (match === null) return { ok: false, kind: "syntax" };
  const intDigits = match[2] ?? "";
  const fracDigits = match[3] ?? "";
  if (fracDigits.length > maxDecimals) return { ok: false, kind: "too-many-decimals" };
  return { ok: true, value: { negative: match[1] === "-", intDigits, fracDigits } };
}
