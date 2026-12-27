// T100 tax-card gap: the property tests of src/tax/SPEC.md § Invariants › Tax-card gap, over random interest amounts
// from 0 to the largest safe integer and synthetic rates from 0 to 100 %.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { decimalToRational, expectValidMoney } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type DataChange,
  dataOf,
  gapOf,
  type GapSettings,
  interestArb,
  interestPairArb,
  percentArb,
  rateSource,
  SCOPE,
  settings,
  UNKNOWN,
  YEAR,
} from "../../tests/helpers/tax-card-gap.js";
import { allFacts, type FactsData } from "../facts/index.js";
import { type TaxCardGap, taxCardGap } from "./index.js";

const size = (n: bigint): bigint => (n < 0n ? -n : n);

/** Both rates and the zone, which decides which of them counts. */
const ratesArb = fc.record({
  rate: percentArb,
  zone_rate: percentArb,
  finnmark_zone: fc.boolean(),
});

describe("Invariant: a gap is a core Money, and its size is at most the difference in interest", () => {
  it("for any two amounts and any rate", () => {
    fc.assert(
      fc.property(interestPairArb, ratesArb, ([card, expected], { finnmark_zone, ...rates }) => {
        const tax = settings(card, expected, { finnmark_zone });
        const gap = gapOf(taxCardGap(dataOf(rates), tax));
        expectValidMoney(gap);
        expect(Math.abs(gap)).toBeLessThanOrEqual(Math.abs(expected - card));
      }),
    );
  });
});

describe("Invariant: the size of a gap is at most the exact amount and less than 1 øre below it", () => {
  it("compared in integers, and with the sign of the difference", () => {
    const seen = { above: 0, below: 0, zero: 0, exact: 0, rounded: 0 };
    fc.assert(
      fc.property(interestPairArb, ratesArb, ([card, expected], { finnmark_zone, ...rates }) => {
        const tax = settings(card, expected, { finnmark_zone });
        const gap = BigInt(gapOf(taxCardGap(dataOf(rates), tax)));
        const percent = decimalToRational(finnmark_zone ? rates.zone_rate : rates.rate);
        // The exact amount is exact / den øre.
        const exact = (BigInt(expected) - BigInt(card)) * percent.num;
        const den = percent.den * 100n;
        expect(size(gap) * den <= size(exact), "at most the exact amount").toBe(true);
        expect((size(gap) + 1n) * den > size(exact), "less than 1 øre below it").toBe(true);
        if (gap !== 0n) expect(gap > 0n, "above 0").toBe(expected > card);
        seen[gap > 0n ? "above" : gap < 0n ? "below" : "zero"] += 1;
        seen[gap * den === exact ? "exact" : "rounded"] += 1;
      }),
    );
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
  });
});

describe("Invariant: swapping the two interest amounts gives the same size with the other sign", () => {
  it("and 0 stays 0, never −0", () => {
    const seen = { zero: 0, other: 0 };
    fc.assert(
      fc.property(interestPairArb, ratesArb, ([card, expected], { finnmark_zone, ...rates }) => {
        const data = dataOf(rates);
        const gap = gapOf(taxCardGap(data, settings(card, expected, { finnmark_zone })));
        const swapped = gapOf(taxCardGap(data, settings(expected, card, { finnmark_zone })));
        expect(swapped).toBe(gap === 0 ? 0 : -gap);
        seen[gap === 0 ? "zero" : "other"] += 1;
      }),
    );
    expect(seen.zero).toBeGreaterThan(0);
    expect(seen.other).toBeGreaterThan(0);
  });
});

describe("Invariant: with the same card, more expected interest never gives a lower gap", () => {
  it("for any card and any two expected amounts", () => {
    let higher = 0;
    fc.assert(
      fc.property(interestArb, interestPairArb, ratesArb, (card, pair, rates) => {
        const { finnmark_zone, ...change } = rates;
        const data = dataOf(change);
        const gapFor = (expected: number): number =>
          gapOf(taxCardGap(data, settings(card, expected, { finnmark_zone })));
        const less = gapFor(Math.min(...pair));
        const more = gapFor(Math.max(...pair));
        expect(more).toBeGreaterThanOrEqual(less);
        if (more > less) higher += 1;
      }),
    );
    expect(higher).toBeGreaterThan(0);
  });
});

/** `usual`, or one time in six `other`. */
const mostly = <T, U>(usual: fc.Arbitrary<T>, other: fc.Arbitrary<U>): fc.Arbitrary<T | U> =>
  fc.oneof({ weight: 5, arbitrary: usual }, { weight: 1, arbitrary: other });

/** Settings and data in which each of the six reasons sometimes applies. */
type AnyCase = {
  readonly tax: GapSettings;
  readonly change: DataChange;
};
const anyCaseArb: fc.Arbitrary<AnyCase> = fc.record({
  tax: fc
    .record({
      card: mostly(interestArb, fc.constant(null)),
      expected: mostly(interestArb, fc.constant(null)),
      income_year: mostly(fc.constant(YEAR), fc.constantFrom(YEAR - 1, YEAR + 1)),
      finnmark_zone: fc.boolean(),
    })
    .map(({ card, expected, ...over }) => settings(card, expected, over)),
  change: fc.record({
    status: mostly(fc.constant("adopted" as const), fc.constant("proposal" as const)),
    rate: mostly(percentArb, fc.constant(UNKNOWN)),
    zone_rate: mostly(percentArb, fc.constant(UNKNOWN)),
    scope: mostly(
      fc.constantFrom("V" as const, "L" as const, "U" as const),
      fc.constantFrom("?" as const, "absent" as const),
    ),
  }),
});

/** "gap", or the reason of an unknown result with its source. */
function outcome(result: TaxCardGap): string {
  if (result.kind === "gap") return "gap";
  const { reason } = result;
  return reason.kind === "unknown-value" ? `unknown ${reason.source}` : reason.kind;
}

describe("Invariant: the result is a gap exactly when none of the six reasons applies", () => {
  it("else it is unknown with the first reason that applies", () => {
    const seen = new Set<string>();
    fc.assert(
      fc.property(anyCaseArb, ({ tax, change }) => {
        const zone = tax.finnmark_zone;
        const reasons: readonly (readonly [string, boolean])[] = [
          ["no-card-interest", tax.card_interest_ore === null],
          ["no-expected-interest", tax.expected_interest_ore === null],
          ["missing-year", tax.income_year !== YEAR],
          ["proposal-year", change.status === "proposal"],
          [`unknown ${rateSource(zone)}`, (zone ? change.zone_rate : change.rate) === UNKNOWN],
          [`unknown ${SCOPE}`, change.scope === "?" || change.scope === "absent"],
        ];
        const want = reasons.find(([, applies]) => applies)?.[0] ?? "gap";
        const result = taxCardGap(dataOf(change), tax);
        expect(outcome(result)).toBe(want);
        expect(result.year).toBe(tax.income_year);
        seen.add(want);
      }),
      { numRuns: 500 },
    );
    // Each reason came first at least once, the unknown rate in both zones.
    expect([...seen].sort()).toEqual(
      [
        "gap",
        "no-card-interest",
        "no-expected-interest",
        "missing-year",
        "proposal-year",
        `unknown ${rateSource(false)}`,
        `unknown ${rateSource(true)}`,
        `unknown ${SCOPE}`,
      ].sort(),
    );
  });
});

describe("Invariant: pure and deterministic; the arguments are not mutated", () => {
  /** Everything in the data that the function can read, as text. */
  const contentOf = (data: FactsData): string =>
    JSON.stringify([allFacts(data.facts), [...data.taxYears]], (_, v: unknown) =>
      typeof v === "bigint" ? String(v) : v,
    );

  it("the same arguments give the same result, also after another call; frozen settings are accepted", () => {
    const seen = { gap: 0, unknown: 0 };
    fc.assert(
      fc.property(anyCaseArb, anyCaseArb, ({ tax, change }, other) => {
        const data = dataOf(change);
        const frozen = Object.freeze({ ...tax });
        const before = contentOf(data);

        const first = taxCardGap(data, frozen);
        const copy = structuredClone(first);
        taxCardGap(dataOf(other.change), other.tax);
        expect(taxCardGap(data, frozen)).toStrictEqual(copy);
        // Equal arguments that are other objects.
        expect(taxCardGap(dataOf(change), tax)).toStrictEqual(copy);
        // The later calls did not change the first result.
        expect(first).toStrictEqual(copy);

        expect(contentOf(data)).toBe(before);
        expect(frozen).toStrictEqual(tax);
        seen[first.kind] += 1;
      }),
    );
    expect(seen.gap).toBeGreaterThan(0);
    expect(seen.unknown).toBeGreaterThan(0);
  });
});
