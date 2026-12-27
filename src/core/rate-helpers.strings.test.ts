// T013 Rate helpers: canonical decimal and percent strings and their round trips
// (SPEC.md § Money › Rate helpers, "Canonical string" and "Round trip"; acceptance criteria R4–R7).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Rate } from "./index.js";
import {
  parsePercent,
  parseRate,
  rateEquals,
  rateToDecimalString,
  rateToPercentString,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { unwrap } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  buildRate,
  canonicalString,
  exactOf,
  exactTimes100,
  fractionalDigits,
  isCanonical,
  rateRecipeArb,
  showRecipe,
} from "../../tests/helpers/rate.js";

/** parsePercent(s), ok value. */
const P = (s: string): Rate => unwrap(parsePercent(s));
/** parseRate(s), ok value. */
const R = (s: string): Rate => unwrap(parseRate(s));

/** The parseRate grammar the SPEC says both strings always match. */
const PARSE_GRAMMAR = /^-?[0-9]+(\.[0-9]+)?$/;

/** A large synthetic rate, 7 × 10^29, written as a string (Rates have no range limit). */
const LARGE = `7${"0".repeat(29)}`;
/** Negative zero with the maximum 18 decimals. */
const MINUS_ZERO_18 = `-0.${"0".repeat(18)}`;

/** Canonical strings: `-?(0|[1-9][0-9]*)(\.[0-9]*[1-9])?` with at most 18 decimals, never "-0". */
const canonicalStringArb: fc.Arbitrary<string> = fc
  .tuple(
    fc.boolean(),
    fc.oneof(fc.constant("0"), fc.stringMatching(/^[1-9][0-9]{0,24}$/)),
    fc.option(fc.stringMatching(/^[0-9]{0,17}[1-9]$/)),
  )
  .map(([neg, int, frac]) => `${neg ? "-" : ""}${int}${frac === null ? "" : `.${frac}`}`)
  .filter((s) => s !== "-0");

describe("R4 rateToDecimalString and rateToPercentString return the canonical form", () => {
  it.each([
    { call: 'R("007.500")', rate: () => R("007.500"), decimal: "7.5", percent: "750" },
    { call: 'R("-0.000")', rate: () => R("-0.000"), decimal: "0", percent: "0" },
    { call: 'R("-0")', rate: () => R("-0"), decimal: "0", percent: "0" },
    { call: 'R("1")', rate: () => R("1"), decimal: "1", percent: "100" },
    { call: 'R("-12.340")', rate: () => R("-12.340"), decimal: "-12.34", percent: "-1234" },
    { call: 'P("5.25")', rate: () => P("5.25"), decimal: "0.0525", percent: "5.25" },
    {
      call: 'P("0.000000000000000001")',
      rate: () => P("0.000000000000000001"),
      decimal: "0.00000000000000000001",
      percent: "0.000000000000000001",
    },
    { call: 'P("22")', rate: () => P("22"), decimal: "0.22", percent: "22" },
    { call: 'R("0.5")', rate: () => R("0.5"), decimal: "0.5", percent: "50" },
    { call: 'R("10")', rate: () => R("10"), decimal: "10", percent: "1000" },
    { call: 'P("-0.5")', rate: () => P("-0.5"), decimal: "-0.005", percent: "-0.5" },
    { call: "R(7 × 10^29)", rate: () => R(LARGE), decimal: LARGE, percent: `${LARGE}00` },
  ])("$call is $decimal / $percent", ({ rate, decimal, percent }) => {
    const r = rate();
    expect(rateToDecimalString(r)).toBe(decimal);
    expect(rateToPercentString(r)).toBe(percent);
  });

  it('zero is "0", never "-0", in every form it can be written', () => {
    for (const r of [R("0"), R("-0"), R("0.000"), R(MINUS_ZERO_18), P("-0"), P("00.00")]) {
      expect(rateToDecimalString(r)).toBe("0");
      expect(rateToPercentString(r)).toBe("0");
    }
  });

  it("both strings equal the canonical form of the exact value (property over parseRate, parsePercent, addRates, subtractRates)", () => {
    fc.assert(
      fc.property(rateRecipeArb, (recipe) => {
        const r = buildRate(recipe);
        const exact = exactOf(recipe);
        expect(rateToDecimalString(r), showRecipe(recipe)).toBe(canonicalString(exact));
        expect(rateToPercentString(r), showRecipe(recipe)).toBe(
          canonicalString(exactTimes100(exact)),
        );
      }),
    );
  });

  it('both strings match the parseRate grammar, are canonical (no leading or trailing zeros, no "-0", no exponent), and the percent string has at most 18 decimals (property)', () => {
    fc.assert(
      fc.property(rateRecipeArb, (recipe) => {
        const r = buildRate(recipe);
        const decimal = rateToDecimalString(r);
        const percent = rateToPercentString(r);
        for (const s of [decimal, percent]) {
          expect(s, showRecipe(recipe)).toMatch(PARSE_GRAMMAR);
          expect(isCanonical(s), `${showRecipe(recipe)} gave ${s}`).toBe(true);
        }
        expect(fractionalDigits(percent)).toBeLessThanOrEqual(18);
        expect(fractionalDigits(decimal)).toBeLessThanOrEqual(20);
      }),
    );
  });
});

describe("R5 parsePercent(rateToPercentString(r)) is ok and equals r for every Rate", () => {
  it('the 20-decimal rate P("0.000000000000000001") reads back through its percent string', () => {
    const r = P("0.000000000000000001");
    const back = parsePercent(rateToPercentString(r));
    expect(back.ok).toBe(true);
    expect(rateEquals(unwrap(back), r)).toBe(true);
  });

  it("round trip over rates from parseRate, parsePercent, addRates and subtractRates (property)", () => {
    fc.assert(
      fc.property(rateRecipeArb, (recipe) => {
        const r = buildRate(recipe);
        const back = parsePercent(rateToPercentString(r));
        expect(back.ok, showRecipe(recipe)).toBe(true);
        expect(rateEquals(unwrap(back), r), showRecipe(recipe)).toBe(true);
      }),
    );
  });
});

describe("R6 parseRate(rateToDecimalString(r)) equals r with at most 18 decimals, too-many-decimals otherwise", () => {
  it('parsePercent("0.000000000000000001") has a 20-decimal factor string that parseRate rejects with too-many-decimals', () => {
    const decimal = rateToDecimalString(P("0.000000000000000001"));
    expect(decimal).toBe("0.00000000000000000001");
    expect(parseRate(decimal)).toEqual({
      ok: false,
      error: { kind: "too-many-decimals", input: decimal },
    });
  });

  it("a 19-decimal factor string is also rejected with too-many-decimals", () => {
    const decimal = rateToDecimalString(P("1.00000000000000001"));
    expect(decimal).toBe("0.0100000000000000001");
    expect(parseRate(decimal)).toEqual({
      ok: false,
      error: { kind: "too-many-decimals", input: decimal },
    });
  });

  it("an 18-decimal factor string reads back", () => {
    const r = P("0.0000000000000001");
    const decimal = rateToDecimalString(r);
    expect(decimal).toBe("0.000000000000000001");
    expect(rateEquals(unwrap(parseRate(decimal)), r)).toBe(true);
  });

  it("round trip when the string has at most 18 decimals, too-many-decimals otherwise (property)", () => {
    fc.assert(
      fc.property(rateRecipeArb, (recipe) => {
        const r = buildRate(recipe);
        const decimal = rateToDecimalString(r);
        const back = parseRate(decimal);
        if (fractionalDigits(decimal) <= 18) {
          expect(back.ok, showRecipe(recipe)).toBe(true);
          expect(rateEquals(unwrap(back), r), showRecipe(recipe)).toBe(true);
        } else {
          expect(back, showRecipe(recipe)).toEqual({
            ok: false,
            error: { kind: "too-many-decimals", input: decimal },
          });
        }
      }),
    );
  });
});

describe("R7 a canonical string s is returned unchanged through parseRate and parsePercent", () => {
  it.each([
    "0",
    "1",
    "-1",
    "0.5",
    "-0.02",
    "7.5",
    "-12.34",
    "0.0525",
    "5.25",
    "1000",
    "0.000000000000000001",
  ])("%s", (s) => {
    expect(rateToDecimalString(R(s))).toBe(s);
    expect(rateToPercentString(P(s))).toBe(s);
  });

  it("rateToDecimalString(parseRate(s)) === s and rateToPercentString(parsePercent(s)) === s (property)", () => {
    fc.assert(
      fc.property(canonicalStringArb, (s) => {
        expect(rateToDecimalString(R(s))).toBe(s);
        expect(rateToPercentString(P(s))).toBe(s);
      }),
    );
  });
});
