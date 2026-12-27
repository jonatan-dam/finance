// T001 Money: rates, percentages and rounding (SPEC.md § Money, rounding definitions;
// acceptance criteria 10–14 and the bigint criterion).
import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Money, Rate, RateParseError, RoundingMode } from "./index.js";
import {
  addPercent,
  multiply,
  negate,
  ore,
  parsePercent,
  parseRate,
  percentOf,
  removePercent,
  roundTo,
  ZERO,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  decimalLikeStringArb,
  decimalToRational,
  expectedMoney,
  formatScaled,
  MAX,
  MAX_BIG,
  MODES,
  modeArb,
  orRangeError,
  rateStringArb,
  roundDiv,
  safeIntArb,
  unwrap,
} from "../../tests/helpers/money.js";

// ---- Fixture: the SPEC's rounding table ----

type RoundingRow = { exact: string; exactTenths: number } & Record<RoundingMode, number>;
const roundingTable = JSON.parse(
  readFileSync(new URL("../../fixtures/core/money-rounding-table.json", import.meta.url), "utf8"),
) as { _synthetic: boolean; rows: RoundingRow[] };

/** One test case per (row, mode) of the rounding table. */
const roundingCases = roundingTable.rows.flatMap((row) =>
  MODES.map((mode) => ({ exact: row.exact, tenths: row.exactTenths, mode, expected: row[mode] })),
);

const RATE_GRAMMAR = /^-?[0-9]+(\.[0-9]{1,18})?$/;

function allowedRateErrorKind(s: string): RateParseError["kind"] {
  if (s === "") return "empty";
  if (/^-?[0-9]+\.[0-9]{19,}$/.test(s)) return "too-many-decimals";
  return "syntax";
}

/** s ÷ 100 as a decimal string, by moving the point two places left ("22" → "0.22", "-12.5" → "-0.125"). */
function shiftLeftTwo(s: string): string {
  const negative = s.startsWith("-");
  const [intPart = "", frac = ""] = s.replace(/^-/, "").split(".");
  const fracLength = frac.length + 2;
  const digits = `${intPart}${frac}`.padStart(fracLength + 1, "0");
  const shifted = `${digits.slice(0, -fracLength)}.${digits.slice(-fracLength)}`;
  return negative ? `-${shifted}` : shifted;
}

const PROBES = [1, -1, 7, 100, 12345, -98765, 1_000_000_007, MAX, -MAX];

/** Two Rates are the same if multiply gives the same result for every probe amount and mode. */
function expectSameRate(a: Rate, b: Rate): void {
  for (const n of PROBES) {
    for (const mode of MODES) {
      expect(orRangeError(() => multiply(ore(n), a, mode))).toBe(
        orRangeError(() => multiply(ore(n), b, mode)),
      );
    }
  }
}

/** ⌊MAX ÷ 10⌋, computed exactly: MAX × 0.1 lies between this and the next integer. */
const MAX_TENTH_FLOOR = Number(MAX_BIG / 10n);

describe("the rounding table fixture", () => {
  it('carries "_synthetic": true and one row per SPEC table row', () => {
    expect(roundingTable._synthetic).toBe(true);
    expect(roundingTable.rows.map((r) => r.exact)).toEqual([
      "2.5",
      "3.5",
      "-2.5",
      "2.4",
      "-2.6",
      "4",
    ]);
  });
});

describe("parseRate and parsePercent accept exactly -?[0-9]+(.[0-9]{1,18})?", () => {
  it.each(["0.22", "1.5", "0", "-0", "-0.5", "007", "0.000000000000000001", "1".repeat(30)])(
    "parseRate(%j) and parsePercent(%j) are ok",
    (s) => {
      expect(parseRate(s).ok).toBe(true);
      expect(parsePercent(s).ok).toBe(true);
    },
  );

  it.each([
    ["", "empty"],
    [`0.${"0".repeat(18)}1`, "too-many-decimals"],
    [`-1.${"5".repeat(19)}`, "too-many-decimals"],
    [" 0.22", "syntax"],
    ["0.22 ", "syntax"],
    ["+0.22", "syntax"],
    ["0,22", "syntax"],
    ["1 000", "syntax"],
    ["1e-2", "syntax"],
    [".5", "syntax"],
    ["5.", "syntax"],
    ["NaN", "syntax"],
    ["Infinity", "syntax"],
    ["22%", "syntax"],
    ["-", "syntax"],
  ])("parseRate(%j) and parsePercent(%j) are error %s carrying the input", (input, kind) => {
    expect(parseRate(input)).toEqual({ ok: false, error: { kind, input } });
    expect(parsePercent(input)).toEqual({ ok: false, error: { kind, input } });
  });

  it("are ok exactly for the grammar, with no out-of-range error (property)", () => {
    fc.assert(
      fc.property(decimalLikeStringArb, (s) => {
        for (const r of [parseRate(s), parsePercent(s)]) {
          expect(r.ok).toBe(RATE_GRAMMAR.test(s));
          if (!r.ok) {
            expect(r.error).toEqual({ kind: allowedRateErrorKind(s), input: s });
          }
        }
      }),
    );
  });

  it("parseRate gives the exact decimal value: multiply(m, parseRate(s)) is the rounded exact product (property)", () => {
    fc.assert(
      fc.property(safeIntArb, rateStringArb, modeArb, (n, s, mode) => {
        const { num, den } = decimalToRational(s);
        expect(orRangeError(() => multiply(ore(n), unwrap(parseRate(s)), mode))).toBe(
          expectedMoney(roundDiv(BigInt(n) * num, den, mode)),
        );
      }),
    );
  });
});

describe("parsePercent(s) equals parseRate of s divided by 100 exactly", () => {
  it('parsePercent("22") is the same Rate as parseRate("0.22") (synthetic example)', () => {
    expectSameRate(unwrap(parsePercent("22")), unwrap(parseRate("0.22")));
  });

  it("parsePercent(s) is the same Rate as parseRate(s ÷ 100) whenever s ÷ 100 has at most 18 decimals (property)", () => {
    const percentArb = rateStringArb.filter((s) => (s.split(".")[1] ?? "").length <= 16);
    fc.assert(
      fc.property(percentArb, (s) => {
        expectSameRate(unwrap(parsePercent(s)), unwrap(parseRate(shiftLeftTwo(s))));
      }),
      { numRuns: 50 },
    );
  });

  it("multiply(m, parsePercent(s)) is the rounded exact value m × s ÷ 100, also with 17–18 decimals (property)", () => {
    fc.assert(
      fc.property(safeIntArb, rateStringArb, modeArb, (n, s, mode) => {
        const { num, den } = decimalToRational(s);
        expect(orRangeError(() => multiply(ore(n), unwrap(parsePercent(s)), mode))).toBe(
          expectedMoney(roundDiv(BigInt(n) * num, den * 100n, mode)),
        );
      }),
    );
  });
});

describe("each of the five modes gives the SPEC rounding table for multiply, addPercent, removePercent, percentOf and roundTo", () => {
  it.each(roundingCases)("multiply: exact $exact with $mode → $expected", (c) => {
    // The bigint reference used by the property tests agrees with the SPEC table.
    expect(roundDiv(BigInt(c.tenths), 10n, c.mode)).toBe(BigInt(c.expected));
    // ore(10x) × 0.1 = x
    expect(multiply(ore(c.tenths), unwrap(parseRate("0.1")), c.mode)).toBe(c.expected);
  });

  it.each(roundingCases)("addPercent: exact $exact with $mode → $expected", (c) => {
    // ore(10x) × (1 − 0.9) = x
    expect(addPercent(ore(c.tenths), unwrap(parsePercent("-90")), c.mode)).toBe(c.expected);
  });

  it.each(roundingCases)("removePercent: exact $exact with $mode → $expected", (c) => {
    // ore(10x) ÷ (1 + 9) = x
    expect(removePercent(ore(c.tenths), unwrap(parsePercent("900")), c.mode)).toBe(c.expected);
  });

  it.each(roundingCases)("percentOf with 0 decimals: exact $exact with $mode → $expected", (c) => {
    // 10x ÷ 1000 × 100 = x
    expect(percentOf(ore(c.tenths), ore(1000), 0, c.mode)).toEqual({
      ok: true,
      value: String(c.expected),
    });
  });

  it.each(roundingCases)(
    "roundTo step 10: exact $exact steps with $mode → $expected steps",
    (c) => {
      // ore(10x) ÷ 10 = x steps
      expect(roundTo(ore(c.tenths), 10, c.mode)).toBe(c.expected * 10);
    },
  );
});

describe("multiply, addPercent, removePercent, percentOf and roundTo: synthetic examples", () => {
  it("multiply(ore(10000), parsePercent(25), half-even) is 2500", () => {
    expect(multiply(ore(10000), unwrap(parsePercent("25")), "half-even")).toBe(2500);
  });

  it.each([
    ["half-away-from-zero", 167],
    ["half-even", 166],
    ["floor", 166],
    ["ceil", 167],
    ["toward-zero", 166],
  ] as const)("multiply(ore(333), parseRate(0.5), %s) is %i (exact 166.5)", (mode, expected) => {
    expect(multiply(ore(333), unwrap(parseRate("0.5")), mode)).toBe(expected);
  });

  it("multiply(ore(-333), parseRate(0.5), half-away-from-zero) is -167", () => {
    expect(multiply(ore(-333), unwrap(parseRate("0.5")), "half-away-from-zero")).toBe(-167);
  });

  it("multiply(ore(100000), parsePercent(5.25), half-even) is 5250", () => {
    expect(multiply(ore(100000), unwrap(parsePercent("5.25")), "half-even")).toBe(5250);
  });

  it("addPercent(ore(10000), parsePercent(25), half-even) is 12500", () => {
    expect(addPercent(ore(10000), unwrap(parsePercent("25")), "half-even")).toBe(12500);
  });

  it("removePercent(ore(12500), parsePercent(25), half-even) is 10000", () => {
    expect(removePercent(ore(12500), unwrap(parsePercent("25")), "half-even")).toBe(10000);
  });

  it("removePercent(ore(1), parsePercent(25), half-even) is 1 (exact 0.8)", () => {
    expect(removePercent(ore(1), unwrap(parsePercent("25")), "half-even")).toBe(1);
  });

  it.each([
    [2500, 10000, 2, "half-even", "25.00"],
    [1, 3, 2, "half-even", "33.33"],
    [-1, 3, 0, "half-away-from-zero", "-33"],
  ] as const)(
    "percentOf(ore(%i), ore(%i), %i, %s) is ok %j",
    (part, whole, decimals, mode, expected) => {
      expect(percentOf(ore(part), ore(whole), decimals, mode)).toEqual({
        ok: true,
        value: expected,
      });
    },
  );

  it("percentOf(ore(1), ZERO, 2, half-even) is error zero-whole", () => {
    expect(percentOf(ore(1), ZERO, 2, "half-even")).toEqual({
      ok: false,
      error: { kind: "zero-whole" },
    });
  });

  it.each([
    [12350, 100, "half-even", 12400],
    [12250, 100, "half-even", 12200],
    [12250, 100, "half-away-from-zero", 12300],
    [-12250, 100, "floor", -12300],
  ] as const)("roundTo(ore(%i), %i, %s) is %i", (m, step, mode, expected) => {
    expect(roundTo(ore(m), step, mode)).toBe(expected);
  });
});

describe("rate functions compute the exact rational result and round it once (properties against a bigint reference)", () => {
  it("addPercent(m, pct) is m × (1 + pct) rounded once", () => {
    fc.assert(
      fc.property(safeIntArb, rateStringArb, modeArb, (n, s, mode) => {
        const { num, den } = decimalToRational(s);
        expect(orRangeError(() => addPercent(ore(n), unwrap(parseRate(s)), mode))).toBe(
          expectedMoney(roundDiv(BigInt(n) * (den + num), den, mode)),
        );
      }),
    );
  });

  it("removePercent(m, pct) is m ÷ (1 + pct) rounded once, and throws RangeError when 1 + pct = 0", () => {
    fc.assert(
      fc.property(safeIntArb, rateStringArb, modeArb, (n, s, mode) => {
        const { num, den } = decimalToRational(s);
        const expected =
          den + num === 0n
            ? "RangeError"
            : expectedMoney(roundDiv(BigInt(n) * den, den + num, mode));
        expect(orRangeError(() => removePercent(ore(n), unwrap(parseRate(s)), mode))).toBe(
          expected,
        );
      }),
    );
  });

  it("percentOf(part, whole, d) is part ÷ whole × 100 rounded once to d decimals", () => {
    fc.assert(
      fc.property(
        safeIntArb,
        safeIntArb.filter((n) => n !== 0),
        fc.integer({ min: 0, max: 10 }),
        modeArb,
        (part, whole, decimals, mode) => {
          const numerator = BigInt(part) * 100n * 10n ** BigInt(decimals);
          const scaled = roundDiv(numerator, BigInt(whole), mode);
          // A negative exact value that rounds to zero is left out: see SPEC-QUESTION ("0" or "-0").
          fc.pre(!(scaled === 0n && numerator !== 0n && part < 0 !== whole < 0));
          expect(percentOf(ore(part), ore(whole), decimals, mode)).toEqual({
            ok: true,
            value: formatScaled(scaled, decimals),
          });
        },
      ),
    );
  });

  it("roundTo(m, step) is m ÷ step rounded once, times step; a multiple of step; roundTo(m, 1) = m", () => {
    const stepArb = fc.oneof(
      fc.integer({ min: 1, max: 1000 }),
      fc.constantFrom(1, 10, 100, 1000, MAX),
      fc.maxSafeInteger().map((n) => Math.abs(n) || 1),
    );
    fc.assert(
      fc.property(safeIntArb, stepArb, modeArb, (n, step, mode) => {
        const result = orRangeError(() => roundTo(ore(n), step, mode));
        expect(result).toBe(expectedMoney(roundDiv(BigInt(n), BigInt(step), mode) * BigInt(step)));
        // Math.abs: JavaScript % gives -0 for an exact negative multiple, and toBe(0) rejects -0.
        if (result !== "RangeError") expect(Math.abs(result % step)).toBe(0);
        expect(roundTo(ore(n), 1, mode)).toBe(n === 0 ? 0 : n);
      }),
    );
  });
});

describe("rounding invariants for every mode (SPEC property-test invariants)", () => {
  it("floor ≤ x ≤ ceil within 1 øre, toward-zero is floor for x ≥ 0 and ceil for x < 0, half modes within ½ øre", () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e12, max: 1e12 }), rateStringArb, (n, s) => {
        const rate = unwrap(parseRate(s));
        const { num, den } = decimalToRational(s);
        const exactNum = BigInt(n) * num; // the exact value x is exactNum / den
        const r = (mode: RoundingMode) => orRangeError(() => multiply(ore(n), rate, mode));
        const floor = r("floor");
        const ceil = r("ceil");
        fc.pre(floor !== "RangeError" && ceil !== "RangeError");
        expect(BigInt(floor) * den <= exactNum).toBe(true);
        expect(exactNum <= BigInt(ceil) * den).toBe(true);
        expect(ceil - floor).toBeLessThanOrEqual(1);
        expect(r("toward-zero")).toBe(exactNum >= 0n ? floor : ceil);
        for (const mode of ["half-away-from-zero", "half-even"] as const) {
          const half = r(mode);
          expect(half === floor || half === ceil).toBe(true);
          const twiceDistance = 2n * (BigInt(half === "RangeError" ? 0 : half) * den - exactNum);
          expect(twiceDistance <= den && twiceDistance >= -den).toBe(true);
        }
      }),
    );
  });

  it("an exact result is returned unchanged in every mode", () => {
    for (const mode of MODES) {
      expect(multiply(ore(10000), unwrap(parseRate("0.25")), mode)).toBe(2500);
      expect(addPercent(ore(10000), unwrap(parsePercent("25")), mode)).toBe(12500);
      expect(removePercent(ore(12500), unwrap(parsePercent("25")), mode)).toBe(10000);
      expect(percentOf(ore(2500), ore(10000), 2, mode)).toEqual({ ok: true, value: "25.00" });
      expect(roundTo(ore(12300), 100, mode)).toBe(12300);
    }
  });

  it("multiply by 1 is the identity, by 0 is 0, and half-away-from-zero is symmetric under negation (property)", () => {
    fc.assert(
      fc.property(safeIntArb, rateStringArb, modeArb, (n, s, mode) => {
        const m = ore(n);
        expect(multiply(m, unwrap(parseRate("1")), mode)).toBe(m);
        expect(Object.is(multiply(m, unwrap(parseRate("0")), mode), 0)).toBe(true);
        const rate = unwrap(parseRate(s));
        const direct = orRangeError(() => multiply(negate(m), rate, "half-away-from-zero"));
        const mirrored = orRangeError(() => negate(multiply(m, rate, "half-away-from-zero")));
        expect(direct).toBe(mirrored);
      }),
    );
  });
});

describe("rate arithmetic is exact near the safe limit (no floating point on amounts)", () => {
  it("multiply(MAX, 0.999999999999999999) keeps the 18th decimal of the rate", () => {
    const rate = unwrap(parseRate("0.999999999999999999"));
    // exact: MAX − MAX × 10^-18, about MAX − 0.009: floor MAX − 1, nearest and ceil MAX
    expect(multiply(ore(MAX), rate, "floor")).toBe(MAX - 1);
    expect(multiply(ore(MAX), rate, "toward-zero")).toBe(MAX - 1);
    expect(multiply(ore(MAX), rate, "ceil")).toBe(MAX);
    expect(multiply(ore(MAX), rate, "half-even")).toBe(MAX);
  });

  it("multiply(MAX, 1.000000000000000001) rounds down to MAX and throws RangeError when rounding up", () => {
    const rate = unwrap(parseRate("1.000000000000000001"));
    expect(multiply(ore(MAX), rate, "floor")).toBe(MAX);
    expect(multiply(ore(MAX), rate, "half-away-from-zero")).toBe(MAX);
    expect(() => multiply(ore(MAX), rate, "ceil")).toThrow(RangeError);
  });

  it("multiply(±MAX, 0.1) is exact to the øre (exact value ends in .1)", () => {
    const rate = unwrap(parseRate("0.1"));
    expect(multiply(ore(MAX), rate, "floor")).toBe(MAX_TENTH_FLOOR);
    expect(multiply(ore(MAX), rate, "ceil")).toBe(MAX_TENTH_FLOOR + 1);
    expect(multiply(ore(-MAX), rate, "floor")).toBe(-(MAX_TENTH_FLOOR + 1));
    expect(multiply(ore(-MAX), rate, "half-even")).toBe(-MAX_TENTH_FLOOR);
  });

  it("a percent with 18 decimals is kept exactly: MAX × 10^-20 rounds to 1 øre up and 0 down", () => {
    const tiny = unwrap(parsePercent("0.000000000000000001"));
    expect(multiply(ore(MAX), tiny, "ceil")).toBe(1);
    expect(Object.is(multiply(ore(MAX), tiny, "floor"), 0)).toBe(true);
    expect(multiply(ore(-MAX), tiny, "floor")).toBe(-1);
    expect(Object.is(multiply(ore(-MAX), tiny, "ceil"), 0)).toBe(true);
  });

  it("results outside the safe range throw RangeError", () => {
    expect(() => multiply(ore(MAX), unwrap(parseRate("2")), "floor")).toThrow(RangeError);
    expect(() => addPercent(ore(MAX), unwrap(parsePercent("1")), "floor")).toThrow(RangeError);
    expect(() => removePercent(ore(MAX), unwrap(parsePercent("-50")), "floor")).toThrow(RangeError);
    expect(() => roundTo(ore(MAX), 2, "ceil")).toThrow(RangeError);
  });

  it("results at the limit are returned", () => {
    expect(addPercent(ore(MAX), unwrap(parsePercent("0")), "floor")).toBe(MAX);
    expect(roundTo(ore(MAX), 2, "floor")).toBe(MAX - 1);
    expect(roundTo(ore(1), MAX, "ceil")).toBe(MAX);
    expect(percentOf(ore(MAX), ore(1), 0, "floor")).toEqual({
      ok: true,
      value: (MAX_BIG * 100n).toString(),
    });
    expect(percentOf(ore(1), ore(MAX), 10, "ceil")).toEqual({ ok: true, value: "0.0000000001" });
    expect(percentOf(ore(1), ore(MAX), 10, "floor")).toEqual({ ok: true, value: "0.0000000000" });
  });
});

describe("no function that rounds has a default mode", () => {
  it("omitting the mode is a type error (checked by tsc), and the named mode is the one used", () => {
    const half = unwrap(parseRate("0.5"));
    // Compiled by `pnpm typecheck` but never called: each line must be a type error.
    const omittedModes = (m: Money): void => {
      // @ts-expect-error multiply needs a rounding mode
      multiply(m, half);
      // @ts-expect-error addPercent needs a rounding mode
      addPercent(m, half);
      // @ts-expect-error removePercent needs a rounding mode
      removePercent(m, half);
      // @ts-expect-error percentOf needs a rounding mode
      percentOf(m, m, 2);
      // @ts-expect-error roundTo needs a rounding mode
      roundTo(m, 100);
    };
    expect(typeof omittedModes).toBe("function");
    expect(multiply(ore(5), half, "floor")).toBe(2);
    expect(multiply(ore(5), half, "ceil")).toBe(3);
  });
});

describe("removePercent, percentOf and roundTo reject invalid structural arguments", () => {
  it.each(["-100", "-100.000"])(
    "removePercent with parsePercent(%j), so 1 + pct = 0, throws RangeError",
    (s) => {
      for (const mode of MODES) {
        expect(() => removePercent(ore(10000), unwrap(parsePercent(s)), mode)).toThrow(RangeError);
      }
    },
  );

  it("removePercent with parseRate(-1), so 1 + pct = 0, throws RangeError", () => {
    expect(() => removePercent(ore(10000), unwrap(parseRate("-1")), "half-even")).toThrow(
      RangeError,
    );
  });

  it("percentOf with whole = 0 returns zero-whole for any part, including zero", () => {
    for (const part of [0, 1, -1, MAX]) {
      expect(percentOf(ore(part), ZERO, 2, "half-even")).toEqual({
        ok: false,
        error: { kind: "zero-whole" },
      });
    }
  });

  it.each([-1, 11, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "percentOf with decimals %d throws RangeError",
    (decimals) => {
      expect(() => percentOf(ore(1), ore(3), decimals, "half-even")).toThrow(RangeError);
    },
  );

  it("percentOf accepts decimals 0 and 10", () => {
    expect(percentOf(ore(1), ore(3), 0, "half-even")).toEqual({ ok: true, value: "33" });
    expect(percentOf(ore(1), ore(3), 10, "half-even")).toEqual({
      ok: true,
      value: "33.3333333333",
    });
  });

  it.each([0, -1, -100, 1.5, Number.NaN, Number.POSITIVE_INFINITY, MAX + 1])(
    "roundTo with step %d throws RangeError",
    (step) => {
      expect(() => roundTo(ore(1), step, "floor")).toThrow(RangeError);
    },
  );
});
