// T031 planner-web: display formatting and form input (src/planner-web/SPEC.md § Display formatting and
// form input, § Synthetic examples › Formatting and input; criterion W20 and the round-trip invariant).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX, rateStringArb, safeIntArb, unwrap } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { kr } from "../../tests/helpers/planner-web.js";
import {
  ore,
  parseMoney,
  parsePercent,
  rateEquals,
  rateToPercentString,
  toDecimalString,
  ZERO,
} from "../core/index.js";
import { formatMoney, formatPercent, parseMoneyInput, parsePercentInput } from "./index.js";

const NBSP = "\u00a0";
const NARROW_NBSP = "\u202f";
const pct = (s: string) => unwrap(parsePercent(s));

describe("W20 formatMoney", () => {
  it.each([
    [123_456, `1${NBSP}234,56${NBSP}kr`],
    [1_260_000, `12${NBSP}600,00${NBSP}kr`],
    [-5, `-0,05${NBSP}kr`],
    [0, `0,00${NBSP}kr`],
    [100_000_000_000, `1${NBSP}000${NBSP}000${NBSP}000,00${NBSP}kr`],
    [-1_260_000, `-12${NBSP}600,00${NBSP}kr`],
    [99_999, `999,99${NBSP}kr`],
    [100_000, `1${NBSP}000,00${NBSP}kr`],
    [MAX, `90${NBSP}071${NBSP}992${NBSP}547${NBSP}409,91${NBSP}kr`],
    [-MAX, `-90${NBSP}071${NBSP}992${NBSP}547${NBSP}409,91${NBSP}kr`],
  ])("%i øre is %s", (amount, text) => {
    expect(formatMoney(ore(amount))).toBe(text);
  });

  it("ZERO is 0,00 kr", () => {
    expect(formatMoney(ZERO)).toBe(`0,00${NBSP}kr`);
  });

  it("every amount has the SPEC's form: sign, groups of three, two decimals, U+00A0 and kr", () => {
    fc.assert(
      fc.property(safeIntArb, (n) => {
        expect(formatMoney(ore(n))).toBe(kr(n));
      }),
    );
  });

  it("round trip: without U+00A0 and kr, and with . for , it is toDecimalString(m)", () => {
    fc.assert(
      fc.property(safeIntArb, (n) => {
        const plain = formatMoney(ore(n)).replaceAll(NBSP, "").replace(/kr$/, "").replace(",", ".");
        expect(plain).toBe(toDecimalString(ore(n)));
      }),
    );
  });
});

describe("W20 formatPercent", () => {
  it.each([
    ["5.25", `5,25${NBSP}%`],
    ["0", `0${NBSP}%`],
    ["30", `30${NBSP}%`],
    ["-1.5", `-1,5${NBSP}%`],
    ["12345.5", `12345,5${NBSP}%`],
  ])("%s percent is %s", (percent, text) => {
    expect(formatPercent(pct(percent))).toBe(text);
  });

  it("is core's percent string with a decimal comma, for every rate", () => {
    fc.assert(
      fc.property(rateStringArb, (s) => {
        const parsed = parsePercent(s);
        fc.pre(parsed.ok);
        const rate = unwrap(parsed);
        const text = rateToPercentString(rate).replace(".", ",");
        expect(formatPercent(rate)).toBe(`${text}${NBSP}%`);
      }),
    );
  });
});

describe("W20 parseMoneyInput", () => {
  it.each([
    ["12 600,50", 1_260_050],
    [" 12600.5 ", 1_260_050],
    [`600${NBSP}000`, 60_000_000],
    [`600${NARROW_NBSP}000`, 60_000_000],
    ["0", 0],
    ["-5,00", -500],
    ["\t7\n", 700],
  ])("%j gives %i øre", (typed, amount) => {
    expect(parseMoneyInput(typed)).toEqual({ ok: true, value: ore(amount) });
  });

  it.each([
    ["1.234,56", "syntax"],
    ["12,345", "too-many-decimals"],
    ["", "empty"],
    ["   ", "empty"],
    ["zq", "syntax"],
    ["100 kr", "syntax"],
    ["99999999999999999", "out-of-range"],
  ])("%j gives the error %s", (typed, kind) => {
    expect(parseMoneyInput(typed)).toMatchObject({ ok: false, error: { kind } });
  });

  it("gives parseMoney's result unchanged, its error input included", () => {
    expect(parseMoneyInput(" 1.234,56 ")).toEqual(parseMoney("1.234.56"));
    expect(parseMoneyInput("1 2,345")).toEqual(parseMoney("12.345"));
  });

  it("reads back every formatted amount without its kr", () => {
    fc.assert(
      fc.property(safeIntArb, (n) => {
        const typed = formatMoney(ore(n)).slice(0, -`${NBSP}kr`.length);
        expect(parseMoneyInput(typed)).toEqual({ ok: true, value: ore(n) });
      }),
    );
  });
});

describe("W20 parsePercentInput", () => {
  it.each([
    ["5,25", "5.25"],
    [" 5.25 ", "5.25"],
    [`1${NBSP}000`, "1000"],
    ["-1", "-1"],
  ])("%j is the same rate as parsePercent(%j)", (typed, plain) => {
    expect(rateEquals(unwrap(parsePercentInput(typed)), pct(plain))).toBe(true);
  });

  it.each(["", "zq", "5,25 %", "1.2,3"])("%j gives parsePercent's error unchanged", (typed) => {
    const normalised = typed.trim().replaceAll(" ", "").replaceAll(",", ".");
    const expected = parsePercent(normalised);
    expect(expected.ok).toBe(false);
    expect(parsePercentInput(typed)).toEqual(expected);
  });
});
