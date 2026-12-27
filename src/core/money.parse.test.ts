// T001 Money: parsing and formatting (SPEC.md § Money, parsing rules; acceptance criteria 4–6).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { MoneyParseError } from "./index.js";
import { ore, parseMoney, toDecimalString, ZERO } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  decimalLikeStringArb,
  formatScaled,
  MAX,
  MAX_BIG,
  safeIntArb,
} from "../../tests/helpers/money.js";

const MONEY_GRAMMAR = /^-?[0-9]+(\.[0-9]{1,2})?$/;
const TOO_MANY_DECIMALS = /^(-?)([0-9]+)\.[0-9]{3,}$/;

/** Exact øre value of a string matching MONEY_GRAMMAR. */
function exactOre(s: string): bigint {
  const [intPart = "", frac = ""] = s.replace(/^-/, "").split(".");
  const magnitude = BigInt(intPart) * 100n + BigInt(frac.padEnd(2, "0"));
  return s.startsWith("-") ? -magnitude : magnitude;
}

/**
 * The error kinds the SPEC allows for a rejected string. A string with 3+ decimals whose value is
 * also outside the safe range may report either kind (see SPEC-QUESTION in the task file).
 */
function allowedErrorKinds(s: string): readonly MoneyParseError["kind"][] {
  if (s === "") return ["empty"];
  if (MONEY_GRAMMAR.test(s)) return ["out-of-range"];
  const tooMany = TOO_MANY_DECIMALS.exec(s);
  if (tooMany) {
    const intKroner = BigInt(tooMany[2] ?? "0");
    return intKroner * 100n + 100n <= MAX_BIG
      ? ["too-many-decimals"]
      : ["too-many-decimals", "out-of-range"];
  }
  return ["syntax"];
}

describe("parseMoney accepts exactly -?[0-9]+(.[0-9]{1,2})? and returns the exact øre value", () => {
  it.each([
    ["1234.56", 123456],
    ["-0.5", -50],
    ["7", 700],
    ["0.05", 5],
    ["007.10", 710],
    ["0", 0],
    ["-12.3", -1230],
    ["90071992547409.91", MAX],
    ["-90071992547409.91", -MAX],
  ])("parseMoney(%j) is ok with %i øre (synthetic examples and limits)", (input, expected) => {
    expect(parseMoney(input)).toEqual({ ok: true, value: expected });
  });

  it.each(["-0", "-0.00", "-0.0", "-000"])("parseMoney(%j) is ok with 0, never -0", (input) => {
    const r = parseMoney(input);
    expect(r.ok).toBe(true);
    if (r.ok) expect(Object.is(r.value, 0)).toBe(true);
  });

  it("is ok exactly for strings of the grammar within the safe range, with the exact value (property)", () => {
    fc.assert(
      fc.property(decimalLikeStringArb, (s) => {
        const r = parseMoney(s);
        const inGrammar = MONEY_GRAMMAR.test(s);
        const exact = inGrammar ? exactOre(s) : 0n;
        const inRange = inGrammar && exact <= MAX_BIG && exact >= -MAX_BIG;
        expect(r.ok).toBe(inRange);
        if (r.ok) expect(Object.is(r.value, Number(exact))).toBe(true);
      }),
    );
  });
});

describe("parseMoney errors: empty, syntax, too-many-decimals, out-of-range; the error carries the input", () => {
  it.each([
    ["", "empty"],
    ["12.345", "too-many-decimals"],
    ["0.001", "too-many-decimals"],
    ["-1.000", "too-many-decimals"],
    ["1 234,56", "syntax"],
    ["+5", "syntax"],
    ["1e3", "syntax"],
    ["1E3", "syntax"],
    [".5", "syntax"],
    ["5.", "syntax"],
    [" 5", "syntax"],
    ["5 ", "syntax"],
    ["\t5", "syntax"],
    [" ", "syntax"],
    ["5,00", "syntax"],
    ["1,234.56", "syntax"],
    ["1\u00a0234.56", "syntax"],
    ["1'234.56", "syntax"],
    ["1_234.56", "syntax"],
    ["NaN", "syntax"],
    ["Infinity", "syntax"],
    ["-Infinity", "syntax"],
    ["-", "syntax"],
    ["--5", "syntax"],
    ["5-", "syntax"],
    ["0x10", "syntax"],
    ["１２", "syntax"],
    ["99999999999999999", "out-of-range"],
    ["90071992547409.92", "out-of-range"],
    ["-90071992547409.92", "out-of-range"],
  ])("parseMoney(%j) is error %s and carries the input", (input, kind) => {
    expect(parseMoney(input)).toEqual({ ok: false, error: { kind, input } });
  });

  it("every rejected string gets the error kind the SPEC assigns, with the input (property)", () => {
    fc.assert(
      fc.property(decimalLikeStringArb, (s) => {
        const r = parseMoney(s);
        if (r.ok) return;
        expect(allowedErrorKinds(s)).toContain(r.error.kind);
        expect(r.error.input).toBe(s);
      }),
    );
  });
});

describe("toDecimalString: optional -, integer digits, '.', exactly two decimals; round trip with parseMoney", () => {
  it.each([
    [123456, "1234.56"],
    [-5, "-0.05"],
    [0, "0.00"],
    [700, "7.00"],
    [-50, "-0.50"],
    [100, "1.00"],
    [MAX, "90071992547409.91"],
    [-MAX, "-90071992547409.91"],
  ])("toDecimalString(ore(%i)) is %j", (n, expected) => {
    expect(toDecimalString(ore(n))).toBe(expected);
  });

  it('toDecimalString(ZERO) is "0.00"', () => {
    expect(toDecimalString(ZERO)).toBe("0.00");
  });

  it("is the canonical form for every Money: no separators, no leading zeros, two decimals (property)", () => {
    fc.assert(
      fc.property(safeIntArb, (n) => {
        const s = toDecimalString(ore(n));
        expect(s).toMatch(/^-?[0-9]+\.[0-9]{2}$/);
        expect(s).toBe(formatScaled(BigInt(n), 2));
      }),
    );
  });

  it("parseMoney(toDecimalString(m)) returns m for every Money (property)", () => {
    fc.assert(
      fc.property(safeIntArb, (n) => {
        const m = ore(n);
        expect(parseMoney(toDecimalString(m))).toEqual({ ok: true, value: m });
      }),
    );
  });
});
