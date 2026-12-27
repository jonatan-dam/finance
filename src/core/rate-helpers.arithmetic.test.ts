// T013 Rate helpers: exact sum and difference, comparison, sign, maximum and minimum
// (SPEC.md § Money › Rate helpers; acceptance criteria R1, R2, R3 and the property-test invariants).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Rate } from "./index.js";
import {
  addRates,
  compareRates,
  maxRate,
  minRate,
  parsePercent,
  parseRate,
  rateEquals,
  rateSign,
  rateToDecimalString,
  rateToPercentString,
  subtractRates,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { unwrap } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  buildRate,
  canonicalString,
  exactCompare,
  exactOf,
  exactSign,
  exactTimes100,
  type RateRecipe,
  rateRecipeArb,
  recipePairArb,
  showRecipe,
} from "../../tests/helpers/rate.js";

/** parsePercent(s), ok value. */
const P = (s: string): Rate => unwrap(parsePercent(s));
/** parseRate(s), ok value. */
const R = (s: string): Rate => unwrap(parseRate(s));

/** The exact value of a built Rate, checked through both canonical strings against the oracle. */
function expectValue(rate: Rate, recipe: RateRecipe): void {
  const exact = exactOf(recipe);
  expect(rateToDecimalString(rate), showRecipe(recipe)).toBe(canonicalString(exact));
  expect(rateToPercentString(rate), showRecipe(recipe)).toBe(canonicalString(exactTimes100(exact)));
}

describe("R1 addRates and subtractRates return the exact sum and difference", () => {
  it.each([
    {
      call: 'addRates(P("5"), P("2"))',
      rate: () => addRates(P("5"), P("2")),
      decimal: "0.07",
      percent: "7",
    },
    {
      call: 'addRates(R("0.1"), R("0.2"))',
      rate: () => addRates(R("0.1"), R("0.2")),
      decimal: "0.3",
      percent: "30",
    },
    {
      call: 'addRates(P("-1.5"), P("1.5"))',
      rate: () => addRates(P("-1.5"), P("1.5")),
      decimal: "0",
      percent: "0",
    },
    {
      call: 'subtractRates(P("5"), P("7"))',
      rate: () => subtractRates(P("5"), P("7")),
      decimal: "-0.02",
      percent: "-2",
    },
  ])("$call is $decimal / $percent", ({ rate, decimal, percent }) => {
    const r = rate();
    expect(rateToDecimalString(r)).toBe(decimal);
    expect(rateToPercentString(r)).toBe(percent);
  });

  it('addRates(P("-1.5"), P("1.5")) has rateSign 0', () => {
    expect(rateSign(addRates(P("-1.5"), P("1.5")))).toBe(0);
  });

  it('0.1 + 0.2 equals parseRate("0.3") exactly (no floating point)', () => {
    expect(rateEquals(addRates(R("0.1"), R("0.2")), R("0.3"))).toBe(true);
  });

  it("sums of 20-decimal and large rates keep every digit", () => {
    const tiny = P("0.000000000000000001"); // 10^-20
    expect(rateToDecimalString(addRates(tiny, tiny))).toBe("0.00000000000000000002");
    const large = `7${"0".repeat(29)}`; // 7 × 10^29: Rates have no range limit
    expect(rateToDecimalString(addRates(R(large), tiny))).toBe(`${large}.00000000000000000001`);
    expect(rateToDecimalString(subtractRates(R("1"), tiny))).toBe("0.99999999999999999999");
  });

  it("addRates and subtractRates of rates from parseRate, parsePercent and earlier results equal the exact sum (property)", () => {
    fc.assert(
      fc.property(rateRecipeArb, rateRecipeArb, (a, b) => {
        const ra = buildRate(a);
        const rb = buildRate(b);
        expectValue(addRates(ra, rb), { kind: "addRates", a, b });
        expectValue(subtractRates(ra, rb), { kind: "subtractRates", a, b });
      }),
    );
  });

  it("addRates is commutative and associative; adding zero and subtracting then adding back return the same value (property)", () => {
    fc.assert(
      fc.property(rateRecipeArb, rateRecipeArb, rateRecipeArb, (a, b, c) => {
        const [ra, rb, rc] = [buildRate(a), buildRate(b), buildRate(c)];
        expect(rateEquals(addRates(ra, rb), addRates(rb, ra))).toBe(true);
        expect(rateEquals(addRates(addRates(ra, rb), rc), addRates(ra, addRates(rb, rc)))).toBe(
          true,
        );
        expect(rateEquals(addRates(ra, R("0")), ra)).toBe(true);
        expect(rateEquals(addRates(subtractRates(ra, rb), rb), ra)).toBe(true);
        expect(rateSign(subtractRates(ra, ra))).toBe(0);
      }),
    );
  });

  it("addRates and subtractRates do not change their arguments", () => {
    const a = P("5");
    const b = P("2");
    addRates(a, b);
    subtractRates(a, b);
    expect(rateToPercentString(a)).toBe("5");
    expect(rateToPercentString(b)).toBe("2");
  });
});

describe("R2 compareRates, rateEquals and rateSign agree with the exact value, independent of representation", () => {
  it('parseRate("0.5"), parseRate("0.50") and parsePercent("50") are all equal', () => {
    const forms = [R("0.5"), R("0.50"), P("50")];
    for (const a of forms) {
      for (const b of forms) {
        expect(compareRates(a, b)).toBe(0);
        expect(rateEquals(a, b)).toBe(true);
      }
    }
  });

  it('compareRates(R("0.5"), R("0.50")) is 0 and rateEquals(R("0.5"), P("50")) is true', () => {
    expect(compareRates(R("0.5"), R("0.50"))).toBe(0);
    expect(rateEquals(R("0.5"), P("50"))).toBe(true);
  });

  it('compareRates(P("8"), R("0.09")) is -1, and 1 the other way round', () => {
    expect(compareRates(P("8"), R("0.09"))).toBe(-1);
    expect(compareRates(R("0.09"), P("8"))).toBe(1);
    expect(rateEquals(P("8"), R("0.09"))).toBe(false);
  });

  it.each([
    { s: 'R("-0.000000000000000001")', rate: () => R("-0.000000000000000001"), sign: -1 },
    { s: 'R("-0")', rate: () => R("-0"), sign: 0 },
    { s: 'R("0")', rate: () => R("0"), sign: 0 },
    { s: 'R("-0.000")', rate: () => R("-0.000"), sign: 0 },
    { s: 'P("0.01")', rate: () => P("0.01"), sign: 1 },
    { s: 'P("0.000000000000000001")', rate: () => P("0.000000000000000001"), sign: 1 },
    { s: 'P("-0.000000000000000001")', rate: () => P("-0.000000000000000001"), sign: -1 },
  ])("rateSign($s) is $sign", ({ rate, sign }) => {
    expect(rateSign(rate())).toBe(sign);
  });

  it("rates that differ only in the 20th decimal compare by that digit", () => {
    const a = P("5.000000000000000001");
    const b = P("5.000000000000000002");
    expect(compareRates(a, b)).toBe(-1);
    expect(compareRates(b, a)).toBe(1);
    expect(rateEquals(a, b)).toBe(false);
  });

  it("compareRates and rateSign equal the exact comparison and sign (property)", () => {
    fc.assert(
      fc.property(recipePairArb, ([a, b]) => {
        const [ra, rb] = [buildRate(a), buildRate(b)];
        const expected = exactCompare(exactOf(a), exactOf(b));
        const label = `${showRecipe(a)} vs ${showRecipe(b)}`;
        expect(compareRates(ra, rb), label).toBe(expected);
        expect(rateEquals(ra, rb), label).toBe(expected === 0);
        expect(rateSign(ra), showRecipe(a)).toBe(exactSign(exactOf(a)));
      }),
    );
  });

  it("compareRates is antisymmetric, equals the sign of the difference, and rateEquals ⇔ compareRates = 0 (property)", () => {
    fc.assert(
      fc.property(recipePairArb, ([a, b]) => {
        const [ra, rb] = [buildRate(a), buildRate(b)];
        const ab = compareRates(ra, rb);
        // `|| 0` turns -0 into 0: toBe uses Object.is, which tells 0 and -0 apart.
        expect(compareRates(rb, ra)).toBe((-ab || 0) as -1 | 0 | 1);
        expect(ab).toBe(rateSign(subtractRates(ra, rb)));
        expect(rateEquals(ra, rb)).toBe(ab === 0);
        expect(rateEquals(ra, rb)).toBe(rateEquals(rb, ra));
      }),
    );
  });

  it("compareRates is a total order: reflexive and transitive (property)", () => {
    fc.assert(
      fc.property(rateRecipeArb, rateRecipeArb, rateRecipeArb, (a, b, c) => {
        const [ra, rb, rc] = [buildRate(a), buildRate(b), buildRate(c)];
        expect(compareRates(ra, ra)).toBe(0);
        if (compareRates(ra, rb) <= 0 && compareRates(rb, rc) <= 0) {
          expect(compareRates(ra, rc)).toBeLessThanOrEqual(0);
        }
      }),
    );
  });

  it("rateEquals ⇔ equal decimal strings ⇔ equal percent strings (property)", () => {
    fc.assert(
      fc.property(recipePairArb, ([a, b]) => {
        const [ra, rb] = [buildRate(a), buildRate(b)];
        const equal = rateEquals(ra, rb);
        expect(rateToDecimalString(ra) === rateToDecimalString(rb)).toBe(equal);
        expect(rateToPercentString(ra) === rateToPercentString(rb)).toBe(equal);
      }),
    );
  });
});

describe("R3 maxRate/minRate return the argument with the largest/smallest value, the earliest on ties", () => {
  it('maxRate(addRates(P("5"), P("2")), P("8")) is "8" percent, and the second argument itself', () => {
    const eight = P("8");
    const result = maxRate(addRates(P("5"), P("2")), eight);
    expect(rateToPercentString(result)).toBe("8");
    expect(result).toBe(eight);
  });

  it('maxRate(addRates(P("7"), P("2")), P("8")) is "9" percent, and the first argument itself', () => {
    const nine = addRates(P("7"), P("2"));
    const result = maxRate(nine, P("8"));
    expect(rateToPercentString(result)).toBe("9");
    expect(result).toBe(nine);
  });

  it('maxRate(R("0.5"), R("0.50")) and minRate of the same are the first argument (===)', () => {
    const first = R("0.5");
    const second = R("0.50");
    expect(maxRate(first, second)).toBe(first);
    expect(minRate(first, second)).toBe(first);
    expect(maxRate(second, first)).toBe(second);
  });

  it('minRate(P("3"), P("-1"), P("2")) is "-1" percent, and the second argument itself', () => {
    const minusOne = P("-1");
    const result = minRate(P("3"), minusOne, P("2"));
    expect(rateToPercentString(result)).toBe("-1");
    expect(result).toBe(minusOne);
  });

  it("with a tie for the extreme value after a smaller one, the earliest tied argument is returned", () => {
    const low = P("1");
    const highA = P("9");
    const highB = R("0.09");
    const highC = R("0.090");
    expect(maxRate(low, highA, highB, highC)).toBe(highA);
    expect(minRate(highA, low, P("1.0"), R("0.01"))).toBe(low);
  });

  it("maxRate(r) and minRate(r) return r itself", () => {
    const r = P("5.25");
    expect(maxRate(r)).toBe(r);
    expect(minRate(r)).toBe(r);
  });

  it("maxRate() and minRate() with no arguments throw RangeError", () => {
    // @ts-expect-error maxRate needs at least one argument; the runtime check is what is tested here.
    expect(() => maxRate()).toThrow(RangeError);
    // @ts-expect-error minRate needs at least one argument; the runtime check is what is tested here.
    expect(() => minRate()).toThrow(RangeError);
  });

  it("maxRate/minRate return the first argument with the largest/smallest exact value, as the same object (property)", () => {
    fc.assert(
      fc.property(
        // Lists of 1–6 rates; in half of them, earlier values are repeated later in another
        // representation, so ties for the extreme value are common.
        fc.oneof(
          fc.array(rateRecipeArb, { minLength: 1, maxLength: 6 }),
          fc
            .array(recipePairArb, { minLength: 1, maxLength: 3 })
            .map((pairs) => [...pairs.map(([a]) => a), ...pairs.map(([, b]) => b)]),
        ),
        (all) => {
          const rates = all.map(buildRate);
          const exacts = all.map(exactOf);
          let maxIndex = 0;
          let minIndex = 0;
          exacts.forEach((e, i) => {
            const maxE = exacts[maxIndex];
            const minE = exacts[minIndex];
            if (maxE && exactCompare(e, maxE) > 0) maxIndex = i;
            if (minE && exactCompare(e, minE) < 0) minIndex = i;
          });
          const [first, ...rest] = rates as [Rate, ...Rate[]];
          const max = maxRate(first, ...rest);
          const min = minRate(first, ...rest);
          expect(max).toBe(rates[maxIndex]);
          expect(min).toBe(rates[minIndex]);
          for (const r of rates) {
            expect(compareRates(max, r)).toBeGreaterThanOrEqual(0);
            expect(compareRates(min, r)).toBeLessThanOrEqual(0);
          }
        },
      ),
    );
  });
});
