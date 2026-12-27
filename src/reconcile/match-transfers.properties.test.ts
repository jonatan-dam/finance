// T092 reconcile: property tests for matchTransfers (src/reconcile/SPEC.md § Invariants, the list for
// `matchTransfers`; also TM7). Few different accounts, dates and amounts, 0 included, so that ties occur. Each
// property counts what it met, and requires every kind at least once. All data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addDays, daysBetween, m } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js"; // also the fixed fast-check seed
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { byRecord } from "../../tests/helpers/transfers.js";
import { negate } from "../core/index.js";
import type { TransferMatches, TransferPair, TransferRecord } from "./index.js";
import { matchTransfers } from "./index.js";

const RUNS = { numRuns: 1_000 };

// ---- Generators ----

/** Ids and accounts for which code-unit order and locale order differ. */
const accountArb = fc.constantFrom("acc-001", "acc-002", "acc-a", "acc-B");
const idArb = fc.constantFrom("a", "B", "c", "D", "10", "9");
/** Ten days across the end of February 2026. */
const dayArb = fc.integer({ min: 0, max: 9 }).map((n) => addDays("2026-02-24", n));
const amountArb = fc
  .oneof(
    { weight: 6, arbitrary: fc.constantFrom(-500, 500) },
    { weight: 2, arbitrary: fc.constantFrom(-501, 501) },
    { weight: 1, arbitrary: fc.constantFrom(0, -MAX, MAX) },
  )
  .map(m);

/** What says which record it is: no two records of an input have the same. */
const keyOf = ({ accountId, id }: TransferRecord): string => JSON.stringify([accountId, id]);

const recordsArb: fc.Arbitrary<TransferRecord[]> = fc.uniqueArray(
  fc.record({ accountId: accountArb, id: idArb, bookingDate: dayArb, amount: amountArb }),
  { selector: keyOf, maxLength: 12 },
);
/** Up to the largest value but one, so that one more is still accepted. */
const maxDaysArb = fc.oneof(
  { weight: 8, arbitrary: fc.integer({ min: 0, max: 5 }) },
  { weight: 1, arbitrary: fc.constantFrom(31, MAX - 1) },
);
const inputArb = fc.record({ records: recordsArb, maxDays: maxDaysArb });

// ---- Reading a result ----

const distance = (a: TransferRecord, b: TransferRecord): number =>
  Math.abs(daysBetween(a.bookingDate, b.bookingDate));

/** § Which records can be a pair. */
const areCandidates = (a: TransferRecord, b: TransferRecord, maxDays: number): boolean =>
  a.accountId !== b.accountId &&
  a.amount !== 0 &&
  a.amount + b.amount === 0 &&
  distance(a, b) <= maxDays;

const sidesOf = ({ from, to }: TransferPair): TransferRecord[] => [from, to];
const recordsOf = ({ pairs, ambiguous }: TransferMatches): TransferRecord[] => [
  ...pairs.flatMap(sidesOf),
  ...ambiguous.flat(),
];

/** The records of the input that are in neither list. */
function leftOver(records: readonly TransferRecord[], result: TransferMatches): TransferRecord[] {
  const used = new Set(recordsOf(result).map(keyOf));
  return records.filter((record) => !used.has(keyOf(record)));
}

/** The pairs and groups as sorted texts, for comparing two results as sets. */
const asSet = ({ pairs, ambiguous }: TransferMatches) => ({
  pairs: pairs.map(({ from, to }) => JSON.stringify([from, to].map(keyOf))).sort(),
  ambiguous: ambiguous.map((group) => JSON.stringify(group.map(keyOf))).sort(),
});

type Kind = "pair" | "group" | "left over";

/** Counts what a property met, and requires each kind at least once at the end. */
function tally<K extends string = never>(...more: readonly K[]) {
  const counts = new Map<string, number>(
    ["pair", "group", "left over", ...more].map((kind) => [kind, 0]),
  );
  const count = (kind: Kind | K) => counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return {
    count,
    countIn: (records: readonly TransferRecord[], result: TransferMatches) => {
      if (result.pairs.length > 0) count("pair");
      if (result.ambiguous.length > 0) count("group");
      if (leftOver(records, result).length > 0) count("left over");
    },
    expectEach: () => {
      for (const [kind, n] of counts) expect(n, `no case of "${kind}"`).toBeGreaterThan(0);
    },
  };
}

describe("§ Invariants, properties of matchTransfers", () => {
  it("same input, same result, in any order of the records", () => {
    const met = tally();
    const anyOrder = inputArb.chain(({ records, maxDays }) =>
      fc.record({
        records: fc.constant(records),
        maxDays: fc.constant(maxDays),
        shuffled: fc.shuffledSubarray(records, { minLength: records.length }),
      }),
    );
    fc.assert(
      fc.property(anyOrder, ({ records, maxDays, shuffled }) => {
        const result = matchTransfers(records, maxDays);
        expect(matchTransfers(records, maxDays)).toStrictEqual(result);
        expect(matchTransfers(shuffled, maxDays)).toStrictEqual(result);
        met.countIn(records, result);
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("a record is in at most one pair or group, and every record in the result is in the input", () => {
    const met = tally();
    fc.assert(
      fc.property(inputArb, ({ records, maxDays }) => {
        const result = matchTransfers(records, maxDays);
        const used = recordsOf(result);
        expect(new Set(used.map(keyOf)).size).toBe(used.length);
        const input = new Map(records.map((record) => [keyOf(record), record]));
        for (const record of used) expect(record).toStrictEqual(input.get(keyOf(record)));
        met.countIn(records, result);
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("the two of every pair are candidates, and from.amount is negative", () => {
    const met = tally("the same day", "from first", "to first", "maxDays apart");
    fc.assert(
      fc.property(inputArb, ({ records, maxDays }) => {
        const result = matchTransfers(records, maxDays);
        for (const { from, to } of result.pairs) {
          expect(areCandidates(from, to, maxDays)).toBe(true);
          expect(from.amount).toBeLessThan(0);
          const days = daysBetween(from.bookingDate, to.bookingDate);
          met.count(days === 0 ? "the same day" : days > 0 ? "from first" : "to first");
          if (distance(from, to) === maxDays) met.count("maxDays apart");
        }
        met.countIn(records, result);
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("every group has at least three records of two accounts, one absolute amount and both signs", () => {
    const met = tally("three records", "more records");
    fc.assert(
      fc.property(inputArb, ({ records, maxDays }) => {
        const result = matchTransfers(records, maxDays);
        for (const group of result.ambiguous) {
          expect(group.length).toBeGreaterThanOrEqual(3);
          expect(new Set(group.map(({ accountId }) => accountId)).size).toBeGreaterThanOrEqual(2);
          expect(new Set(group.map(({ amount }) => Math.abs(amount))).size).toBe(1);
          expect(new Set(group.map(({ amount }) => Math.sign(amount)))).toEqual(new Set([-1, 1]));
          met.count(group.length === 3 ? "three records" : "more records");
        }
        met.countIn(records, result);
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("no two records in neither list are candidates, and none was as near to a side of a pair", () => {
    const met = tally("two left over", "a candidate further away than the pair");
    fc.assert(
      fc.property(inputArb, ({ records, maxDays }) => {
        const result = matchTransfers(records, maxDays);
        const left = leftOver(records, result);
        for (const [i, a] of left.entries())
          for (const b of left.slice(i + 1)) {
            expect(areCandidates(a, b, maxDays)).toBe(false);
            met.count("two left over");
          }
        for (const pair of result.pairs)
          for (const side of sidesOf(pair))
            for (const record of left) {
              expect(areCandidates(record, side, distance(pair.from, pair.to))).toBe(false);
              if (areCandidates(record, side, maxDays))
                met.count("a candidate further away than the pair");
            }
        met.countIn(records, result);
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("with maxDays one higher, every pair and every group is still in the result", () => {
    const met = tally("one pair more", "one group more");
    fc.assert(
      fc.property(inputArb, ({ records, maxDays }) => {
        const result = matchTransfers(records, maxDays);
        const wider = matchTransfers(records, maxDays + 1);
        expect(wider.pairs).toEqual(expect.arrayContaining([...result.pairs]));
        expect(wider.ambiguous).toEqual(expect.arrayContaining([...result.ambiguous]));
        if (wider.pairs.length > result.pairs.length) met.count("one pair more");
        if (wider.ambiguous.length > result.ambiguous.length) met.count("one group more");
        met.countIn(records, result);
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("records with different absolute amounts have no effect on each other", () => {
    const met = tally("two amounts with a result");
    fc.assert(
      fc.property(inputArb, ({ records, maxDays }) => {
        const together = matchTransfers(records, maxDays);
        const amounts = [...new Set(records.map(({ amount }) => Math.abs(amount)))];
        const apart = amounts.map((size) =>
          matchTransfers(
            records.filter(({ amount }) => Math.abs(amount) === size),
            maxDays,
          ),
        );
        expect(asSet(together)).toEqual(
          asSet({
            pairs: apart.flatMap(({ pairs }) => pairs),
            ambiguous: apart.flatMap(({ ambiguous }) => ambiguous),
          }),
        );
        if (apart.filter((result) => recordsOf(result).length > 0).length > 1)
          met.count("two amounts with a result");
        met.countIn(records, together);
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("with the sign of all amounts turned round, from and to change over and the groups are the same", () => {
    const met = tally();
    const turned = (record: TransferRecord): TransferRecord => ({
      ...record,
      amount: negate(record.amount),
    });
    fc.assert(
      fc.property(inputArb, ({ records, maxDays }) => {
        const result = matchTransfers(records, maxDays);
        const back = matchTransfers(records.map(turned), maxDays);
        expect(asSet(back)).toEqual(
          asSet({
            pairs: result.pairs.map(({ from, to }) => ({ from: turned(to), to: turned(from) })),
            ambiguous: result.ambiguous,
          }),
        );
        met.countIn(records, result);
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("TM7 pairs by `from`, groups by their first record, and the records in a group are in order", () => {
    const met = tally("two pairs", "two groups");
    const expectSorted = (records: readonly TransferRecord[]) => {
      expect(records).toStrictEqual([...records].sort(byRecord));
    };
    fc.assert(
      fc.property(inputArb, ({ records, maxDays }) => {
        const result = matchTransfers(records, maxDays);
        expectSorted(result.pairs.map(({ from }) => from));
        expectSorted(result.ambiguous.flatMap((group) => group.slice(0, 1)));
        result.ambiguous.forEach(expectSorted);
        if (result.pairs.length > 1) met.count("two pairs");
        if (result.ambiguous.length > 1) met.count("two groups");
        met.countIn(records, result);
      }),
      RUNS,
    );
    met.expectEach();
  });
});
