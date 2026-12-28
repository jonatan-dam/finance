// Helpers for the src/investments tests (T138; src/investments/SPEC.md § Entries, § Overview and § Synthetic examples).
// Test code only; nothing here is the implementation. Every fund, id, day and amount is synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { ore } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/investments
import type {
  FundOverview,
  InvestmentDocument,
  InvestmentDraft,
  InvestmentFund,
  InvestmentMovement,
  Investments,
  MovementType,
} from "../../src/investments/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/investments
import { readInvestments } from "../../src/investments/index.js";
import { unwrap } from "./money.js";
import { deepFreeze } from "./reconcile.js";

/** `today` of the examples. */
export const TODAY = "2030-06-30";

/** The largest amount of one entry as § Limits states it; IV1 checks the exported constant. */
export const LARGEST = 100_000_000_000;

/** Fund `A` has the id "fund-a" and the name "Example fund A", and so on. */
export type Letter = "A" | "B" | "C" | "D" | "E";
export const idOf = (letter: Letter): string => `fund-${letter.toLowerCase()}`;
export const nameOf = (letter: Letter): string => `Example fund ${letter}`;

/** A day without a year is in 2030. */
export const dayOf = (day: string): string => (/^\d\d-\d\d$/.test(day) ? `2030-${day}` : day);

/** Give a value another type, for input that the types do not allow. */
export const cast = (value: unknown): never => value as never;

// ---- Entries ----

export type DraftOf<Kind extends InvestmentDraft["kind"]> = Extract<
  InvestmentDraft,
  { readonly kind: Kind }
>;
export type Movement = NonNullable<DraftOf<"movement">["movement"]>;

export const fund = (
  letter: Letter,
  name: string = nameOf(letter),
  group: string | null = null,
): DraftOf<"fund"> => ({ kind: "fund", fundId: idOf(letter), fund: { name, group } });

export const noFund = (letter: Letter): DraftOf<"fund"> => ({
  kind: "fund",
  fundId: idOf(letter),
  fund: null,
});

/** An opening; `paidIn` null: the user does not know it. */
export const opening = (
  letter: Letter,
  day: string,
  paidIn: number | null,
): DraftOf<"opening"> => ({
  kind: "opening",
  fundId: idOf(letter),
  opening: { day: dayOf(day), paidIn: paidIn === null ? null : ore(paidIn) },
});

export const noOpening = (letter: Letter): DraftOf<"opening"> => ({
  kind: "opening",
  fundId: idOf(letter),
  opening: null,
});

export const movement = (
  movementId: string,
  type: MovementType,
  letter: Letter,
  day: string,
  amount: number,
): DraftOf<"movement"> & { readonly movement: Movement } => ({
  kind: "movement",
  movementId,
  movement: { fundId: idOf(letter), type, day: dayOf(day), amount: ore(amount) },
});

export const noMovement = (movementId: string): DraftOf<"movement"> => ({
  kind: "movement",
  movementId,
  movement: null,
});

/** The value of a fund on a day; null withdraws it. */
export const value = (letter: Letter, day: string, amount: number | null): DraftOf<"value"> => ({
  kind: "value",
  fundId: idOf(letter),
  day: dayOf(day),
  value: amount === null ? null : ore(amount),
});

/** The document of an entry. */
export const stored = (draft: InvestmentDraft): InvestmentDocument => ({ version: 1, ...draft });

/** What counts of these entries, stored in this order. All is frozen; the test fails when they are refused. */
export const countedOf = (drafts: readonly InvestmentDraft[]): Investments =>
  deepFreeze(unwrap(readInvestments(deepFreeze(drafts.map(stored)))));

// ---- Expected results ----

/** A fund that counts, with its own name, no group and no entries but those given. */
export const counted = (
  letter: Letter,
  entries: Partial<Omit<InvestmentFund, "fundId">> = {},
): InvestmentFund => ({
  fundId: idOf(letter),
  name: nameOf(letter),
  group: null,
  opening: null,
  movements: [],
  values: [],
  ...entries,
});

export const countedMovement = (
  movementId: string,
  type: MovementType,
  day: string,
  amount: number,
): InvestmentMovement => ({ movementId, type, day: dayOf(day), amount: ore(amount) });

export const countedValue = (day: string, amount: number): InvestmentFund["values"][number] => ({
  day: dayOf(day),
  value: ore(amount),
});

// ---- § One fund: the examples IO1 to IO16 ----

type ReasonOf<Key extends "paidIn" | "gain"> = Extract<
  FundOverview[Key],
  { readonly known: false }
>["reason"];

export type FundExample = {
  /** The entries of the fund with this letter, without the fund itself. */
  readonly entries: (letter: Letter) => readonly InvestmentDraft[];
  readonly paidIn: number | ReasonOf<"paidIn">;
  readonly received: number;
  /** `coveredByOpening`; 0 when it is left out. */
  readonly covered?: number;
  /** null: `no-value`. */
  readonly value: {
    readonly amount: number;
    readonly day: string;
    readonly later: readonly [count: number, paidIn: number, received: number];
    readonly outdated: boolean;
  } | null;
  readonly gain: number | ReasonOf<"gain">;
};

const NOTHING = [0, 0, 0] as const;

/** The id of a movement: no two funds share one. */
const m = (letter: Letter, number: number): string => `${letter.toLowerCase()}-m${String(number)}`;

const entriesOfIO7 = (x: Letter): readonly InvestmentDraft[] => [
  movement(m(x, 1), "purchase", x, "01-10", 100_000),
  value(x, "04-30", 110_000),
  movement(m(x, 2), "sale", x, "05-10", 120_000),
];

export const IO = {
  IO1: {
    entries: (x: Letter) => [
      movement(m(x, 1), "purchase", x, "01-10", 100_000),
      value(x, "01-31", 90_000),
      value(x, "02-28", 110_000),
    ],
    paidIn: 100_000,
    received: 0,
    value: { amount: 110_000, day: "02-28", later: NOTHING, outdated: false },
    gain: 10_000,
  },
  IO2: {
    entries: (x: Letter) => [
      movement(m(x, 1), "purchase", x, "01-10", 100_000),
      movement(m(x, 2), "sale", x, "03-10", 40_000),
      value(x, "03-31", 50_000),
    ],
    paidIn: 100_000,
    received: 40_000,
    value: { amount: 50_000, day: "03-31", later: NOTHING, outdated: false },
    gain: -10_000,
  },
  IO3: {
    entries: (x: Letter) => [
      movement(m(x, 1), "purchase", x, "01-10", 100_000),
      value(x, "01-31", 110_000),
      movement(m(x, 2), "purchase", x, "02-10", 50_000),
    ],
    paidIn: 150_000,
    received: 0,
    value: { amount: 110_000, day: "01-31", later: [1, 50_000, 0], outdated: true },
    gain: 10_000,
  },
  IO4: {
    entries: (x: Letter) => [
      movement(m(x, 1), "purchase", x, "01-31", 100_000),
      value(x, "01-31", 100_000),
    ],
    paidIn: 100_000,
    received: 0,
    value: { amount: 100_000, day: "01-31", later: NOTHING, outdated: false },
    gain: 0,
  },
  IO5: {
    entries: (x: Letter) => [
      movement(m(x, 1), "purchase", x, "01-10", 100_000),
      movement(m(x, 2), "payout", x, "04-10", 3_000),
      value(x, "04-30", 101_000),
    ],
    paidIn: 100_000,
    received: 3_000,
    value: { amount: 101_000, day: "04-30", later: NOTHING, outdated: false },
    gain: 4_000,
  },
  IO6: {
    entries: (x: Letter) => [...entriesOfIO7(x), value(x, "05-10", 0)],
    paidIn: 100_000,
    received: 120_000,
    value: { amount: 0, day: "05-10", later: NOTHING, outdated: false },
    gain: 20_000,
  },
  IO7: {
    entries: entriesOfIO7,
    paidIn: 100_000,
    received: 120_000,
    value: { amount: 110_000, day: "04-30", later: [1, 0, 120_000], outdated: true },
    gain: 10_000,
  },
  IO8: {
    entries: (x: Letter) => [
      opening(x, "2029-12-31", 500_000),
      movement(m(x, 1), "purchase", x, "01-10", 100_000),
      value(x, "02-28", 650_000),
    ],
    paidIn: 600_000,
    received: 0,
    value: { amount: 650_000, day: "02-28", later: NOTHING, outdated: false },
    gain: 50_000,
  },
  IO9: {
    entries: (x: Letter) => [
      opening(x, "2029-12-31", 500_000),
      movement(m(x, 1), "purchase", x, "2029-12-31", 100_000),
      movement(m(x, 2), "sale", x, "2029-06-01", 5_000),
      value(x, "2029-12-31", 520_000),
    ],
    paidIn: 500_000,
    received: 0,
    covered: 2,
    value: { amount: 520_000, day: "2029-12-31", later: NOTHING, outdated: false },
    gain: 20_000,
  },
  IO10: {
    entries: (x: Letter) => [
      opening(x, "2029-12-31", null),
      movement(m(x, 1), "purchase", x, "01-10", 100_000),
      value(x, "02-28", 650_000),
    ],
    paidIn: "opening-unknown",
    received: 0,
    value: { amount: 650_000, day: "02-28", later: NOTHING, outdated: false },
    gain: "opening-unknown",
  },
  IO11: {
    entries: (x: Letter) => [opening(x, "2029-12-31", 500_000), value(x, "2029-12-01", 480_000)],
    paidIn: 500_000,
    received: 0,
    value: { amount: 480_000, day: "2029-12-01", later: NOTHING, outdated: true },
    gain: "value-before-opening",
  },
  IO12: {
    entries: (x: Letter) => [opening(x, "2029-12-31", 0), value(x, "01-31", 20_000)],
    paidIn: 0,
    received: 0,
    value: { amount: 20_000, day: "01-31", later: NOTHING, outdated: false },
    gain: 20_000,
  },
  IO13: {
    entries: (x: Letter) => [movement(m(x, 1), "purchase", x, "01-10", 100_000)],
    paidIn: 100_000,
    received: 0,
    value: null,
    gain: "no-value",
  },
  IO14: {
    entries: (x: Letter) => [value(x, "01-31", 650_000)],
    paidIn: "not-entered",
    received: 0,
    value: { amount: 650_000, day: "01-31", later: NOTHING, outdated: false },
    gain: "not-entered",
  },
  IO15: {
    entries: (x: Letter) => [
      value(x, "01-31", 650_000),
      movement(m(x, 1), "purchase", x, "02-10", 100_000),
    ],
    paidIn: 100_000,
    received: 0,
    value: { amount: 650_000, day: "01-31", later: [1, 100_000, 0], outdated: true },
    gain: "not-entered",
  },
  IO16: {
    entries: () => [],
    paidIn: "not-entered",
    received: 0,
    value: null,
    gain: "no-value",
  },
} as const satisfies Record<string, FundExample>;

const figure = <Reason extends string>(x: number | Reason) =>
  typeof x === "number"
    ? ({ known: true, amount: ore(x) } as const)
    : ({ known: false, reason: x } as const);

/** The stated overview of a fund, without its share: that depends on the other funds. */
export function figuresOf(letter: Letter, example: FundExample): Omit<FundOverview, "share"> {
  const { paidIn, received, covered = 0, value: v, gain } = example;
  return {
    fundId: idOf(letter),
    name: nameOf(letter),
    group: null,
    paidIn: figure(paidIn),
    received: ore(received),
    coveredByOpening: covered,
    value:
      v === null
        ? { known: false, reason: "no-value" }
        : {
            known: true,
            amount: ore(v.amount),
            day: dayOf(v.day),
            later: { count: v.later[0], paidIn: ore(v.later[1]), received: ore(v.later[2]) },
            outdated: v.outdated,
          },
    gain: figure(gain),
  };
}
