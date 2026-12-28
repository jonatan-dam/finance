// T138 investments: property tests for every invariant (src/investments/SPEC.md § Invariants; acceptance criterion
// IV12), over lists of 0 to 40 documents for 1 to 5 funds, with corrections and withdrawals. Each property counts the
// kinds of case it met, and requires at least one of each. Every fund, day and amount is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tally } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  DAYS,
  entryArb,
  FUND_IDS,
  listArb,
  lookedUp,
  NEW_MOVEMENT_ID,
  reordered,
  unordered,
  withFundsFirst,
  withoutKey,
} from "../../tests/helpers/investment-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { countedOf } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney, unwrap } from "../../tests/helpers/money.js"; // also the fixed fast-check seed
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/reconcile.js";
import { allocateByWeights, ore } from "../core/index.js";
import type {
  FundOverview,
  InvestmentDocument,
  InvestmentDraft,
  InvestmentOverview,
  PartialSum,
} from "./index.js";
import { createInvestmentDocument, investmentOverview, readInvestments } from "./index.js";

const RUNS = { numRuns: 500 };
const TIME_LIMIT = 60_000;

const stored = (draft: InvestmentDraft): InvestmentDocument => ({ version: 1, ...draft });
const overviewOf = (drafts: readonly InvestmentDraft[]): InvestmentOverview =>
  investmentOverview(countedOf(drafts));

/** A list, and one more entry that may follow it. */
const listAndNextArb = listArb.chain(({ fundIds, drafts }) =>
  entryArb(fundIds).map((entry) => {
    const all = withFundsFirst([...drafts, entry]);
    return { drafts, next: all.at(-1) ?? entry };
  }),
);

const kindOf = (draft: InvestmentDraft) => {
  const content = {
    fund: () => draft.kind === "fund" && draft.fund,
    opening: () => draft.kind === "opening" && draft.opening,
    movement: () => draft.kind === "movement" && draft.movement,
    value: () => draft.kind === "value" && draft.value,
  }[draft.kind]();
  return content === null ? (`${draft.kind}, null` as const) : draft.kind;
};
const EVERY_KIND = [
  "fund",
  "fund, null",
  "opening",
  "opening, null",
  "movement",
  "movement, null",
  "value",
  "value, null",
] as const;

describe("IV12 invariants of the stored documents", () => {
  it(
    "the last document of each key counts, and the result has the order of the SPEC",
    () => {
      const met = tally("no documents", "40 documents", "5 funds count", "none counts");
      fc.assert(
        fc.property(listArb, ({ drafts }) => {
          const investments = countedOf(drafts);
          expect(investments).toStrictEqual(lookedUp(drafts));
          if (drafts.length === 0) met.count("no documents");
          if (drafts.length === 40) met.count("40 documents");
          if (investments.funds.length === 5) met.count("5 funds count");
          if (drafts.length > 0 && investments.funds.length === 0) met.count("none counts");
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "a document that createInvestmentDocument gives can be added at the end, also through JSON and after others",
    () => {
      const met = tally(...EVERY_KIND, "refused", "others in between");
      /** Ids, names and days of drafts that the rules refuse, and text that is stored in another form. */
      const wildArb = fc.record({
        kind: fc.constant("fund"),
        fundId: fc.constantFrom(...FUND_IDS, "Fund A", ""),
        fund: fc.record({
          name: fc.oneof(
            fc.constantFrom("  Example fund A ", "A\u030Angstrom", "e\u0301".repeat(100)),
            fc.string({ unit: "binary", maxLength: 8 }),
          ),
          group: fc.option(fc.string({ unit: "binary", maxLength: 8 }), { nil: null }),
        }),
      });
      const inputArb = listArb.chain(({ fundIds, drafts }) =>
        fc.record({
          drafts: fc.constant(drafts),
          split: fc.integer({ min: 0, max: drafts.length }),
          draft: fc.oneof(
            { weight: 6, arbitrary: entryArb(fundIds) },
            { weight: 2, arbitrary: wildArb },
          ),
          today: fc.constantFrom("2030-02-28", "2030-06-30", "9999-12-31"),
        }),
      );
      fc.assert(
        fc.property(inputArb, ({ drafts, split, draft, today }) => {
          const current = countedOf(drafts.slice(0, split));
          const made = createInvestmentDocument(deepFreeze(draft), current, today);
          if (!made.ok) {
            met.count("refused");
            return;
          }
          met.count(kindOf(made.value));
          if (split < drafts.length) met.count("others in between");
          const json: unknown = JSON.parse(JSON.stringify(made.value));
          expect(json).toStrictEqual(made.value);
          for (const before of [drafts.slice(0, split), drafts]) {
            const documents = before.map(stored);
            const longer = readInvestments([...documents, made.value]);
            expect(longer).toMatchObject({ ok: true });
            expect(readInvestments([...documents, json])).toStrictEqual(longer);
          }
        }),
        { numRuns: 1_000 },
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "an entry changes nothing of any other key, and the same document twice in a row is as once",
    () => {
      const met = tally(...EVERY_KIND, "a fund is brought back", "something changes");
      fc.assert(
        fc.property(listAndNextArb, ({ drafts, next }) => {
          const before = countedOf(drafts);
          const after = countedOf([...drafts, next]);
          expect(withoutKey(after, next)).toStrictEqual(withoutKey(before, next));
          expect(countedOf([...drafts, next, next])).toStrictEqual(after);
          met.count(kindOf(next));
          if (JSON.stringify(before) !== JSON.stringify(after)) met.count("something changes");
          if (next.kind !== "fund") return;
          // The fund itself: its entries stay as they were, also when it did not count for a while.
          const own = (list: typeof after) => list.funds.find((f) => f.fundId === next.fundId);
          expect(own(after) === undefined).toBe(next.fund === null);
          const [old, now] = [own(before), own(after)];
          if (now === undefined) return;
          expect(now).toMatchObject({ ...next.fund });
          if (old !== undefined)
            expect({ ...now, ...next.fund }).toStrictEqual({ ...old, ...next.fund });
          else if (drafts.some((d) => d.kind === "fund" && d.fundId === next.fundId))
            met.count("a fund is brought back");
        }),
        { numRuns: 1_000 },
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "the order of documents with different keys changes only the order of funds and of movements of one day",
    () => {
      const met = tally("another order of documents", "another order in the result");
      const picksArb = fc.array(fc.nat(), { minLength: 40, maxLength: 40 });
      fc.assert(
        fc.property(listArb, picksArb, ({ drafts }, picks) => {
          const moved = reordered(drafts, picks);
          const [before, after] = [countedOf(drafts), countedOf(moved)];
          expect(unordered(after)).toStrictEqual(unordered(before));
          if (moved.some((draft, i) => draft !== drafts[i]))
            met.count("another order of documents");
          if (JSON.stringify(before) !== JSON.stringify(after))
            met.count("another order in the result");
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "funds have unique ids, the days of values rise strictly, and movements are ordered by day",
    () => {
      const met = tally("two funds", "two values", "two movements of one day");
      fc.assert(
        fc.property(listArb, ({ drafts }) => {
          const { funds } = countedOf(drafts);
          expect(new Set(funds.map((f) => f.fundId)).size).toBe(funds.length);
          if (funds.length > 1) met.count("two funds");
          for (const { values, movements } of funds) {
            const days = values.map((v) => v.day);
            expect(days).toEqual([...new Set(days)].sort());
            if (days.length > 1) met.count("two values");
            const moved = movements.map((x) => x.day);
            expect(moved).toEqual(moved.toSorted());
            if (new Set(moved).size < moved.length) met.count("two movements of one day");
          }
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );
});

/** The sum of amounts, without rounding. */
const exactSum = (amounts: readonly number[]): bigint =>
  amounts.reduce((total, amount) => total + BigInt(amount), 0n);

describe("IV12 invariants of the overview", () => {
  it(
    "a known gain is value + (received − later received) − (paid in − later paid in), exactly",
    () => {
      const met = tally("gain", "loss", "with later movements", "with an opening", "no gain");
      fc.assert(
        fc.property(listArb, ({ drafts }) => {
          const investments = countedOf(drafts);
          investmentOverview(investments).funds.forEach(({ gain, value, paidIn, received }, i) => {
            if (!gain.known) {
              met.count("no gain");
              return;
            }
            if (!value.known || !paidIn.known) throw new Error("a gain without its figures");
            const { later } = value;
            expectValidMoney(gain.amount);
            expect(BigInt(gain.amount)).toBe(
              exactSum([
                value.amount,
                received,
                0 - later.received,
                0 - paidIn.amount,
                later.paidIn,
              ]),
            );
            met.count(gain.amount < 0 ? "loss" : "gain");
            if (later.count > 0) met.count("with later movements");
            if (investments.funds[i]?.opening) met.count("with an opening");
          });
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  const newMovementArb = listArb.chain(({ fundIds, drafts }) =>
    fc.record({
      drafts: fc.constant(drafts),
      fundId: fc.constantFrom(...fundIds),
      type: fc.constantFrom("purchase", "sale", "payout"),
      day: fc.constantFrom(...DAYS),
      amount: fc.integer({ min: 1, max: 300_000 }).map(ore),
    }),
  );
  const paidInOf = ({ funds, total }: InvestmentOverview) => [
    funds.map((f) => f.paidIn),
    total.paidIn,
  ];
  const gainOf = ({ funds, total }: InvestmentOverview) => [funds.map((f) => f.gain), total.gain];

  it(
    "a new sale or payout never changes what was paid in",
    () => {
      const met = tally("known", "opening-unknown", "not-entered");
      fc.assert(
        fc.property(newMovementArb, ({ drafts, fundId, type, day, amount }) => {
          const before = overviewOf(drafts);
          const fund = before.funds.find((f) => f.fundId === fundId);
          if (fund === undefined || type === "purchase") return;
          const movement = { fundId, type, day, amount };
          const after = overviewOf([
            ...drafts,
            { kind: "movement", movementId: NEW_MOVEMENT_ID, movement },
          ]);
          expect(paidInOf(after)).toStrictEqual(paidInOf(before));
          expect(after).not.toStrictEqual(before);
          met.count(fund.paidIn.known ? "known" : fund.paidIn.reason);
        }),
        { numRuns: 1_000 },
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "a new movement on a day after that of the value never changes the gain",
    () => {
      const met = tally(
        "known",
        "value-before-opening",
        "opening-unknown",
        "not-entered",
        "purchase",
        "sale",
        "payout",
      );
      fc.assert(
        fc.property(newMovementArb, ({ drafts, fundId, type, day, amount }) => {
          const before = overviewOf(drafts);
          const fund = before.funds.find((f) => f.fundId === fundId);
          if (!fund?.value.known || day <= fund.value.day) return;
          const movement = { fundId, type, day, amount };
          const after = overviewOf([
            ...drafts,
            { kind: "movement", movementId: NEW_MOVEMENT_ID, movement },
          ]);
          expect(gainOf(after)).toStrictEqual(gainOf(before));
          expect(after).not.toStrictEqual(before);
          met.count(type);
          if (fund.gain.known) met.count("known");
          else if (fund.gain.reason !== "no-value") met.count(fund.gain.reason);
        }),
        { numRuns: 1_500 },
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "each fund is in a sum or in its `without`, and the sum is exactly that of the funds in it",
    () => {
      const met = tally("all funds", "some funds", "none of the funds");
      const expectSum = (
        sum: PartialSum,
        funds: readonly FundOverview[],
        key: "paidIn" | "value" | "gain",
      ): void => {
        const amounts: number[] = [];
        const without: string[] = [];
        for (const fund of funds) {
          const figure = fund[key];
          if (figure.known) amounts.push(figure.amount);
          else without.push(fund.fundId);
        }
        expect(sum.without).toStrictEqual(without);
        if (sum.amount === null) expect(amounts).toEqual([]);
        else {
          expect(amounts).not.toEqual([]);
          expectValidMoney(sum.amount);
          expect(BigInt(sum.amount)).toBe(exactSum(amounts));
        }
        if (funds.length > 0)
          met.count(
            without.length === 0
              ? "all funds"
              : amounts.length === 0
                ? "none of the funds"
                : "some funds",
          );
      };
      fc.assert(
        fc.property(listArb, ({ drafts }) => {
          const { funds, groups, total } = overviewOf(drafts);
          for (const key of ["paidIn", "value", "gain"] as const) expectSum(total[key], funds, key);
          expect(BigInt(total.received)).toBe(exactSum(funds.map((f) => f.received)));
          expect(groups.flatMap((g) => g.fundIds).toSorted()).toEqual(
            funds.map((f) => f.fundId).toSorted(),
          );
          for (const { group, fundIds, value } of groups) {
            const own = funds.filter((f) => f.group === group);
            expect(fundIds).toStrictEqual(own.map((f) => f.fundId));
            expectSum(value, own, "value");
          }
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "the shares are whole, add up to 10 000 for funds and groups, and are close to the exact ones",
    () => {
      const met = tally("total above 0", "total 0", "no value", "a group of several funds");
      fc.assert(
        fc.property(listArb, ({ drafts }) => {
          const { funds, groups, total } = overviewOf(drafts);
          const whole = BigInt(total.value.amount ?? 0);
          const values = funds.map((f) => (f.value.known ? f.value.amount : 0));
          if (whole === 0n) {
            for (const { share, value } of funds)
              expect(share).toStrictEqual({
                known: false,
                reason: value.known ? "total-zero" : "no-value",
              });
            for (const { share, value } of groups)
              expect(share).toStrictEqual({
                known: false,
                reason: value.amount === null ? "no-value" : "total-zero",
              });
            met.count(total.value.amount === null ? "no value" : "total 0");
            return;
          }
          met.count("total above 0");

          /** The basis points; fails unless they are whole, from 0 to 10 000 and within `n` of the exact share. */
          const checked = (basisPoints: number, value: number, n: number): number => {
            expect(Number.isInteger(basisPoints)).toBe(true);
            expect(basisPoints).toBeGreaterThanOrEqual(0);
            expect(basisPoints).toBeLessThanOrEqual(10_000);
            const off = BigInt(basisPoints) * whole - 10_000n * BigInt(value);
            expect(off < BigInt(n) * whole && -off < BigInt(n) * whole).toBe(true);
            return basisPoints;
          };
          const parts = allocateByWeights(ore(10_000), values);
          const points = new Map<string, number>();
          funds.forEach(({ fundId, value, share }, i) => {
            expect(share).toStrictEqual(
              value.known
                ? { known: true, basisPoints: parts[i] }
                : { known: false, reason: "no-value" },
            );
            if (share.known) points.set(fundId, checked(share.basisPoints, values[i] ?? 0, 1));
          });
          expect([...points.values()].reduce((a, b) => a + b, 0)).toBe(10_000);

          let sum = 0;
          for (const { fundIds, value, share } of groups) {
            const own = fundIds.flatMap((id) => points.get(id) ?? []);
            expect(share.known).toBe(own.length > 0);
            if (!share.known || value.amount === null) {
              expect(share).toStrictEqual({ known: false, reason: "no-value" });
              continue;
            }
            expect(share.basisPoints).toBe(own.reduce((a, b) => a + b, 0));
            sum += checked(share.basisPoints, value.amount, own.length);
            if (own.length > 1) met.count("a group of several funds");
          }
          expect(sum).toBe(10_000);
          expect(exactSum(groups.map((g) => g.value.amount ?? 0))).toBe(whole);
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "pure and deterministic: the same arguments give the same result, and none is changed",
    () => {
      const met = tally("made", "refused");
      fc.assert(
        fc.property(listAndNextArb, ({ drafts, next }) => {
          const documents = drafts.map(stored);
          const copy = structuredClone(documents);
          const current = unwrap(readInvestments(documents));
          expect(documents).toStrictEqual(copy);
          expect(readInvestments(deepFreeze(copy))).toStrictEqual({ ok: true, value: current });

          const kept = structuredClone(current);
          const overview = investmentOverview(current);
          const draft = structuredClone(next);
          const made = createInvestmentDocument(draft, current, "2030-06-30");
          expect(current).toStrictEqual(kept);
          expect(draft).toStrictEqual(next);
          deepFreeze([kept, next]);
          expect(investmentOverview(kept)).toStrictEqual(overview);
          expect(createInvestmentDocument(next, kept, "2030-06-30")).toStrictEqual(made);
          met.count(made.ok ? "made" : "refused");
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );
});
