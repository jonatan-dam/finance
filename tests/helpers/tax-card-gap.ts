// Helpers for the tests of the tax-card gap (T100; src/tax/SPEC.md § Tax-card gap). Test code only; nothing here is
// the implementation. Builders for synthetic data and settings, the expected results as the SPEC states them, and the
// examples G1 to G20. Importing money.ts gives the property tests a fixed seed.
import * as fc from "fast-check";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { type Money, ore } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import { type FactsData, parseFacts, parseTaxYear, type TaxYear } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/tax
import type { TaxCardGap, taxCardGap, TaxCardGapUnknown } from "../../src/tax/index.js";
import { docOf, fact, factsDoc, taxDoc, unknownFact, valueOf } from "./facts.js";
import { type Json, readJson, setAt } from "./json.js";
import { formatScaled, MAX, nonNegativeSafeIntArb } from "./money.js";

/** The income year of the examples; its synthetic tax file is adopted. */
export const YEAR = 2030;
export const SCOPE = "tax.interest_deduction.scope";

/** The value of a rate that is not known. */
export const UNKNOWN = "unknown";

// ---- Data ----

/** What differs from the data of the examples. */
export type DataChange = {
  /** `ordinary_income.rate` as a percent, or UNKNOWN. */
  readonly rate?: string;
  /** `ordinary_income.rate_finnmark_nord_troms` as a percent, or UNKNOWN. */
  readonly zone_rate?: string;
  readonly status?: "adopted" | "proposal";
  /** The label of the scope fact, or "absent" when the facts do not hold it. */
  readonly scope?: "V" | "L" | "U" | "?" | "absent";
  /** The years that have a tax file, all with the same content; only YEAR when not given. */
  readonly years?: readonly number[];
};

type Example = {
  readonly name: string;
  readonly card_interest_ore: number | null;
  readonly expected_interest_ore: number | null;
  readonly change?: Omit<DataChange, "years"> & {
    readonly income_year?: number;
    readonly finnmark_zone?: boolean;
  };
  /** The gap in øre, or the reason why it is unknown. */
  readonly gap?: number;
  readonly unknown?: TaxCardGapUnknown;
};

const DOC = readJson("fixtures/tax/tax-card-gap-examples.json") as unknown as {
  readonly rate: string;
  readonly zone_rate: string;
  readonly examples: readonly Example[];
};

export const EXAMPLES = DOC.examples;

const percentLeaf = (value: string): Json => ({
  value,
  unit: "percent",
  label: value === UNKNOWN ? "?" : "V",
});

/** The synthetic tax file of 2030 as that of `year`, with the rates and the status of `change`. */
function taxFile(year: number, { rate, zone_rate, status = "adopted" }: DataChange): TaxYear {
  const doc = taxDoc(2030);
  setAt(doc, "year", year);
  setAt(doc, "status", status);
  setAt(doc, "next_check", "2030-02-01"); // a proposal needs one
  setAt(doc, "ordinary_income.rate", percentLeaf(rate ?? DOC.rate));
  setAt(doc, "ordinary_income.rate_finnmark_nord_troms", percentLeaf(zone_rate ?? DOC.zone_rate));
  return valueOf(parseTaxYear(doc, `${String(year)}.json`));
}

/** The synthetic facts of fixtures/facts (some of them unknown), with the scope fact unless it is absent. */
function factsWith(scope: NonNullable<DataChange["scope"]>): FactsData["facts"] {
  const facts = factsDoc().facts as Json[];
  if (scope === "?") facts.push(unknownFact(SCOPE));
  else if (scope !== "absent")
    facts.push(fact(SCOPE, { value: "A synthetic rule", unit: "text", label: scope }));
  return valueOf(parseFacts(docOf(facts), "facts.json"));
}

/** Synthetic data: that of the examples with `change`. */
export function dataOf(change: DataChange = {}): FactsData {
  return {
    facts: factsWith(change.scope ?? "V"),
    taxYears: new Map((change.years ?? [YEAR]).map((year) => [year, taxFile(year, change)])),
  };
}

/** Synthetic data in which each year has a tax file of its own. */
export function dataOfYears(files: readonly (readonly [number, DataChange])[]): FactsData {
  return {
    facts: factsWith("V"),
    taxYears: new Map(files.map(([year, change]) => [year, taxFile(year, change)])),
  };
}

// ---- Settings ----

export type GapSettings = Parameters<typeof taxCardGap>[1];

/** The settings with these two interest amounts in øre. */
export function settings(
  card: number | null,
  expected: number | null,
  over: { readonly income_year?: number; readonly finnmark_zone?: boolean } = {},
): GapSettings {
  const money = (n: number | null): Money | null => (n === null ? null : ore(n));
  return {
    income_year: over.income_year ?? YEAR,
    finnmark_zone: over.finnmark_zone ?? false,
    card_interest_ore: money(card),
    expected_interest_ore: money(expected),
  };
}

// ---- Expected results ----

export const rateSource = (zone: boolean, year: number = YEAR): string =>
  `data/tax/${String(year)}.json#ordinary_income.${zone ? "rate_finnmark_nord_troms" : "rate"}`;

/** The full result for a gap of `gap` øre with these settings. */
export function gapResult(tax: GapSettings, gap: number): TaxCardGap {
  const { income_year: year, card_interest_ore: card, expected_interest_ore: expected } = tax;
  if (card === null || expected === null)
    throw new Error("test helper: a gap needs both interest amounts");
  return {
    kind: "gap",
    year,
    cardInterest: card,
    expectedInterest: expected,
    gap: ore(gap),
    sources: [rateSource(tax.finnmark_zone, year), `data/tax/${String(year)}.json#status`, SCOPE],
  };
}

export const unknownResult = (reason: TaxCardGapUnknown, year: number = YEAR): TaxCardGap => ({
  kind: "unknown",
  year,
  reason,
});

/** The gap in øre of a result; fails the test when it is unknown. */
export function gapOf(result: TaxCardGap): number {
  if (result.kind !== "gap") throw new Error(`expected a gap, got ${JSON.stringify(result)}`);
  return result.gap;
}

// ---- Arbitraries ----

/** An interest amount in øre: 0 to the largest safe integer, both ends included. */
export const interestArb: fc.Arbitrary<number> = nonNegativeSafeIntArb;

/** Two interest amounts: independent, equal, or at most 50 øre apart (where rounding shows). */
export const interestPairArb: fc.Arbitrary<readonly [number, number]> = fc.oneof(
  { weight: 3, arbitrary: fc.tuple(interestArb, interestArb) },
  { weight: 1, arbitrary: interestArb.map((n): readonly [number, number] => [n, n]) },
  {
    weight: 2,
    arbitrary: fc
      .tuple(fc.integer({ min: 0, max: MAX - 50 }), fc.integer({ min: 0, max: 50 }), fc.boolean())
      .map(([n, more, up]): readonly [number, number] => (up ? [n, n + more] : [n + more, n])),
  },
);

/** A rate from 0 to 100 %, both ends included, as a percent text with up to 18 decimals. */
export const percentArb: fc.Arbitrary<string> = fc.oneof(
  {
    weight: 1,
    arbitrary: fc.constantFrom("0", "100", "0.000000000000000001", "99.999999999999999999"),
  },
  { weight: 2, arbitrary: fc.integer({ min: 0, max: 100 }).map(String) },
  {
    weight: 2,
    arbitrary: fc
      .integer({ min: 1, max: 18 })
      .chain((decimals) =>
        fc
          .bigInt({ min: 0n, max: 100n * 10n ** BigInt(decimals) })
          .map((n) => formatScaled(n, decimals)),
      ),
  },
);
