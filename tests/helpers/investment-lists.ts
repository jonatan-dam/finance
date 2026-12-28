// Generated lists of entries for the property tests of src/investments (T138; src/investments/SPEC.md § Invariants):
// 0 to 40 entries for 1 to 5 funds, with corrections and withdrawals, and always accepted by the rules of the SPEC.
// Test code only; nothing here is the implementation. Every fund, id, day and amount is synthetic.
import * as fc from "fast-check";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { ore } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/investments
import type { InvestmentDraft, InvestmentFund, Investments } from "../../src/investments/index.js";
import { LARGEST } from "./investments.js";

export const FUND_IDS = ["fund-a", "0", "z".repeat(64), "b-", "fund-e"] as const;
const MOVEMENT_IDS = ["m1", "m2", "m3", "m4", "m5", "m6", "m7", "9", "y".repeat(64)] as const;
/** The id of a movement that no generated list has. */
export const NEW_MOVEMENT_ID = "new-movement";

/** Few days, so that entries of one key and of one day are common; the first and the last date there is among them. */
export const DAYS = [
  "0000-01-01",
  "2029-12-31",
  "2030-01-10",
  "2030-01-31",
  "2030-02-28",
  "2030-03-31",
  "2030-06-30",
  "9999-12-31",
] as const;
const FIRST_DAY = DAYS[0];
const LAST_DAY = DAYS[7];

const dayArb = fc.oneof(
  { weight: 12, arbitrary: fc.constantFrom(...DAYS.slice(1, 7)) },
  { weight: 1, arbitrary: fc.constantFrom(FIRST_DAY, LAST_DAY) },
);
const amountArb = (min: 0 | 1) =>
  fc
    .oneof(
      { weight: 5, arbitrary: fc.integer({ min, max: 300_000 }) },
      { weight: 2, arbitrary: fc.integer({ min, max: LARGEST }) },
      { weight: 2, arbitrary: fc.constantFrom(min, LARGEST) },
    )
    .map(ore);
const nameArb = fc.oneof(
  fc.constantFrom("Example fund A", "Example fund B", "x", "b".repeat(100), "\u00C5ngstrom"),
  fc
    .string({ minLength: 1, maxLength: 100 })
    .map((text) => text.trim())
    .filter((text) => text !== ""),
);
const groupArb = fc.constantFrom(null, "Stocks", "Bonds", "stocks", "x");
const typeArb = fc.constantFrom("purchase", "sale", "payout");

/** One entry for one of these funds; about one of six withdraws. */
export const entryArb = (fundIds: readonly string[]): fc.Arbitrary<InvestmentDraft> => {
  const fundId = fc.constantFrom(...fundIds);
  const orNull = <T>(content: fc.Arbitrary<T>) => fc.option(content, { nil: null, freq: 5 });
  const drafts = fc.oneof(
    {
      weight: 3,
      arbitrary: fc.record({
        kind: fc.constant("fund"),
        fundId,
        fund: orNull(fc.record({ name: nameArb, group: groupArb })),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant("opening"),
        fundId,
        opening: orNull(
          fc.record({ day: dayArb, paidIn: fc.option(amountArb(0), { nil: null, freq: 4 }) }),
        ),
      }),
    },
    {
      weight: 6,
      arbitrary: fc.record({
        kind: fc.constant("movement"),
        movementId: fc.constantFrom(...MOVEMENT_IDS),
        movement: orNull(fc.record({ fundId, type: typeArb, day: dayArb, amount: amountArb(1) })),
      }),
    },
    {
      weight: 5,
      arbitrary: fc.record({
        kind: fc.constant("value"),
        fundId,
        day: dayArb,
        value: orNull(amountArb(0)),
      }),
    },
  );
  return drafts.map((draft) => structuredClone(draft)); // fast-check also makes objects without a prototype
};

/** The fund that must have been added before this entry; null when none must. */
export function fundNeeded(draft: InvestmentDraft): string | null {
  if (draft.kind === "fund") return draft.fund === null ? draft.fundId : null;
  if (draft.kind === "movement") return draft.movement?.fundId ?? null;
  return draft.fundId;
}

/** The entries, where the first one of a fund that was not added yet adds that fund instead. */
export function withFundsFirst(drafts: readonly InvestmentDraft[]): InvestmentDraft[] {
  const added = new Set<string>();
  return drafts.map((draft): InvestmentDraft => {
    const needed = fundNeeded(draft);
    if (needed !== null && !added.has(needed)) {
      added.add(needed);
      return { kind: "fund", fundId: needed, fund: { name: `Example ${needed}`, group: null } };
    }
    if (draft.kind === "fund") added.add(draft.fundId);
    return draft;
  });
}

/** The ids of 1 to 5 funds. */
const fundIdsArb = fc.integer({ min: 1, max: 5 }).map((n) => FUND_IDS.slice(0, n));

/** A list that `readInvestments` must accept, and the ids of the funds that it may name. */
export const listArb = fundIdsArb.chain((fundIds) =>
  fc.record({
    fundIds: fc.constant(fundIds),
    drafts: fc
      .oneof(
        fc.array(entryArb(fundIds), { maxLength: 40, size: "max" }),
        fc.array(entryArb(fundIds), { maxLength: 6 }),
      )
      .map(withFundsFirst),
  }),
);

/** The key of an entry: of the entries with one key, the last one counts. */
export function keyOf(draft: InvestmentDraft): string {
  if (draft.kind === "movement") return `movement ${draft.movementId}`;
  return draft.kind === "value"
    ? `value ${draft.fundId} ${draft.day}`
    : `${draft.kind} ${draft.fundId}`;
}

/** What counts, without what is entered under the key of `draft`; for a fund, without the whole fund. */
export function withoutKey({ funds }: Investments, draft: InvestmentDraft): Investments {
  if (draft.kind === "fund") return { funds: funds.filter((f) => f.fundId !== draft.fundId) };
  return {
    funds: funds.map((f): InvestmentFund => {
      if (draft.kind === "movement")
        return { ...f, movements: f.movements.filter((x) => x.movementId !== draft.movementId) };
      if (f.fundId !== draft.fundId) return f;
      if (draft.kind === "opening") return { ...f, opening: null };
      return { ...f, values: f.values.filter((x) => x.day !== draft.day) };
    }),
  };
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** What counts, without the order of the funds and of the movements of one day. */
export const unordered = ({ funds }: Investments): Investments => ({
  funds: funds
    .map((f) => ({
      ...f,
      movements: f.movements.toSorted(
        (a, b) => compare(a.day, b.day) || compare(a.movementId, b.movementId),
      ),
    }))
    .toSorted((a, b) => compare(a.fundId, b.fundId)),
});

/**
 * The same entries in another order, chosen by `picks`: those of each key keep their order, and a fund is added
 * before the entries that name it.
 */
export function reordered(
  drafts: readonly InvestmentDraft[],
  picks: readonly number[],
): InvestmentDraft[] {
  let left = [...drafts];
  const added = new Set<string>();
  const result: InvestmentDraft[] = [];
  while (left.length > 0) {
    const keys = new Set<string>();
    const free = left.filter((draft) => {
      const isFirst = !keys.has(keyOf(draft));
      keys.add(keyOf(draft));
      const needed = fundNeeded(draft);
      return isFirst && (needed === null || added.has(needed));
    });
    const next = free[(picks[result.length] ?? 0) % free.length];
    if (next === undefined) throw new Error("reordered: no entry can come next");
    if (next.kind === "fund") added.add(next.fundId);
    result.push(next);
    left = left.filter((draft) => draft !== next);
  }
  return result;
}

/** What counts by the rules of § Stored documents, looked up per key: the last entry, in the order of the first. */
export function lookedUp(drafts: readonly InvestmentDraft[]): Investments {
  const last = <Kind extends InvestmentDraft["kind"]>(kind: Kind) => {
    const byKey = new Map<string, Extract<InvestmentDraft, { readonly kind: Kind }>>();
    for (const draft of drafts) if (draft.kind === kind) byKey.set(keyOf(draft), draft as never); // keeps the first place
    return [...byKey.values()];
  };
  return {
    funds: last("fund").flatMap(({ fundId, fund }) =>
      fund === null
        ? []
        : [
            {
              fundId,
              ...fund,
              opening: last("opening").find((o) => o.fundId === fundId)?.opening ?? null,
              movements: last("movement")
                .flatMap(({ movementId, movement }) => {
                  if (movement?.fundId !== fundId) return [];
                  const { type, day, amount } = movement;
                  return [{ movementId, type, day, amount }];
                })
                .toSorted((a, b) => compare(a.day, b.day)),
              values: last("value")
                .flatMap(({ fundId: id, day, value }) =>
                  id === fundId && value !== null ? [{ day, value }] : [],
                )
                .toSorted((a, b) => compare(a.day, b.day)),
            },
          ],
    ),
  };
}
