// T089 reconcile: compareBalances, which records and balances count, and the gaps (src/reconcile/SPEC.md
// § Which records count for a balance, § Which balances are used, § Gaps; acceptance criteria BC2 to BC6). The
// examples B1 to B18 are in fixtures/reconcile/balance-examples.json. Unless a test says otherwise, balance n has
// number n and day 2026-03-0n, `importedTo` is the day of the last balance, and the tolerance is 0. All data is
// synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bal,
  comparisonOf,
  drifts,
  EXAMPLES,
  gap,
  gapsOf,
  inputOf,
  rec,
  TOO_FEW,
} from "../../tests/helpers/reconcile.js";
import type { BalanceCheckInput } from "./index.js";
import { compareBalances } from "./index.js";

const compare = (...args: Parameters<typeof inputOf>) => compareBalances(inputOf(...args));

describe("BC2 the Balance check examples of the SPEC", () => {
  it("the fixture is synthetic and has the examples B1 to B18, and the first gives its result", () => {
    expect(readJson("fixtures/reconcile/balance-examples.json")).toHaveProperty("_synthetic", true);
    expect(EXAMPLES.map(({ name }) => name.split(" ")[0])).toEqual(
      Array.from({ length: 18 }, (_, i) => `B${String(i + 1)}`),
    );
    expect(compareBalances(EXAMPLES[0]?.input ?? drifts([]))).toStrictEqual(EXAMPLES[0]?.expected);
  });

  it.each(EXAMPLES)("$name", ({ input, expected }) => {
    expect(compareBalances(input)).toStrictEqual(expected);
  });
});

/** `r0` of the examples: it came with the first response, so it counts for every balance. */
const R0 = rec(1, "2026-02-20", -5_000);

describe("BC3 a record counts for a balance exactly when its number is at or below that of the balance", () => {
  it("a record booked on the day of a balance counts for it when it came with that response", () => {
    expect(compare([bal(1, 100_000), bal(2, 98_000)], [rec(2, mar(2), -2_000)])).toMatchObject({
      kind: "equal",
      difference: 0,
    });
  });

  it("a record booked on the day of balance 2 that comes with response 3 counts from balance 3 on", () => {
    const records = [R0, rec(3, mar(2), -2_000)];
    expect(compare([bal(1, 100_000), bal(2, 100_000), bal(3, 98_000)], records)).toMatchObject({
      kind: "equal",
      difference: 0,
    });
    expect(compare([bal(1, 100_000), bal(2, 98_000)], records)).toMatchObject({
      kind: "unconfirmed",
      gaps: [gap(1, 2, -2_000, false)],
    });
  });

  it("a late record with an earlier booking date leaves a gap until its response, and then solves it", () => {
    const balances = [bal(1, 100_000), bal(2, 88_000), bal(3, 88_000), bal(4, 88_000)];
    const records = [R0, rec(4, mar(1), -12_000)];
    expect(gapsOf(compare(balances.slice(0, 3), records))).toEqual([gap(1, 2, -12_000)]);
    expect(compare(balances, records)).toMatchObject({ kind: "equal", compared: 4, difference: 0 });
  });

  it("a record with a booking date after every balance counts by its number", () => {
    expect(compare([bal(1, 100_000), bal(2, 95_000)], [rec(2, mar(20), -5_000)])).toMatchObject({
      kind: "equal",
      difference: 0,
    });
  });

  it("a record with a number between two balances counts for the later one only", () => {
    const balances = [bal(2, 100_000), bal(5, 93_000)];
    const withRecord = (number: number) => compare(balances, [R0, rec(number, mar(1), -7_000)]);
    for (const number of [3, 4, 5])
      expect(withRecord(number), String(number)).toMatchObject({
        kind: "equal",
        difference: 0,
      });
    for (const number of [1, 2, 6])
      expect(withRecord(number), String(number)).toMatchObject({
        kind: "unconfirmed",
        difference: -7_000,
      });
  });
});

/** The result with its count of newer balances set to 0: what a balance that is not used must not change. */
const withoutNewer = (input: BalanceCheckInput) => ({
  ...comparisonOf(compareBalances(input)),
  newerNotCompared: 0,
});

/** Checks that balance `number` has no effect on the result, except on the count of newer balances. */
function expectNotUsed(input: BalanceCheckInput, number: number): void {
  const without = { ...input, balances: input.balances.filter((b) => b.number !== number) };
  expect(without.balances).toHaveLength(input.balances.length - 1);
  expect(withoutNewer(input)).toStrictEqual(withoutNewer(without));
}

describe("BC4 rule 1: the balance type and the first day", () => {
  it("a balance of another type has no effect, wherever it is in the list", () => {
    for (const number of [1, 2, 3, 4]) {
      const balances = [100_000, 90_000, 85_000, 82_000].map((amount, i) =>
        bal(i + 1, amount, i + 1 === number ? { balanceType: "CLBD" } : {}),
      );
      const input = inputOf(balances);
      expect(comparisonOf(compareBalances(input)).compared).toBe(3);
      expectNotUsed(input, number);
    }
  });

  it("the type must be equal, not only alike", () => {
    for (const balanceType of ["itbd", "ITBD ", "ITB", "ITBDX"])
      expect(compare([bal(1, 100_000), bal(2, 90_000, { balanceType })])).toEqual(TOO_FEW);
  });

  it("a balance of the day rules.from is used, and one of the day before is not", () => {
    const balances = [bal(1, 100_000), bal(2, 90_000), bal(3, 85_000)];
    const from = (day: number) => inputOf(balances, [], { rules: { from: mar(day) } });
    expect(compareBalances(from(1))).toMatchObject({ from: mar(1), compared: 3 });
    expect(compareBalances(from(2))).toMatchObject({
      from: mar(2),
      compared: 2,
      difference: -5_000,
      gaps: [gap(2, 3, -5_000, false)],
    });
    expectNotUsed(from(2), 1);
    expect(compareBalances(from(3))).toEqual(TOO_FEW);
  });
});

describe("BC4 rule 2: the imported day", () => {
  const balances = [bal(1, 100_000), bal(2, 90_000), bal(3, 85_000)];

  it("a balance of the day importedTo is used, and one of the day after is not", () => {
    const to = (day: number) => inputOf(balances, [], { importedTo: mar(day) });
    expect(compareBalances(to(4))).toMatchObject({ to: mar(3), compared: 3 });
    expect(compareBalances(to(3))).toMatchObject({ to: mar(3), compared: 3, newerNotCompared: 0 });
    expect(compareBalances(to(2))).toMatchObject({
      to: mar(2),
      compared: 2,
      newerNotCompared: 1,
      difference: -10_000,
      gaps: [gap(1, 2, -10_000, false)],
    });
    expectNotUsed(to(2), 3);
    expect(compareBalances(to(1))).toEqual(TOO_FEW);
  });

  it("no balance is used when importedTo is null", () => {
    expect(compare(balances, [rec(1, mar(1), -5_000)], { importedTo: null })).toEqual(TOO_FEW);
  });
});

describe("BC4 rule 3: the reference date", () => {
  /** Balance 2 has reference date 2026-03-02; the record comes with response `number`. */
  const input = (number: number, bookingDate: string) =>
    inputOf(
      [bal(1, 100_000), bal(2, 90_000, { referenceDate: mar(2) }), bal(3, 88_000)],
      [rec(1, "2026-02-20", -1_000), rec(number, bookingDate, -10_000)],
    );

  it("a counted record booked on the reference date leaves the balance used, one booked the day after does not", () => {
    expect(compareBalances(input(2, mar(2)))).toMatchObject({ compared: 3 });
    expect(compareBalances(input(2, mar(3)))).toMatchObject({ compared: 2, difference: -2_000 });
    expectNotUsed(input(2, mar(3)), 2);
  });

  it("the record can have come with an earlier response", () => {
    expect(compareBalances(input(1, mar(3)))).toMatchObject({ compared: 2 });
    expectNotUsed(input(1, mar(3)), 2);
  });

  it("a later record that does not count for the balance does not matter", () => {
    expect(compareBalances(input(3, mar(3)))).toMatchObject({ compared: 3 });
  });

  it("without a reference date the booking dates do not matter", () => {
    expect(
      compare([bal(1, 100_000), bal(2, 90_000)], [rec(2, mar(28), -10_000)], {}),
    ).toMatchObject({ compared: 2, kind: "equal" });
  });
});

describe("BC4 rule 4: balances from before the first import of the records", () => {
  const balances = [bal(1, 100_000), bal(2, 95_000), bal(3, 90_000), bal(4, 85_000)];

  it("a record of the first import booked on the day of an earlier balance leaves that balance out, one booked the day after does not", () => {
    const out = inputOf(balances.slice(1), [rec(3, mar(2), -1_000)]);
    expect(compareBalances(out)).toMatchObject({ from: mar(3), compared: 2 });
    expectNotUsed(out, 2);
    const used = inputOf(balances.slice(1), [rec(3, mar(3), -1_000)]);
    expect(compareBalances(used)).toMatchObject({ from: mar(2), compared: 3 });
  });

  it("each earlier balance is judged by its own day", () => {
    // Balance 1 (03-01) is before the record's booking date, balance 2 (03-02) is not.
    const input = inputOf(balances, [rec(3, mar(2), -1_000)]);
    expect(compareBalances(input)).toMatchObject({ from: mar(1), compared: 3 });
    expectNotUsed(input, 2);
    expect(compare(balances, [rec(3, "2026-02-10", -1_000)])).toMatchObject({
      from: mar(3),
      compared: 2,
    });
  });

  it("one record of the first import on or before the day is enough", () => {
    for (const records of [
      [rec(2, mar(2), -1_000), rec(2, "2026-02-10", -1_000)],
      [rec(2, "2026-02-10", -1_000), rec(2, mar(2), -1_000)],
    ])
      expect(compare(balances, records)).toMatchObject({ from: mar(2), compared: 3 });
  });

  it("only the records with the lowest number matter", () => {
    const records = [rec(2, mar(2), -1_000), rec(3, "2026-02-10", -1_000)];
    expect(compare(balances, records)).toMatchObject({ from: mar(1), compared: 4 });
  });

  it("a balance with the same number as the first import is used", () => {
    const input = inputOf(balances, [rec(1, "2026-02-10", -1_000)]);
    expect(compareBalances(input)).toMatchObject({ from: mar(1), compared: 4 });
  });
});

describe("BC4 newerNotCompared", () => {
  it("counts the balances above the newest used one, of any type and for any reason, and no older ones", () => {
    const input = inputOf(
      [
        bal(1, 100_000, { balanceType: "CLBD" }),
        bal(2, 100_000),
        bal(3, 100_000, { balanceType: "CLBD" }),
        bal(4, 100_000),
        bal(5, 1, { balanceType: "CLBD" }),
        bal(6, 2, { referenceDate: mar(1) }),
        bal(7, 3),
        bal(8, 4, { balanceType: "CLBD" }),
      ],
      [rec(2, mar(2), 0)],
      { importedTo: mar(6) },
    );
    expect(compareBalances(input)).toStrictEqual({
      kind: "equal",
      from: mar(2),
      to: mar(4),
      compared: 2,
      newerNotCompared: 4,
      difference: 0,
      gaps: [],
    });
  });

  it("the number decides which balance is newer, also when the clock was put back", () => {
    const balances = [bal(1, 100_000), bal(2, 90_000, { day: mar(9) }), bal(3, 90_000)];
    expect(compare(balances)).toStrictEqual({
      kind: "mismatch",
      from: mar(1),
      to: mar(3),
      compared: 3,
      newerNotCompared: 0,
      difference: -10_000,
      gaps: [gap(1, 9, -10_000)],
    });
    // Balance 2 is not used. Its day is later than that of balance 3, but its number is not.
    expect(compare(balances, [], { importedTo: mar(3) })).toMatchObject({
      to: mar(3),
      compared: 2,
      newerNotCompared: 0,
    });
    // Balance 3 is not used. Its day is earlier than that of balance 2, but its number is not.
    const other = bal(3, 90_000, { day: mar(1), balanceType: "CLBD" });
    expect(compare([bal(1, 100_000), bal(2, 90_000), other])).toMatchObject({
      to: mar(2),
      compared: 2,
      newerNotCompared: 1,
    });
  });
});

describe("BC5 the tolerance", () => {
  it("a step equal to the tolerance opens no gap, and one øre more does, in both directions", () => {
    for (const sign of [1, -1]) {
      expect(compareBalances(drifts([0, sign * 100], 100))).toMatchObject({
        kind: "equal",
        difference: sign * 100,
        gaps: [],
      });
      expect(compareBalances(drifts([0, sign * 101], 100))).toMatchObject({
        kind: "unconfirmed",
        difference: sign * 101,
        gaps: [gap(1, 2, sign * 101, false)],
      });
    }
  });

  it("with tolerance 0 a difference of one øre is a gap", () => {
    expect(gapsOf(compareBalances(drifts([0, 1])))).toEqual([gap(1, 2, 1, false)]);
    expect(gapsOf(compareBalances(drifts([0, 0])))).toEqual([]);
  });

  it("small steps open one gap when together they are above the tolerance, on the day that happens", () => {
    expect(compareBalances(drifts([0, 60, 100], 100))).toMatchObject({ kind: "equal" });
    expect(gapsOf(compareBalances(drifts([0, 60, 101, 101], 100)))).toEqual([gap(2, 3, 101)]);
  });

  it("after a gap, the next steps are measured from what the open gaps explain", () => {
    expect(gapsOf(compareBalances(drifts([0, 60, 120, 220], 100)))).toEqual([gap(2, 3, 120)]);
    expect(gapsOf(compareBalances(drifts([0, 60, 120, 221], 100)))).toEqual([
      gap(2, 3, 120),
      gap(3, 4, 101, false),
    ]);
  });

  it("small steps in opposite directions cancel out", () => {
    expect(compareBalances(drifts([0, 80, -20, 90, 0], 100))).toMatchObject({
      kind: "equal",
      difference: 0,
    });
  });
});

describe("BC5 a later step that solves gaps", () => {
  /** Opens gaps of 10, 200 and 3000 øre, and then has a step of `step`. */
  const threeGapsAnd = (step: number) =>
    gapsOf(compareBalances(drifts([0, 10, 210, 3_210, 3_210 + step])));

  it("removes exactly the one gap that it solves", () => {
    expect(threeGapsAnd(-10)).toEqual([gap(2, 3, 200), gap(3, 4, 3_000)]);
    expect(threeGapsAnd(-200)).toEqual([gap(1, 2, 10), gap(3, 4, 3_000)]);
    expect(threeGapsAnd(-3_000)).toEqual([gap(1, 2, 10), gap(2, 3, 200)]);
  });

  it("removes a run of gaps that follow each other, and the others keep their days and differences", () => {
    expect(threeGapsAnd(-210)).toEqual([gap(3, 4, 3_000)]);
    expect(threeGapsAnd(-3_200)).toEqual([gap(1, 2, 10)]);
    expect(threeGapsAnd(-3_210)).toEqual([]);
  });

  it("gaps that do not follow each other are not a run: the step is a new gap", () => {
    expect(threeGapsAnd(-3_010)).toEqual([
      gap(1, 2, 10),
      gap(2, 3, 200),
      gap(3, 4, 3_000),
      gap(4, 5, -3_010, false),
    ]);
  });

  it("a step in the same direction solves nothing", () => {
    expect(threeGapsAnd(200)).toHaveLength(4);
  });

  it("gaps on both sides of a removed gap follow each other from then on", () => {
    // 200 is solved first; then 10 and 3000 are neighbours, and one step solves both.
    const values = [0, 10, 210, 3_210, 3_010];
    expect(gapsOf(compareBalances(drifts(values)))).toEqual([gap(1, 2, 10), gap(3, 4, 3_000)]);
    expect(gapsOf(compareBalances(drifts([...values, 0])))).toEqual([]);
  });

  it("solves within the tolerance: a remainder equal to it does, and one øre more is a new gap", () => {
    const after = (step: number) => gapsOf(compareBalances(drifts([0, 1_000, 1_000 + step], 100)));
    expect(after(-900)).toEqual([]);
    expect(after(-1_100)).toEqual([]);
    expect(after(-899)).toEqual([gap(1, 2, 1_000), gap(2, 3, -899, false)]);
    expect(after(-1_101)).toEqual([gap(1, 2, 1_000), gap(2, 3, -1_101, false)]);
  });

  it("the remainder of a solved gap is not forgotten", () => {
    expect(compareBalances(drifts([0, 1_000, 100, 100], 100))).toMatchObject({
      kind: "equal",
      difference: 100,
    });
    expect(gapsOf(compareBalances(drifts([0, 1_000, 100, 101], 100)))).toEqual([
      gap(3, 4, 101, false),
    ]);
  });

  it("of several gaps that would do, the newest is removed", () => {
    // Gaps of 100, 500 and 100; a step of -100.
    expect(gapsOf(compareBalances(drifts([0, 100, 600, 700, 600])))).toEqual([
      gap(1, 2, 100),
      gap(2, 3, 500),
    ]);
  });

  it("the run whose last gap is newest goes before a shorter, older one", () => {
    // Gaps of 300, 100 and 200; a step of -300 solves the first one, or the last two.
    expect(gapsOf(compareBalances(drifts([0, 300, 400, 600, 300])))).toEqual([gap(1, 2, 300)]);
  });

  it("of runs with the same last gap, the shortest is removed, also when a longer one fits better", () => {
    // Tolerance 100, gaps of 150 and 1000; after a step of -1080 the last gap leaves -80, and both leave 70.
    expect(gapsOf(compareBalances(drifts([0, 150, 1_150, 70], 100)))).toEqual([gap(1, 2, 150)]);
  });

  it("a new gap in the other direction can be part of the run that is solved", () => {
    // Gaps of 30, 700 and 20; the step of -50 solves none of them, and then -700 solves all four.
    const values = [0, 30, 730, 750, 700];
    expect(gapsOf(compareBalances(drifts(values)))).toEqual([
      gap(1, 2, 30),
      gap(2, 3, 700),
      gap(3, 4, 20),
      gap(4, 5, -50, false),
    ]);
    expect(compareBalances(drifts([...values, 0]))).toMatchObject({ kind: "equal", gaps: [] });
  });
});

describe("BC6 confirmed, kind and too few balances", () => {
  it("only a gap that the newest used balance opened is not confirmed", () => {
    expect(compareBalances(drifts([0, 10]))).toMatchObject({
      kind: "unconfirmed",
      gaps: [gap(1, 2, 10, false)],
    });
    expect(compareBalances(drifts([0, 10, 10]))).toMatchObject({
      kind: "mismatch",
      gaps: [gap(1, 2, 10, true)],
    });
    expect(compareBalances(drifts([0, 10, 210]))).toMatchObject({
      kind: "mismatch",
      gaps: [gap(1, 2, 10, true), gap(2, 3, 200, false)],
    });
  });

  it("a newer balance that is not used confirms nothing", () => {
    const { balances } = drifts([0, 10, 10]);
    expect(compare(balances, [], { importedTo: mar(2) })).toMatchObject({
      kind: "unconfirmed",
      newerNotCompared: 1,
      gaps: [gap(1, 2, 10, false)],
    });
  });

  it("a gap is confirmed by a newer used balance also when that one solved another gap", () => {
    expect(compareBalances(drifts([0, 10, 210, 200]))).toMatchObject({
      kind: "mismatch",
      gaps: [gap(2, 3, 200, true)],
    });
  });

  it("equal without gaps, also when the difference is within the tolerance but not 0", () => {
    expect(compareBalances(drifts([0, 0, 0]))).toMatchObject({ kind: "equal", gaps: [] });
    expect(compareBalances(drifts([0, 5, 9], 10))).toMatchObject({ kind: "equal", difference: 9 });
  });

  it("no balance, one balance, or one used balance among several: unknown, too-few-balances", () => {
    expect(compare([])).toStrictEqual(TOO_FEW);
    expect(compare([], [rec(1, mar(1), -5_000)], { importedTo: mar(1) })).toStrictEqual(TOO_FEW);
    expect(compare([bal(1, 100_000)])).toStrictEqual(TOO_FEW);
    const other = { balanceType: "CLBD" };
    expect(compare([bal(1, 100_000, other), bal(2, 100_000), bal(3, 1, other)])).toStrictEqual(
      TOO_FEW,
    );
  });

  it("owed_positive turns the sign of the balances round, and 0 stays 0", () => {
    const rules = { sign: "owed_positive" } as const;
    expect(gapsOf(compare([bal(1, 20_000), bal(2, 25_000)], [], { rules }))).toEqual([
      gap(1, 2, -5_000, false),
    ]);
    expect(compare([bal(1, 0), bal(2, 0)], [], { rules })).toStrictEqual({
      kind: "equal",
      from: mar(1),
      to: mar(2),
      compared: 2,
      newerNotCompared: 0,
      difference: m(0),
      gaps: [],
    });
  });
});
