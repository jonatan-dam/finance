// T104 alerts: property tests for taxCardAlerts (src/alerts/SPEC.md § Invariants, the list "Tax-card gap"). Each
// property counts what it met, and requires every kind at least once. All data is synthetic; amounts in øre.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { messageOf, tally } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX, nonNegativeSafeIntArb } from "../../tests/helpers/money.js"; // also the fixed fast-check seed
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Interest,
  NONE,
  TAX_TEXT,
  taxGap,
  taxKey,
  UNKNOWN_REASONS,
} from "../../tests/helpers/tax-card-alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { interestPairArb, unknownResult } from "../../tests/helpers/tax-card-gap.js";
import type { TaxCardGap } from "../tax/index.js";
import { planAlerts, taxCardAlerts } from "./index.js";

const RUNS = { numRuns: 1_000 };

// ---- Generators ----

/** The income years that the config accepts. */
const yearArb = fc.oneof(fc.constantFrom(2000, 2030, 2100), fc.integer({ min: 2000, max: 2100 }));

/** One case: the amounts, the size of the gap, and two thresholds, the lower one first. */
type Case = {
  readonly interest: Interest & { readonly year: number };
  readonly size: number;
  readonly low: number;
  readonly high: number;
};

/** A threshold of 0 to the largest Money, often the size of the gap or 1 øre from it. */
const thresholdArb = (size: number): fc.Arbitrary<number> =>
  fc.oneof(
    { weight: 1, arbitrary: nonNegativeSafeIntArb },
    { weight: 1, arbitrary: fc.integer({ min: 0, max: size }) },
    {
      weight: 2,
      arbitrary: fc.constantFrom(Math.max(size - 1, 0), size, Math.min(size + 1, MAX)),
    },
  );

/** The size of a gap is 0 to the difference between the two amounts: a rate is 0 to 100 %. */
const caseArb: fc.Arbitrary<Case> = fc
  .tuple(yearArb, interestPairArb)
  .chain(([year, [card, expected]]) => {
    const most = Math.abs(expected - card);
    return fc.oneof(fc.constant(most), fc.integer({ min: 0, max: most })).chain((size) =>
      fc.tuple(thresholdArb(size), thresholdArb(size)).map(([a, b]) => ({
        interest: { year, card, expected },
        size,
        low: Math.min(a, b),
        high: Math.max(a, b),
      })),
    );
  });

/** The gap in øre: above 0 when more interest is expected than the card counts on. */
const signed = ({ interest: { card, expected }, size }: Case): number =>
  expected < card && size > 0 ? -size : size;

const resultOf = (one: Case): TaxCardGap => taxGap(one.interest, signed(one));

const unknownArb: fc.Arbitrary<TaxCardGap> = fc
  .tuple(yearArb, fc.constantFrom(...UNKNOWN_REASONS))
  .map(([year, reason]) => unknownResult(reason, year));

describe("§ Invariants, properties of taxCardAlerts", () => {
  it("TA2, TA3 at most one alert is due, with one of the two fixed texts, and it is the one of the table", () => {
    const met = tally("too much", "too little", "at a limit", "between", "no gap");
    fc.assert(
      fc.property(caseArb, (one) => {
        const gap = signed(one);
        const result = taxCardAlerts(resultOf(one), m(one.low));
        const key = taxKey(one.interest);
        if (gap > one.low) {
          met.count("too much");
          expect(result).toStrictEqual({ due: [{ key, text: TAX_TEXT["too much"] }], over: [] });
        } else if (gap < -one.low) {
          met.count("too little");
          expect(result).toStrictEqual({ due: [{ key, text: TAX_TEXT["too little"] }], over: [] });
        } else {
          met.count(gap === 0 ? "no gap" : one.size === one.low ? "at a limit" : "between");
          expect(result).toStrictEqual(NONE);
        }
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("TA2 unknown gives no alert, whatever the year, the reason and the threshold", () => {
    const met = tally(...UNKNOWN_REASONS.map(({ kind }) => kind));
    fc.assert(
      fc.property(unknownArb, nonNegativeSafeIntArb, (result, threshold) => {
        expect(taxCardAlerts(result, m(threshold))).toStrictEqual(NONE);
        if (result.kind === "unknown") met.count(result.reason.kind);
      }),
    );
    met.expectEach();
  });

  it("a higher threshold never makes an alert due that was not due with a lower one", () => {
    const met = tally("due with both", "due with the lower one", "due with none");
    fc.assert(
      fc.property(caseArb, (one) => {
        const lower = taxCardAlerts(resultOf(one), m(one.low)).due;
        const higher = taxCardAlerts(resultOf(one), m(one.high)).due;
        if (higher.length > 0) {
          met.count("due with both");
          expect(higher).toStrictEqual(lower);
        } else met.count(lower.length > 0 ? "due with the lower one" : "due with none");
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("the same size of gap with the other sign gives the other text, or none in both cases", () => {
    const met = tally("too much first", "too little first", "none in both");
    fc.assert(
      fc.property(caseArb, (one) => {
        const { year, card, expected } = one.interest;
        const other: Case = { ...one, interest: { year, card: expected, expected: card } };
        const texts = [one, other].map((c) =>
          taxCardAlerts(resultOf(c), m(one.low)).due.map(({ text }) => text),
        );
        if (texts.flat().length === 0) {
          met.count("none in both");
          return;
        }
        const muchFirst = texts[0]?.[0] === TAX_TEXT["too much"];
        met.count(muchFirst ? "too much first" : "too little first");
        const both = [[TAX_TEXT["too much"]], [TAX_TEXT["too little"]]];
        expect(texts).toEqual(muchFirst ? both : both.reverse());
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("TA3 two results have the same key only when the year and both amounts are the same", () => {
    // Few digits, so that the parts of two keys would often be equal when they are joined in another way.
    const amountArb = fc.constantFrom(0, 1, 10, 11, 20, 101, 110, 111, 2030);
    const interestArb = fc
      .record({ year: fc.constantFrom(2030, 2031), card: amountArb, expected: amountArb })
      .filter(({ card, expected }) => card !== expected);
    const pairArb = fc.oneof(
      { weight: 3, arbitrary: fc.tuple(interestArb, interestArb) },
      { weight: 1, arbitrary: interestArb.map((one) => [one, { ...one }] as const) },
      {
        weight: 1,
        arbitrary: interestArb.map(
          (one) => [one, { ...one, card: one.expected, expected: one.card }] as const,
        ),
      },
    );
    const keyFor = ({ year, card, expected }: Case["interest"], size: number) => {
      const { due } = taxCardAlerts(
        taxGap({ year, card, expected }, expected > card ? size : -size),
        m(0),
      );
      expect(due).toHaveLength(1);
      return due[0]?.key;
    };
    const met = tally("the same three", "the amounts exchanged", "different");
    fc.assert(
      fc.property(pairArb, ([a, b]) => {
        // The gaps differ where they can, because the gap is not a part of the key.
        const [one, two] = [keyFor(a, 1), keyFor(b, Math.abs(b.expected - b.card))];
        if (a.year === b.year && a.card === b.card && a.expected === b.expected) {
          met.count("the same three");
          expect(two).toBe(one);
          return;
        }
        const exchanged = a.year === b.year && a.card === b.expected && a.expected === b.card;
        met.count(exchanged ? "the amounts exchanged" : "different");
        expect(two).not.toBe(one);
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("planning again with keysIfSent as sentKeys gives no message for the same result", () => {
    const met = tally("a message first", "no message first");
    fc.assert(
      fc.property(caseArb, (one) => {
        const found = [taxCardAlerts(resultOf(one), m(one.low))];
        const { message, keysIfSent } = planAlerts(found, []);
        met.count(message === null ? "no message first" : "a message first");
        expect(planAlerts(found, keysIfSent)).toStrictEqual({
          message: null,
          keysIfSent,
          keysIfNotSent: keysIfSent,
        });
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("an alert that was sent is not planned again for the same amounts, whatever the threshold is then", () => {
    const met = tally("still due", "no longer due", "a lower threshold", "a higher threshold");
    fc.assert(
      fc.property(caseArb, fc.boolean(), (one, up) => {
        const [before, after] = up ? [one.low, one.high] : [one.high, one.low];
        const first = taxCardAlerts(resultOf(one), m(before));
        const { message, keysIfSent } = planAlerts([first], []);
        if (message === null) return; // nothing was sent
        expect(message).toStrictEqual(
          messageOf(TAX_TEXT[signed(one) > 0 ? "too much" : "too little"]),
        );
        const again = taxCardAlerts(resultOf(one), m(after));
        met.count(again.due.length > 0 ? "still due" : "no longer due");
        if (after !== before) met.count(up ? "a higher threshold" : "a lower threshold");
        expect(planAlerts([again], keysIfSent)).toStrictEqual({
          message: null,
          keysIfSent,
          keysIfNotSent: keysIfSent,
        });
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("the function is pure: the same input gives the same result, and no argument is changed", () => {
    const met = tally("an alert", "none", "unknown");
    const inputArb = fc.oneof(
      { weight: 4, arbitrary: caseArb.map((one) => ({ gap: resultOf(one), threshold: one.low })) },
      { weight: 1, arbitrary: unknownArb.map((gap) => ({ gap, threshold: 0 })) },
    );
    fc.assert(
      fc.property(inputArb, ({ gap, threshold }) => {
        const before = structuredClone(gap);
        const result = taxCardAlerts(deepFreeze(gap), m(threshold));
        const saved = structuredClone(result);
        expect(taxCardAlerts(gap, m(threshold))).toStrictEqual(saved);
        expect(gap).toStrictEqual(before);
        met.count(gap.kind === "unknown" ? "unknown" : result.due.length > 0 ? "an alert" : "none");
      }),
      RUNS,
    );
    met.expectEach();
  });
});
