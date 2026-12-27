// T031 planner-web: display formatting and form input (src/planner-web/SPEC.md § Display formatting and
// form input, § Synthetic examples › Formatting and input; criterion W20 and the round-trip invariant),
// and the whole-krone and difference forms of T043 (§ Scenario page; W63 to W65 and the invariants).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX, orRangeError, rateStringArb, safeIntArb, unwrap } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { kr } from "../../tests/helpers/planner-web.js";
import {
  ore,
  parseMoney,
  parsePercent,
  rateEquals,
  rateToPercentString,
  roundTo,
  toDecimalString,
  ZERO,
} from "../core/index.js";
import {
  formatKroner,
  formatKronerDifference,
  formatMoney,
  formatMoneyDifference,
  formatPercent,
  parseMoneyInput,
  parsePercentInput,
} from "./index.js";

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

/** Every Money, with the amounts around 0 and half a krone in many runs. */
const amountArb = fc.oneof(fc.integer({ min: -200, max: 200 }), safeIntArb);
/** The kroner a whole-krone text shows, as a number. */
const shownKroner = (text: string): bigint =>
  BigInt(text.slice(0, -`${NBSP}kr`.length).replaceAll(NBSP, ""));

describe("W63 the T043 formatting table", () => {
  const NONE = "No change";
  const UNDER = `Under 1${NBSP}kr`;
  it.each([
    [0, `0${NBSP}kr`, NONE, NONE],
    [49, `0${NBSP}kr`, `+0,49${NBSP}kr`, UNDER],
    [50, `1${NBSP}kr`, `+0,50${NBSP}kr`, `+1${NBSP}kr`],
    [-49, `0${NBSP}kr`, `-0,49${NBSP}kr`, UNDER],
    [-50, `-1${NBSP}kr`, `-0,50${NBSP}kr`, `-1${NBSP}kr`],
    [120, `1${NBSP}kr`, `+1,20${NBSP}kr`, `+1${NBSP}kr`],
    [99_950, `1${NBSP}000${NBSP}kr`, `+999,50${NBSP}kr`, `+1${NBSP}000${NBSP}kr`],
    [123_456, `1${NBSP}235${NBSP}kr`, `+1${NBSP}234,56${NBSP}kr`, `+1${NBSP}235${NBSP}kr`],
    [1_260_000, `12${NBSP}600${NBSP}kr`, `+12${NBSP}600,00${NBSP}kr`, `+12${NBSP}600${NBSP}kr`],
    [-1_260_050, `-12${NBSP}601${NBSP}kr`, `-12${NBSP}600,50${NBSP}kr`, `-12${NBSP}601${NBSP}kr`],
    [
      MAX,
      `90${NBSP}071${NBSP}992${NBSP}547${NBSP}410${NBSP}kr`,
      `+90${NBSP}071${NBSP}992${NBSP}547${NBSP}409,91${NBSP}kr`,
      `+90${NBSP}071${NBSP}992${NBSP}547${NBSP}410${NBSP}kr`,
    ],
    [
      -MAX,
      `-90${NBSP}071${NBSP}992${NBSP}547${NBSP}410${NBSP}kr`,
      `-90${NBSP}071${NBSP}992${NBSP}547${NBSP}409,91${NBSP}kr`,
      `-90${NBSP}071${NBSP}992${NBSP}547${NBSP}410${NBSP}kr`,
    ],
  ])("%i øre: %s, %s and %s", (amount, kroner, difference, kronerDifference) => {
    expect(formatKroner(ore(amount))).toBe(kroner);
    expect(formatMoneyDifference(ore(amount))).toBe(difference);
    expect(formatKronerDifference(ore(amount))).toBe(kronerDifference);
  });
});

describe("W64 formatKroner", () => {
  it("is formatMoney of core's roundTo to 100 øre without its ,00, wherever roundTo does not throw", () => {
    fc.assert(
      fc.property(amountArb, (n) => {
        const rounded = orRangeError(() => roundTo(ore(n), 100, "half-away-from-zero"));
        fc.pre(rounded !== "RangeError");
        expect(formatKroner(ore(n))).toBe(formatMoney(rounded).replace(/,00(?=\u00a0kr$)/, ""));
      }),
    );
  });

  it("invariant: a larger amount never shows fewer kroner", () => {
    const near = fc
      .tuple(amountArb, fc.nat(200))
      .map(([n, step]): [number, number] => [n, Math.min(n + step, MAX)]);
    fc.assert(
      fc.property(fc.oneof(near, fc.tuple(amountArb, amountArb)), ([a, b]) => {
        const [low, high] = a <= b ? [a, b] : [b, a];
        const shown = [low, high].map((n) => shownKroner(formatKroner(ore(n))));
        expect((shown[0] ?? 0n) <= (shown[1] ?? 0n)).toBe(true);
      }),
    );
  });

  it("invariant: the shown kroner are at most 50 øre from the exact amount", () => {
    fc.assert(
      fc.property(amountArb, (n) => {
        const off = shownKroner(formatKroner(ore(n))) * 100n - BigInt(n);
        expect(off >= -50n && off <= 50n, `${String(off)} øre off`).toBe(true);
      }),
    );
  });

  it("invariant: the opposite amount has the same text with the other sign, and 0 kr has none", () => {
    const opposite = (text: string): string => {
      if (text === `0${NBSP}kr`) return text;
      return text.startsWith("-") ? text.slice(1) : `-${text}`;
    };
    fc.assert(
      fc.property(amountArb, (n) => {
        expect(formatKroner(ore(n === 0 ? 0 : -n))).toBe(opposite(formatKroner(ore(n))));
      }),
    );
  });
});

describe("W65 the two difference functions", () => {
  it("give No change exactly at 0, and else a text that starts with the sign", () => {
    fc.assert(
      fc.property(amountArb, (n) => {
        for (const format of [formatMoneyDifference, formatKronerDifference]) {
          const text = format(ore(n));
          expect(text === "No change").toBe(n === 0);
          if (n !== 0 && text !== `Under 1${NBSP}kr`) expect(text[0]).toBe(n > 0 ? "+" : "-");
        }
      }),
    );
  });

  it("only formatKronerDifference gives Under 1 kr, exactly from 1 to 49 øre either way", () => {
    for (let n = -200; n <= 200; n += 1) {
      const under = `Under 1${NBSP}kr`;
      const small = n !== 0 && n >= -49 && n <= 49;
      expect(formatKronerDifference(ore(n)) === under, String(n)).toBe(small);
      expect(formatMoneyDifference(ore(n)), String(n)).not.toBe(under);
    }
  });

  it("are the plain form of the same exact amount behind the sign", () => {
    fc.assert(
      fc.property(amountArb, (n) => {
        const plus = n > 0 ? "+" : "";
        if (n !== 0) expect(formatMoneyDifference(ore(n))).toBe(plus + formatMoney(ore(n)));
        if (Math.abs(n) >= 50)
          expect(formatKronerDifference(ore(n))).toBe(plus + formatKroner(ore(n)));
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
