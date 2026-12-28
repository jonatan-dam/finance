// T138 investments: the figures of one fund (src/investments/SPEC.md § Overview: One fund; examples IO1 to IO16;
// acceptance criteria IV6, IV7 and IV8). Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  countedOf,
  figuresOf,
  fund,
  type FundExample,
  IO,
  LARGEST,
  movement,
  opening,
  value,
} from "../../tests/helpers/investments.js";
import type { Share } from "./index.js";
import { investmentOverview } from "./index.js";

/** The share of a fund that is alone: everything, or the reason why there is none. */
function shareAlone(example: FundExample): Share {
  if (example.value === null) return { known: false, reason: "no-value" };
  if (example.value.amount === 0) return { known: false, reason: "total-zero" };
  return { known: true, basisPoints: 10_000 };
}

/** The overview of fund A alone, with all its keys, is what the example states. */
function expectFund(example: FundExample): void {
  const overview = investmentOverview(countedOf([fund("A"), ...example.entries("A")]));
  expect(overview.funds).toStrictEqual([
    { ...figuresOf("A", example), share: shareAlone(example) },
  ]);
}

describe("IV6 one fund with purchases, sales, payouts and later movements", () => {
  it.each(["IO1", "IO2", "IO3", "IO4", "IO5", "IO6", "IO7"] as const)("%s", (id) => {
    expectFund(IO[id]);
  });

  it("several later movements of each type are counted, and added up by direction", () => {
    expectFund({
      entries: (x) => [
        movement("m1", "purchase", x, "01-10", 100_000),
        value(x, "01-31", 110_000),
        movement("m2", "purchase", x, "02-01", 20_000),
        movement("m3", "purchase", x, "02-02", 3_000),
        movement("m4", "sale", x, "02-03", 400),
        movement("m5", "payout", x, "02-03", 50),
      ],
      paidIn: 123_000,
      received: 450,
      value: { amount: 110_000, day: "01-31", later: [4, 23_000, 450], outdated: true },
      gain: 10_000,
    });
  });

  it("a sale and a payout on the day of the value are in the gain", () => {
    expectFund({
      entries: (x) => [
        movement("m1", "purchase", x, "01-10", 100_000),
        movement("m2", "sale", x, "01-31", 40_000),
        movement("m3", "payout", x, "01-31", 1_000),
        value(x, "01-31", 65_000),
      ],
      paidIn: 100_000,
      received: 41_000,
      value: { amount: 65_000, day: "01-31", later: [0, 0, 0], outdated: false },
      gain: 6_000,
    });
  });

  it("the largest amounts are added up exactly, also a loss of everything", () => {
    expectFund({
      entries: (x) => [
        movement("m1", "purchase", x, "01-10", LARGEST),
        movement("m2", "purchase", x, "01-11", LARGEST),
        movement("m3", "payout", x, "01-12", 1),
        value(x, "01-31", 0),
      ],
      paidIn: 200_000_000_000,
      received: 1,
      value: { amount: 0, day: "01-31", later: [0, 0, 0], outdated: false },
      gain: -199_999_999_999,
    });
  });
});

describe("IV7 one fund with an opening", () => {
  it.each(["IO8", "IO9", "IO10", "IO11", "IO12"] as const)("%s", (id) => {
    expectFund(IO[id]);
  });

  it("a movement on the day after the opening counts, and one on its day does not", () => {
    expectFund({
      entries: (x) => [
        opening(x, "2029-12-31", 500_000),
        movement("m1", "payout", x, "2029-12-31", 7_000),
        movement("m2", "payout", x, "01-01", 3_000),
        value(x, "01-01", 500_000),
      ],
      paidIn: 500_000,
      received: 3_000,
      covered: 1,
      value: { amount: 500_000, day: "01-01", later: [0, 0, 0], outdated: false },
      gain: 3_000,
    });
  });

  it("a movement after the value that is part of the opening is not a later one", () => {
    expectFund({
      entries: (x) => [
        opening(x, "2029-12-31", 500_000),
        value(x, "2029-12-01", 480_000),
        movement("m1", "purchase", x, "2029-12-15", 10_000),
      ],
      paidIn: 500_000,
      received: 0,
      covered: 1,
      value: { amount: 480_000, day: "2029-12-01", later: [0, 0, 0], outdated: true },
      gain: "value-before-opening",
    });
  });

  it("a value before the opening, with a movement after the opening", () => {
    expectFund({
      entries: (x) => [
        opening(x, "2029-12-31", 500_000),
        value(x, "2029-12-01", 480_000),
        movement("m1", "sale", x, "01-10", 10_000),
      ],
      paidIn: 500_000,
      received: 10_000,
      value: { amount: 480_000, day: "2029-12-01", later: [1, 0, 10_000], outdated: true },
      gain: "value-before-opening",
    });
  });
});

describe("IV8 one fund with something missing: a reason, and no 0 in place of one", () => {
  it.each(["IO13", "IO14", "IO15", "IO16"] as const)("%s", (id) => {
    expectFund(IO[id]);
  });

  it("without a value the reason is no-value, also when the opening is unknown", () => {
    expectFund({
      entries: (x) => [opening(x, "2029-12-31", null)],
      paidIn: "opening-unknown",
      received: 0,
      value: null,
      gain: "no-value",
    });
  });

  it("a value before an opening that is unknown: value-before-opening", () => {
    expectFund({
      entries: (x) => [opening(x, "2029-12-31", null), value(x, "2029-12-01", 480_000)],
      paidIn: "opening-unknown",
      received: 0,
      value: { amount: 480_000, day: "2029-12-01", later: [0, 0, 0], outdated: true },
      gain: "value-before-opening",
    });
  });

  it("a sale and a payout without a purchase: nobody said what was paid in", () => {
    expectFund({
      entries: (x) => [
        movement("m1", "sale", x, "01-10", 40_000),
        movement("m2", "payout", x, "01-11", 1_000),
        value(x, "01-31", 60_000),
      ],
      paidIn: "not-entered",
      received: 41_000,
      value: { amount: 60_000, day: "01-31", later: [0, 0, 0], outdated: false },
      gain: "not-entered",
    });
  });
});
