// T100 tax-card gap: when the gap is unknown, and wrong input (src/tax/SPEC.md § When the gap is unknown, § Wrong
// input; acceptance criteria TG4, TG5, TG6 and TG7).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type DataChange,
  dataOf,
  dataOfYears,
  gapResult,
  type GapSettings,
  rateSource,
  SCOPE,
  settings,
  UNKNOWN,
  unknownResult,
  YEAR,
} from "../../tests/helpers/tax-card-gap.js";
import type { Money } from "../core/index.js";
import { taxCardGap, type TaxCardGapUnknown } from "./index.js";

describe("TG4 an interest amount of null gives unknown", () => {
  it.each([
    { card: null, expected: 1_000, kind: "no-card-interest" },
    { card: null, expected: 0, kind: "no-card-interest" },
    { card: null, expected: null, kind: "no-card-interest" },
    { card: 1_000, expected: null, kind: "no-expected-interest" },
    { card: 0, expected: null, kind: "no-expected-interest" },
  ] as const)("card $card and expected $expected: $kind", ({ card, expected, kind }) => {
    expect(taxCardGap(dataOf(), settings(card, expected))).toStrictEqual(unknownResult({ kind }));
  });
});

describe("TG5 a missing or unknown value in the data gives unknown", () => {
  const tax = settings(1_000, 2_000);
  const inZone = settings(1_000, 2_000, { finnmark_zone: true });

  it("no tax file for income_year, also when other years have one: missing-year", () => {
    const missing = unknownResult({ kind: "missing-year" });
    expect(taxCardGap(dataOf({ years: [] }), tax)).toStrictEqual(missing);
    expect(taxCardGap(dataOf({ years: [YEAR - 1, YEAR + 1] }), tax)).toStrictEqual(missing);
  });

  it("the tax file is a proposal: proposal-year", () => {
    const data = dataOf({ status: "proposal" });
    expect(taxCardGap(data, tax)).toStrictEqual(unknownResult({ kind: "proposal-year" }));
  });

  it("the proposal of another year has no effect", () => {
    const data = dataOfYears([
      [YEAR, {}],
      [YEAR + 1, { status: "proposal" }],
    ]);
    expect(taxCardGap(data, tax)).toStrictEqual(gapResult(tax, 200));
  });

  it("the rate that is needed is unknown: unknown-value with the path of that rate", () => {
    expect(taxCardGap(dataOf({ rate: UNKNOWN }), tax)).toStrictEqual(
      unknownResult({ kind: "unknown-value", source: "data/tax/2030.json#ordinary_income.rate" }),
    );
    expect(taxCardGap(dataOf({ zone_rate: UNKNOWN }), inZone)).toStrictEqual(
      unknownResult({
        kind: "unknown-value",
        source: "data/tax/2030.json#ordinary_income.rate_finnmark_nord_troms",
      }),
    );
  });

  it.each([
    { name: "has the label ?", scope: "?" },
    { name: "is not in the data", scope: "absent" },
  ] as const)("the scope fact $name: unknown-value with its id", ({ scope }) => {
    expect(taxCardGap(dataOf({ scope }), tax)).toStrictEqual(
      unknownResult({ kind: "unknown-value", source: "tax.interest_deduction.scope" }),
    );
  });

  it.each(["V", "L", "U"] as const)("a scope fact with the label %s is known", (scope) => {
    expect(taxCardGap(dataOf({ scope }), tax)).toStrictEqual(gapResult(tax, 200));
  });
});

describe("TG5 with several reasons, the first in the order of the SPEC is returned", () => {
  // Every combination of the six reasons, in both zones and with both forms of the last one.
  it.each([
    { finnmark_zone: false, badScope: "?" },
    { finnmark_zone: false, badScope: "absent" },
    { finnmark_zone: true, badScope: "?" },
    { finnmark_zone: true, badScope: "absent" },
  ] as const)(
    "all 64 combinations, with finnmark_zone $finnmark_zone and a bad scope fact as $badScope",
    ({ finnmark_zone, badScope }) => {
      const reasons: readonly TaxCardGapUnknown[] = [
        { kind: "no-card-interest" },
        { kind: "no-expected-interest" },
        { kind: "missing-year" },
        { kind: "proposal-year" },
        { kind: "unknown-value", source: rateSource(finnmark_zone) },
        { kind: "unknown-value", source: SCOPE },
      ];
      const seen = new Map<TaxCardGapUnknown | null, number>();
      for (let n = 0; n < 2 ** reasons.length; n += 1) {
        const applies = reasons.map((_, i) => Math.floor(n / 2 ** i) % 2 === 1);
        const [noCard, noExpected, noFile, proposal, noRate, noScope] = applies;
        const change: DataChange = {
          years: noFile ? [YEAR + 1] : [YEAR],
          status: proposal ? "proposal" : "adopted",
          ...(noRate ? { [finnmark_zone ? "zone_rate" : "rate"]: UNKNOWN } : {}),
          scope: noScope ? badScope : "V",
        };
        const tax = settings(noCard ? null : 1_000, noExpected ? null : 2_000, { finnmark_zone });
        const first = reasons.find((_, i) => applies[i]) ?? null;
        seen.set(first, (seen.get(first) ?? 0) + 1);
        expect(taxCardGap(dataOf(change), tax), JSON.stringify(applies)).toStrictEqual(
          first === null ? gapResult(tax, finnmark_zone ? 150 : 200) : unknownResult(first),
        );
      }
      // How often each reason was the first, and how often none applied.
      expect([...reasons, null].map((r) => seen.get(r))).toEqual([32, 16, 8, 4, 2, 1, 1]);
    },
  );
});

describe("TG6 an unknown result carries the income year", () => {
  type Case = {
    name: string;
    card?: null;
    expected?: null;
    change?: DataChange;
    reason: TaxCardGapUnknown;
  };
  it.each<Case>([
    { name: "no card interest", card: null, reason: { kind: "no-card-interest" } },
    { name: "no expected interest", expected: null, reason: { kind: "no-expected-interest" } },
    { name: "no tax file", change: { years: [YEAR] }, reason: { kind: "missing-year" } },
    { name: "a proposal", change: { status: "proposal" }, reason: { kind: "proposal-year" } },
    {
      name: "an unknown rate, whose path holds the year too",
      change: { rate: UNKNOWN },
      reason: { kind: "unknown-value", source: "data/tax/2042.json#ordinary_income.rate" },
    },
    {
      name: "an unknown scope fact",
      change: { scope: "?" },
      reason: { kind: "unknown-value", source: SCOPE },
    },
  ])("$name", ({ card = 1_000, expected = 1_000, change, reason }) => {
    const data = dataOf({ years: [2042], ...change });
    expect(taxCardGap(data, settings(card, expected, { income_year: 2042 }))).toStrictEqual({
      kind: "unknown",
      year: 2042,
      reason,
    });
  });
});

describe("TG7 an interest amount that is neither null nor a Money of at least 0 throws RangeError", () => {
  const FIELDS = ["card_interest_ore", "expected_interest_ore"] as const;
  type Field = (typeof FIELDS)[number];
  const valid = settings(1_000, 1_000);

  /** Settings in which one field has a value that src/config would refuse. */
  const wrong = (field: Field, value: unknown, tax: GapSettings = valid): GapSettings => ({
    ...tax,
    [field]: value as Money,
  });

  /** The error that a call throws; fails the test when it returns. */
  function thrown(call: () => unknown): Error {
    try {
      call();
    } catch (e) {
      if (e instanceof Error) return e;
      throw e;
    }
    throw new Error("expected an error, but the call returned");
  }

  const WRONG: readonly { name: string; value: unknown }[] = [
    { name: "−1 øre, the first negative amount", value: -1 },
    { name: "the lowest safe integer", value: -MAX },
    { name: "a fraction", value: 0.5 },
    { name: "the first integer that is not safe", value: MAX + 1 },
    { name: "NaN", value: Number.NaN },
    { name: "Infinity", value: Number.POSITIVE_INFINITY },
    { name: "−Infinity", value: Number.NEGATIVE_INFINITY },
    // Neither null nor a core Money either (§ Wrong input).
    { name: "−0", value: -0 },
    { name: "undefined", value: undefined },
  ];

  it.each(FIELDS.flatMap((field) => WRONG.map((w) => ({ field, ...w }))))(
    "$field: $name; the message names that field",
    ({ field, value }) => {
      const error = thrown(() => taxCardGap(dataOf(), wrong(field, value)));
      expect(error).toBeInstanceOf(RangeError);
      // Neither field name is part of the other.
      expect(FIELDS.filter((name) => error.message.includes(name))).toEqual([field]);
    },
  );

  // Values with digits that no fixed text holds by chance.
  const TELLING = [
    { name: "a negative amount", value: -123_457, digits: "123457" },
    { name: "a fraction", value: 765_432.5, digits: "765432" },
    { name: "an integer that is not safe", value: 2 ** 60, digits: String(2 ** 60) },
  ];

  it.each(FIELDS.flatMap((field) => TELLING.map((t) => ({ field, ...t }))))(
    "$field: $name; the message does not hold the value",
    ({ field, value, digits }) => {
      const error = thrown(() => taxCardGap(dataOf(), wrong(field, value)));
      expect(error).toBeInstanceOf(RangeError);
      expect(error.message).toContain(field);
      // Also not with a separator between the digits.
      expect(error.message.replace(/[^0-9]/g, "")).not.toContain(digits);
    },
  );

  it("0 and the largest safe integer are accepted in both fields", () => {
    expect(taxCardGap(dataOf(), settings(0, MAX)).kind).toBe("gap");
    expect(taxCardGap(dataOf(), settings(MAX, 0)).kind).toBe("gap");
  });

  describe.each(FIELDS)("%s is checked before anything else", (field) => {
    const other = field === "card_interest_ore" ? "expected_interest_ore" : "card_interest_ore";
    it.each<{ name: string; change?: DataChange; tax?: GapSettings }>([
      { name: "the other amount is null", tax: { ...valid, [other]: null } },
      { name: "there is no tax file", change: { years: [] } },
      { name: "the tax file is a proposal", change: { status: "proposal" } },
      { name: "the rate is unknown", change: { rate: UNKNOWN } },
      { name: "the scope fact is unknown", change: { scope: "?" } },
      { name: "the scope fact is absent", change: { scope: "absent" } },
    ])("it throws also when $name", ({ change, tax }) => {
      const error = thrown(() => taxCardGap(dataOf(change), wrong(field, -1, tax)));
      expect(error).toBeInstanceOf(RangeError);
      expect(error.message).toContain(field);
    });
  });

  it("with both amounts wrong, it throws and names one of the fields", () => {
    const tax = wrong("card_interest_ore", -1, wrong("expected_interest_ore", 0.5));
    const error = thrown(() => taxCardGap(dataOf(), tax));
    expect(error).toBeInstanceOf(RangeError);
    expect(FIELDS.some((name) => error.message.includes(name))).toBe(true);
  });
});
