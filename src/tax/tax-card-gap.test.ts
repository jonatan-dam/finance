// T100 tax-card gap: the gap itself (src/tax/SPEC.md § Tax-card gap; acceptance criteria TG2, TG3, TG4, TG6 and TG8).
// The rates are those of the examples, 20 % and 15 % in the zone, unless a test sets another. Amounts in øre.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  dataOf,
  dataOfYears,
  EXAMPLES,
  gapOf,
  gapResult,
  settings,
  UNKNOWN,
  unknownResult,
} from "../../tests/helpers/tax-card-gap.js";
import { taxCardGap } from "./index.js";

describe("TG8 the examples of the SPEC give the results shown", () => {
  it("G1 to G20 are all there: 13 give a gap and 7 are unknown", () => {
    const kinds = EXAMPLES.map(({ card_interest_ore, expected_interest_ore, change }) => {
      const tax = settings(card_interest_ore, expected_interest_ore, change);
      return taxCardGap(dataOf(change), tax).kind;
    });
    expect(EXAMPLES.map(({ name }) => name.split(" ")[0])).toEqual(
      Array.from({ length: 20 }, (_, i) => `G${String(i + 1)}`),
    );
    expect(kinds.filter((kind) => kind === "gap")).toHaveLength(13);
    expect(kinds.filter((kind) => kind === "unknown")).toHaveLength(7);
  });

  it.each(EXAMPLES)("$name", (example) => {
    const { card_interest_ore, expected_interest_ore, change, gap, unknown } = example;
    const tax = settings(card_interest_ore, expected_interest_ore, change);
    const result = taxCardGap(dataOf(change), tax);
    if (unknown !== undefined)
      expect(result).toStrictEqual(unknownResult(unknown, tax.income_year));
    else expect(result).toStrictEqual(gapResult(tax, gap ?? Number.NaN));
  });
});

describe("TG2 the gap is (expected − card) × rate, exact and rounded once toward zero", () => {
  type Case = { name: string; rate?: string; card: number; expected: number; gap: number };
  it.each<Case>([
    { name: "more interest expected than on the card: above 0", card: 100, expected: 200, gap: 20 },
    {
      name: "less interest expected than on the card: below 0",
      card: 200,
      expected: 100,
      gap: -20,
    },
    { name: "the same interest: 0", card: 200, expected: 200, gap: 0 },
    { name: "exactly 1 øre stays 1", card: 0, expected: 5, gap: 1 },
    { name: "exactly −1 øre stays −1", card: 5, expected: 0, gap: -1 },
    { name: "0.8 øre becomes 0", card: 0, expected: 4, gap: 0 },
    { name: "−0.8 øre becomes 0, not −0", card: 4, expected: 0, gap: 0 },
    // 20 % of 6 is 1.2 and of 4 is 0.8: rounding each of them first would give 1.
    { name: "the two amounts of tax are not rounded first", card: 4, expected: 6, gap: 0 },
    // 100 × 0.29 is 28.999999999999996 in floating point.
    { name: "29 % of 100 øre is 29", rate: "29", card: 0, expected: 100, gap: 29 },
    { name: "29 % of −100 øre is −29", rate: "29", card: 100, expected: 0, gap: -29 },
    { name: "a rate of 0 % gives 0, not −0", rate: "0", card: 100, expected: 0, gap: 0 },
    { name: "100 % of the largest amount", rate: "100", card: 0, expected: MAX, gap: MAX },
    {
      name: "100 % of the largest amount, below 0",
      rate: "100",
      card: MAX,
      expected: 0,
      gap: -MAX,
    },
    {
      name: "a rate with 18 decimals, just below 100 %",
      rate: "99.999999999999999999",
      card: 0,
      expected: MAX,
      gap: MAX - 1,
    },
  ])("$name", ({ rate, card, expected, gap }) => {
    const data = dataOf(rate === undefined ? {} : { rate });
    // toBe tells 0 from −0.
    expect(gapOf(taxCardGap(data, settings(card, expected)))).toBe(gap);
  });
});

describe("TG3 the zone decides which rate counts", () => {
  const rates = { rate: "30", zone_rate: "10" };

  it("finnmark_zone false uses rate, and true uses rate_finnmark_nord_troms", () => {
    const outside = settings(0, 1_000, { finnmark_zone: false });
    const inside = settings(0, 1_000, { finnmark_zone: true });
    expect(taxCardGap(dataOf(rates), outside)).toStrictEqual(gapResult(outside, 300));
    expect(taxCardGap(dataOf(rates), inside)).toStrictEqual(gapResult(inside, 100));
  });

  it.each([
    { finnmark_zone: false, other: { zone_rate: UNKNOWN }, gap: 300 },
    { finnmark_zone: true, other: { rate: UNKNOWN }, gap: 100 },
  ])(
    "finnmark_zone $finnmark_zone: when only the other rate is unknown, the result is the same",
    ({ finnmark_zone, other, gap }) => {
      const tax = settings(0, 1_000, { finnmark_zone });
      expect(taxCardGap(dataOf({ ...rates, ...other }), tax)).toStrictEqual(gapResult(tax, gap));
    },
  );
});

describe("TG4 an interest of 0 is a known amount", () => {
  it.each([
    { name: "0 on the card", card: 0, expected: 1_000, gap: 200 },
    { name: "0 expected", card: 1_000, expected: 0, gap: -200 },
    { name: "0 on both sides", card: 0, expected: 0, gap: 0 },
  ])("$name gives a gap", ({ card, expected, gap }) => {
    const tax = settings(card, expected);
    expect(taxCardGap(dataOf(), tax)).toStrictEqual(gapResult(tax, gap));
  });
});

describe("TG6 a gap carries its year, both amounts as given and its three sources, sorted", () => {
  it("G1 in full", () => {
    expect(taxCardGap(dataOf(), settings(10_000_000, 15_000_000))).toStrictEqual({
      kind: "gap",
      year: 2030,
      cardInterest: 10_000_000,
      expectedInterest: 15_000_000,
      gap: 1_000_000,
      sources: [
        "data/tax/2030.json#ordinary_income.rate",
        "data/tax/2030.json#status",
        "tax.interest_deduction.scope",
      ],
    });
  });

  it("G4 in full: in the zone, the sources name the rate of the zone", () => {
    const tax = settings(10_000_000, 15_000_000, { finnmark_zone: true });
    expect(taxCardGap(dataOf(), tax)).toStrictEqual({
      kind: "gap",
      year: 2030,
      cardInterest: 10_000_000,
      expectedInterest: 15_000_000,
      gap: 750_000,
      sources: [
        "data/tax/2030.json#ordinary_income.rate_finnmark_nord_troms",
        "data/tax/2030.json#status",
        "tax.interest_deduction.scope",
      ],
    });
  });

  it("with several tax files, the rate and the sources are those of income_year", () => {
    const data = dataOfYears([
      [2029, { rate: "10" }],
      [2030, { rate: "20" }],
      [2031, { rate: "30" }],
    ]);
    for (const [income_year, gap] of [
      [2029, 100],
      [2030, 200],
      [2031, 300],
    ] as const) {
      const tax = settings(0, 1_000, { income_year });
      expect(taxCardGap(data, tax)).toStrictEqual(gapResult(tax, gap));
    }
  });
});
