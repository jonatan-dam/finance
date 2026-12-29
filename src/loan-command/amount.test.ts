// T146 loan command: the typed amount (src/loan-command/SPEC.md § Amount; criterion LC8 and the invariant of `parseKroner`;
// example K16). What the command does with an amount that is not usable is in enter.test.ts.
import * as fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { internal } from "../../tests/helpers/loan-command.js";
import { isMoney, type Money, ore, toDecimalString } from "../core/index.js";

let parseKroner: (text: string) => Money | null;
beforeAll(async () => {
  ({ parseKroner } = await internal<{ parseKroner: typeof parseKroner }>("amount"));
});

/** U+0020, U+00A0, U+2009 and U+202F. */
const SPACES = [" ", "\u00a0", "\u2009", "\u202f"] as const;
const DIGITS = Array.from({ length: 10 }, (_, digit) => String(digit));
const MAX = Number.MAX_SAFE_INTEGER;

describe("LC8 parseKroner, K16", () => {
  it.each<readonly [string, number]>([
    ...["10150", "10 150", "10150,00", "10150.00", " 10150 ", "\t10 150,00\n"].map(
      (text) => [text, 1_015_000] as const,
    ),
    ...SPACES.map((space) => [`10${space}150,00`, 1_015_000] as const),
    ["1 234 567,89", 123_456_789],
    ["1234567.89", 123_456_789],
    ["1234567", 123_456_700],
    ["0", 0],
    ["0,00", 0],
    ["0,01", 1],
    ["90071992547409,91", MAX],
    ["0".repeat(64), 0],
    [`${" ".repeat(40)}${"0".repeat(64)}${" ".repeat(40)}`, 0],
  ])("%j gives %d øre", (text, expected) => {
    expect(parseKroner(text)).toBe(expected);
  });

  it.each([
    "90071992547409,92",
    "0".repeat(65),
    "9".repeat(64),
    "1.234",
    "1,234",
    "1.234.567,89",
    "1,234,567.89",
    "10,5",
    "10,505",
    "10150,",
    "10150.",
    ",50",
    "-10150",
    "+10150",
    "−10150",
    "-0",
    "10 15",
    "1234 567",
    "1 2345",
    "10  150",
    "10 150 ,00",
    "10 150, 00",
    "10\t150",
    "10_150",
    "10'150",
    "kr 10150",
    "10150 kr",
    "10150,-",
    "1e4",
    "0x10",
    "१०",
    "１０",
    "",
    "   ",
    "10150\n20",
    "NaN",
    "Infinity",
  ])("%j gives null", (text) => {
    expect(parseKroner(text)).toBeNull();
  });
});

describe("invariant: parseKroner(toDecimalString(m)) is m for every Money m ≥ 0", () => {
  const money = fc.oneof(
    fc.constantFrom(0, 1, 99, 100, 99_999, 100_000, MAX - 1, MAX),
    fc.integer({ min: 0, max: 1_000_000 }),
    fc.maxSafeNat(),
  );
  const grouped = (kroner: string, space: string): string =>
    kroner.replace(/\B(?=(?:\d{3})+$)/g, space);

  it("also with a comma for the point, and with any of the four spaces between groups of three", () => {
    const seen = new Set<string>();
    fc.assert(
      fc.property(
        money,
        fc.constantFrom(".", ","),
        fc.constantFrom("", ...SPACES),
        (m, point, space) => {
          const [kroner = "", rest = ""] = toDecimalString(ore(m)).split(".");
          seen.add(point).add(space);
          expect(parseKroner(`${grouped(kroner, space)}${point}${rest}`)).toBe(m);
        },
      ),
      { numRuns: 500, seed: 146 },
    );
    expect(seen.size).toBe(7);
  });

  it("any text gives null or a Money ≥ 0, and never throws", () => {
    const counts = { usable: 0, refused: 0 };
    const near = fc
      .array(fc.constantFrom(...DIGITS, ...SPACES, ",", ".", "-", "+", "e", "k", "\n"), {
        maxLength: 70,
      })
      .map((parts) => parts.join(""));
    const digits = fc
      .array(fc.constantFrom(...DIGITS), { minLength: 1, maxLength: 66 })
      .map((parts) => parts.join(""));
    fc.assert(
      fc.property(fc.oneof(fc.string({ unit: "binary", maxLength: 80 }), near, digits), (text) => {
        const value = parseKroner(text);
        counts[value === null ? "refused" : "usable"] += 1;
        if (value !== null) {
          expect(isMoney(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(0);
        }
      }),
      { numRuns: 1_000, seed: 146 },
    );
    expect(counts.usable).toBeGreaterThan(0);
    expect(counts.refused).toBeGreaterThan(0);
  });
});
