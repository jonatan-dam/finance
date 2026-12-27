// Shared helpers for the Rate helper tests (src/core/rate-helpers.*.test.ts, T013).
// A rate is generated as a recipe (how to build it with the public API) and built inside the
// property, so a failing case shrinks to a readable recipe. The exact value of a recipe is computed
// here from its decimal strings in bigint: a test oracle that follows the SPEC, not the implementation.
import * as fc from "fast-check";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { Rate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { addRates, parsePercent, parseRate, subtractRates } from "../../src/core/index.js";
import { decimalToRational, formatScaled, rateStringArb, unwrap } from "./money.js";

// ---- Exact values: num / 10^scale ----

/** An exact decimal value num / 10^scale (scale ≥ 0). */
export type Exact = { readonly num: bigint; readonly scale: number };

function pow10(n: number): bigint {
  return 10n ** BigInt(n);
}

/** The exact value of a strict decimal string `-?[0-9]+(\.[0-9]+)?`. */
export function exactOfDecimal(s: string): Exact {
  const { num, den } = decimalToRational(s);
  return { num, scale: den.toString().length - 1 };
}

/** a and b brought to the same scale. */
function aligned(a: Exact, b: Exact): { an: bigint; bn: bigint; scale: number } {
  const scale = Math.max(a.scale, b.scale);
  return { an: a.num * pow10(scale - a.scale), bn: b.num * pow10(scale - b.scale), scale };
}

export function exactAdd(a: Exact, b: Exact): Exact {
  const { an, bn, scale } = aligned(a, b);
  return { num: an + bn, scale };
}

export function exactSubtract(a: Exact, b: Exact): Exact {
  const { an, bn, scale } = aligned(a, b);
  return { num: an - bn, scale };
}

export function exactCompare(a: Exact, b: Exact): -1 | 0 | 1 {
  const { an, bn } = aligned(a, b);
  return an < bn ? -1 : an > bn ? 1 : 0;
}

export function exactSign(a: Exact): -1 | 0 | 1 {
  return a.num < 0n ? -1 : a.num > 0n ? 1 : 0;
}

/** a × 100. */
export function exactTimes100(a: Exact): Exact {
  return a.scale >= 2
    ? { num: a.num, scale: a.scale - 2 }
    : { num: a.num * pow10(2 - a.scale), scale: 0 };
}

/**
 * The SPEC's canonical string of an exact value: optional "-", integer digits without leading zeros,
 * then "." and the fraction without trailing zeros only if the fraction is non-zero; "0" for zero.
 */
export function canonicalString(a: Exact): string {
  if (a.num === 0n) return "0";
  const full = formatScaled(a.num, a.scale);
  return full.includes(".") ? full.replace(/0+$/, "").replace(/\.$/, "") : full;
}

/** The number of fractional digits of a decimal string ("1" → 0, "-0.25" → 2). */
export function fractionalDigits(s: string): number {
  const dot = s.indexOf(".");
  return dot < 0 ? 0 : s.length - dot - 1;
}

/** The canonical form: `-?(0|[1-9][0-9]*)(\.[0-9]*[1-9])?`, and never "-0". */
export const CANONICAL = /^-?(0|[1-9][0-9]*)(\.[0-9]*[1-9])?$/;

export function isCanonical(s: string): boolean {
  return CANONICAL.test(s) && s !== "-0";
}

// ---- Recipes: how a Rate is built with the public API ----

export type RateRecipe =
  | { readonly kind: "parseRate"; readonly s: string }
  | { readonly kind: "parsePercent"; readonly s: string }
  | { readonly kind: "addRates"; readonly a: RateRecipe; readonly b: RateRecipe }
  | { readonly kind: "subtractRates"; readonly a: RateRecipe; readonly b: RateRecipe };

/** Builds the Rate a recipe describes, with parseRate, parsePercent, addRates and subtractRates. */
export function buildRate(r: RateRecipe): Rate {
  switch (r.kind) {
    case "parseRate":
      return unwrap(parseRate(r.s));
    case "parsePercent":
      return unwrap(parsePercent(r.s));
    case "addRates":
      return addRates(buildRate(r.a), buildRate(r.b));
    case "subtractRates":
      return subtractRates(buildRate(r.a), buildRate(r.b));
  }
}

/** The exact value of a recipe, from its decimal strings (parsePercent divides by 100 exactly). */
export function exactOf(r: RateRecipe): Exact {
  switch (r.kind) {
    case "parseRate":
      return exactOfDecimal(r.s);
    case "parsePercent": {
      const e = exactOfDecimal(r.s);
      return { num: e.num, scale: e.scale + 2 };
    }
    case "addRates":
      return exactAdd(exactOf(r.a), exactOf(r.b));
    case "subtractRates":
      return exactSubtract(exactOf(r.a), exactOf(r.b));
  }
}

/** A readable form of a recipe for failure messages: P("5") is parsePercent, R("0.1") is parseRate. */
export function showRecipe(r: RateRecipe): string {
  switch (r.kind) {
    case "parseRate":
      return `R("${r.s}")`;
    case "parsePercent":
      return `P("${r.s}")`;
    case "addRates":
      return `addRates(${showRecipe(r.a)}, ${showRecipe(r.b)})`;
    case "subtractRates":
      return `subtractRates(${showRecipe(r.a)}, ${showRecipe(r.b)})`;
  }
}

// ---- Arbitraries ----

/** Rate strings with large integer parts (up to 30 digits; Rates have no range limit) and 18 decimals. */
const largeRateStringArb: fc.Arbitrary<string> = fc
  .tuple(
    fc.boolean(),
    fc.stringMatching(/^[0-9]{5,30}$/),
    fc.option(fc.stringMatching(/^[0-9]{1,18}$/)),
  )
  .map(([neg, int, frac]) => `${neg ? "-" : ""}${int}${frac === null ? "" : `.${frac}`}`);

/** Strict rate-grammar strings: small, large, exactly 18 decimals, and zeros in several forms. */
export const anyRateStringArb: fc.Arbitrary<string> = fc.oneof(
  { weight: 4, arbitrary: rateStringArb },
  { weight: 1, arbitrary: largeRateStringArb },
  {
    weight: 1,
    arbitrary: fc
      .tuple(fc.boolean(), fc.stringMatching(/^[0-9]{1,3}$/), fc.stringMatching(/^[0-9]{17}[1-9]$/))
      .map(([neg, int, frac]) => `${neg ? "-" : ""}${int}.${frac}`),
  },
  {
    weight: 1,
    arbitrary: fc.constantFrom("0", "-0", "0.000", "-0.000", "00", "007.500", "-12.340"),
  },
);

/** A recipe from parseRate or parsePercent of one string (parsePercent gives up to 20 decimals). */
export const leafRecipeArb: fc.Arbitrary<RateRecipe> = fc.oneof(
  anyRateStringArb.map((s): RateRecipe => ({ kind: "parseRate", s })),
  anyRateStringArb.map((s): RateRecipe => ({ kind: "parsePercent", s })),
);

function combined(inner: fc.Arbitrary<RateRecipe>): fc.Arbitrary<RateRecipe> {
  return fc
    .tuple(fc.boolean(), inner, inner)
    .map(
      ([add, a, b]): RateRecipe =>
        add ? { kind: "addRates", a, b } : { kind: "subtractRates", a, b },
    );
}

const depthOneRecipeArb: fc.Arbitrary<RateRecipe> = fc.oneof(
  { weight: 2, arbitrary: leafRecipeArb },
  { weight: 1, arbitrary: combined(leafRecipeArb) },
);

/** A recipe over parseRate, parsePercent, addRates and subtractRates (up to two levels of sums). */
export const rateRecipeArb: fc.Arbitrary<RateRecipe> = fc.oneof(
  { weight: 3, arbitrary: leafRecipeArb },
  { weight: 2, arbitrary: combined(leafRecipeArb) },
  { weight: 1, arbitrary: combined(depthOneRecipeArb) },
);

/** Another recipe with the same exact value as `r` but a different representation. */
export function sameValueRecipeArb(r: RateRecipe): fc.Arbitrary<RateRecipe> {
  const variants: fc.Arbitrary<RateRecipe>[] = [
    fc.constant<RateRecipe>({ kind: "addRates", a: r, b: { kind: "parseRate", s: "0.000" } }),
    fc.constant<RateRecipe>({ kind: "addRates", a: { kind: "parsePercent", s: "-0" }, b: r }),
    leafRecipeArb.map(
      (z): RateRecipe => ({ kind: "subtractRates", a: { kind: "addRates", a: z, b: r }, b: z }),
    ),
  ];
  if (r.kind === "parseRate") {
    const factor = exactOfDecimal(r.s);
    // The same factor written as a percent, when that fits the grammar's 18 decimals.
    const percent = exactTimes100(factor);
    if (percent.scale <= 18) {
      variants.push(
        fc.constant<RateRecipe>({
          kind: "parsePercent",
          s: formatScaled(percent.num, percent.scale),
        }),
      );
    }
    // The same factor with trailing zeros, when that fits.
    if (factor.scale < 18) {
      variants.push(
        fc.integer({ min: 1, max: 18 - factor.scale }).map(
          (n): RateRecipe => ({
            kind: "parseRate",
            s: formatScaled(factor.num * pow10(n), factor.scale + n),
          }),
        ),
      );
    }
  }
  return fc.oneof(...variants);
}

/** Pairs of recipes, half of them with equal values in different representations. */
export const recipePairArb: fc.Arbitrary<readonly [RateRecipe, RateRecipe]> = fc.oneof(
  fc.tuple(rateRecipeArb, rateRecipeArb),
  rateRecipeArb.chain((a) => sameValueRecipeArb(a).map((b) => [a, b] as const)),
);
