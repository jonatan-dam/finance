// T138 investments: the total, the shares and the groups (src/investments/SPEC.md § Overview: Total, How the value is
// divided; examples IT1 to IT6; acceptance criteria IV9 and IV10). Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  countedOf,
  figuresOf,
  fund,
  type FundExample,
  idOf,
  IO,
  type Letter,
  movement,
  opening,
  value,
} from "../../tests/helpers/investments.js";
import type { InvestmentDraft, InvestmentOverview, Share } from "./index.js";
import { investmentOverview } from "./index.js";

const known = (basisPoints: number): Share => ({ known: true, basisPoints });
const NO_VALUE: Share = { known: false, reason: "no-value" };
const TOTAL_ZERO: Share = { known: false, reason: "total-zero" };

/** A sum, and the funds that are not in it. */
const sumOf = (amount: number | null, ...without: readonly Letter[]) => ({
  amount,
  without: without.map(idOf),
});

type TotalExample = {
  /** The funds in the order in which they are added. */
  readonly funds: readonly (readonly [Letter, FundExample, group: string | null])[];
  readonly total: {
    readonly [Key in keyof InvestmentOverview["total"]]: unknown;
  };
  readonly shares: readonly Share[];
  readonly groups: readonly {
    readonly group: string | null;
    readonly fundIds: readonly string[];
    readonly value: ReturnType<typeof sumOf>;
    readonly share: Share;
  }[];
};

const IT = {
  IT1: {
    funds: [
      ["A", IO.IO8, "Stocks"],
      ["B", IO.IO3, "Stocks"],
      ["C", IO.IO13, null],
    ],
    total: {
      paidIn: sumOf(850_000),
      received: 0,
      value: sumOf(760_000, "C"),
      gain: sumOf(60_000, "C"),
      valueDays: { first: "2030-01-31", last: "2030-02-28" },
      outdated: ["fund-b"],
    },
    shares: [known(8_553), known(1_447), NO_VALUE],
    groups: [
      {
        group: "Stocks",
        fundIds: ["fund-a", "fund-b"],
        value: sumOf(760_000),
        share: known(10_000),
      },
      { group: null, fundIds: ["fund-c"], value: sumOf(null, "C"), share: NO_VALUE },
    ],
  },
  IT2: {
    funds: [
      ["A", IO.IO1, null],
      ["B", IO.IO6, null],
      ["C", IO.IO10, "Bonds"],
    ],
    total: {
      paidIn: sumOf(200_000, "C"),
      received: 120_000,
      value: sumOf(760_000),
      gain: sumOf(30_000, "C"),
      valueDays: { first: "2030-02-28", last: "2030-02-28" },
      outdated: [],
    },
    shares: [known(1_447), known(0), known(8_553)],
    groups: [
      { group: null, fundIds: ["fund-a", "fund-b"], value: sumOf(110_000), share: known(1_447) },
      { group: "Bonds", fundIds: ["fund-c"], value: sumOf(650_000), share: known(8_553) },
    ],
  },
  IT3: {
    funds: [["A", IO.IO6, null]],
    total: {
      paidIn: sumOf(100_000),
      received: 120_000,
      value: sumOf(0),
      gain: sumOf(20_000),
      valueDays: null,
      outdated: [],
    },
    shares: [TOTAL_ZERO],
    groups: [{ group: null, fundIds: ["fund-a"], value: sumOf(0), share: TOTAL_ZERO }],
  },
  IT4: {
    funds: [["A", IO.IO13, null]],
    total: {
      paidIn: sumOf(100_000),
      received: 0,
      value: sumOf(null, "A"),
      gain: sumOf(null, "A"),
      valueDays: null,
      outdated: [],
    },
    shares: [NO_VALUE],
    groups: [{ group: null, fundIds: ["fund-a"], value: sumOf(null, "A"), share: NO_VALUE }],
  },
  IT5: {
    funds: [],
    total: {
      paidIn: sumOf(null),
      received: 0,
      value: sumOf(null),
      gain: sumOf(null),
      valueDays: null,
      outdated: [],
    },
    shares: [],
    groups: [],
  },
  IT6: {
    funds: [
      ["A", IO.IO4, "Stocks"],
      ["B", IO.IO4, "Bonds"],
      ["C", IO.IO4, "Stocks"],
    ],
    total: {
      paidIn: sumOf(300_000),
      received: 0,
      value: sumOf(300_000),
      gain: sumOf(0),
      valueDays: { first: "2030-01-31", last: "2030-01-31" },
      outdated: [],
    },
    shares: [known(3_334), known(3_333), known(3_333)],
    groups: [
      {
        group: "Stocks",
        fundIds: ["fund-a", "fund-c"],
        value: sumOf(200_000),
        share: known(6_667),
      },
      { group: "Bonds", fundIds: ["fund-b"], value: sumOf(100_000), share: known(3_333) },
    ],
  },
} satisfies Record<string, TotalExample>;

const entriesOf = ({ funds }: TotalExample): InvestmentDraft[] =>
  funds.flatMap(([letter, example, group]) => [
    fund(letter, undefined, group),
    ...example.entries(letter),
  ]);
const EXAMPLES = Object.entries<TotalExample>(IT);

describe("IV9 the total: sums with the funds that are not in them, days and outdated values", () => {
  it.each(EXAMPLES)("%s", (_id, example) => {
    const overview = investmentOverview(countedOf(entriesOf(example)));
    expect(Object.keys(overview).sort()).toEqual(["funds", "groups", "total"]);
    expect(overview.total).toStrictEqual(example.total);
  });

  it("the funds that are left out and the outdated ones are named in the order of the funds", () => {
    // B, then A: both without an opening and a purchase, and both with a later sale.
    const drafts = (["B", "A"] as const).flatMap((x) => [
      fund(x),
      value(x, "01-31", 1_000),
      movement(`${idOf(x)}-sale`, "sale", x, "02-10", 10),
    ]);
    expect(investmentOverview(countedOf([...drafts, fund("C")])).total).toStrictEqual({
      paidIn: sumOf(null, "B", "A", "C"),
      received: 20,
      value: sumOf(2_000, "C"),
      gain: sumOf(null, "B", "A", "C"),
      valueDays: { first: "2030-01-31", last: "2030-01-31" },
      outdated: ["fund-b", "fund-a"],
    });
  });

  it("a value from before the opening is in the sum, and its fund is outdated", () => {
    const { total } = investmentOverview(countedOf([fund("A"), ...IO.IO11.entries("A")]));
    expect(total.value).toStrictEqual(sumOf(480_000));
    expect(total.outdated).toStrictEqual(["fund-a"]);
  });

  it("the days are the first and the last of all values that are not 0, in any order", () => {
    const { total } = investmentOverview(
      countedOf([
        fund("A"),
        fund("B"),
        fund("C"),
        fund("D"),
        fund("E"),
        value("A", "02-28", 1),
        value("B", "2029-06-30", 1),
        value("C", "04-30", 1),
        value("D", "2020-01-31", 0),
        value("E", "05-31", 0),
      ]),
    );
    expect(total.valueDays).toStrictEqual({ first: "2029-06-30", last: "2030-04-30" });
  });

  it("the gain is the sum of the gains, and not value plus received minus paid in", () => {
    // A as IO3 has a later purchase; B has a value and a purchase after it, so no gain.
    const { total } = investmentOverview(
      countedOf([fund("A"), ...IO.IO3.entries("A"), fund("B"), ...IO.IO15.entries("B")]),
    );
    expect(total).toStrictEqual({
      paidIn: sumOf(250_000),
      received: 0,
      value: sumOf(760_000),
      gain: sumOf(10_000, "B"),
      valueDays: { first: "2030-01-31", last: "2030-01-31" },
      outdated: ["fund-a", "fund-b"],
    });
  });
});

describe("IV10 how the value is divided: shares of the funds and of the groups", () => {
  it.each(EXAMPLES)("%s", (_id, example) => {
    const { funds, groups, total } = investmentOverview(countedOf(entriesOf(example)));
    expect(funds).toStrictEqual(
      example.funds.map(([letter, figures, group], i) => ({
        ...figuresOf(letter, figures),
        group,
        share: example.shares[i],
      })),
    );
    expect(groups).toStrictEqual(example.groups);
    const whole = (total.value.amount ?? 0) === 0 ? 0 : 10_000;
    for (const list of [funds, groups])
      expect(list.reduce((n, { share }) => n + (share.known ? share.basisPoints : 0), 0)).toBe(
        whole,
      );
  });

  /** Funds with only a value, or none, in the order given. */
  const divided = (...funds: readonly (readonly [Letter, number | null, string | null])[]) =>
    investmentOverview(
      countedOf(
        funds.flatMap(([x, amount, group]) => [
          fund(x, undefined, group),
          ...(amount === null ? [] : [value(x, "01-31", amount)]),
        ]),
      ),
    );

  it("a total of 0: total-zero for a fund with a value, no-value for one without", () => {
    const { funds, groups } = divided(["A", 0, "Stocks"], ["B", null, "Stocks"], ["C", null, null]);
    expect(funds.map(({ share }) => share)).toStrictEqual([TOTAL_ZERO, NO_VALUE, NO_VALUE]);
    expect(groups).toStrictEqual([
      {
        group: "Stocks",
        fundIds: ["fund-a", "fund-b"],
        value: sumOf(0, "B"),
        share: TOTAL_ZERO,
      },
      { group: null, fundIds: ["fund-c"], value: sumOf(null, "C"), share: NO_VALUE },
    ]);
  });

  it("the hundredths that are left go to the largest remainders, not to the largest funds", () => {
    // Of 7: 4 285.71, 4 285.71 and 1 428.57. Rounded down they add up to 9 998.
    const { funds } = divided(["A", 1, null], ["B", 3, null], ["C", 3, null]);
    expect(funds.map(({ share }) => share)).toStrictEqual([
      known(1_428),
      known(4_286),
      known(4_286),
    ]);
  });

  it("a share can be 0 with a value above 0", () => {
    const { funds, groups } = divided(["A", 1, "Bonds"], ["B", 1_000_000, null]);
    expect(funds.map(({ share }) => share)).toStrictEqual([known(0), known(10_000)]);
    expect(groups.map(({ share }) => share)).toStrictEqual([known(0), known(10_000)]);
  });

  it("the share of a group is the sum of those of its funds, and is not rounded on its own", () => {
    // Exactly 1 000.3, 1 000.3 and 7 999.4: the one hundredth that is left goes to C.
    const { funds, groups } = divided(
      ["A", 10_003, "Stocks"],
      ["B", 10_003, "Stocks"],
      ["C", 79_994, null],
    );
    expect(funds.map(({ share }) => share)).toStrictEqual([
      known(1_000),
      known(1_000),
      known(8_000),
    ]);
    // Exactly 2 000.6 for "Stocks": rounded on its own it would be 2 001.
    expect(groups.map(({ share }) => share)).toStrictEqual([known(2_000), known(8_000)]);
  });

  it("groups come in the order of their first fund, and the same text is the same group", () => {
    const { groups } = divided(
      ["C", 1, "stocks"],
      ["A", 1, null],
      ["B", 1, "Stocks"],
      ["D", null, "stocks"],
      ["E", 1, null],
    );
    expect(groups.map(({ group, fundIds, value: v }) => [group, fundIds, v])).toStrictEqual([
      ["stocks", ["fund-c", "fund-d"], sumOf(1, "D")],
      [null, ["fund-a", "fund-e"], sumOf(2)],
      ["Stocks", ["fund-b"], sumOf(1)],
    ]);
  });

  it("a fund with an opening has the share of its value, not of what was paid in", () => {
    const { funds } = investmentOverview(
      countedOf([
        fund("A"),
        opening("A", "2029-12-31", 900),
        value("A", "01-31", 100),
        fund("B"),
        value("B", "01-31", 300),
      ]),
    );
    expect(funds.map(({ share }) => share)).toStrictEqual([known(2_500), known(7_500)]);
  });
});
