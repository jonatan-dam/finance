// T092 reconcile: which records matchTransfers pairs, which groups are ambiguous, and the order of the result
// (src/reconcile/SPEC.md § Transfer matching; acceptance criteria TM2 to TM7). `out` makes a record with money out and
// `into` one with money in; the first letter of an id names the account. Wrong input is in
// match-transfers.input.test.ts. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addDays, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A,
  B,
  groupOf,
  into,
  matches,
  NONE,
  out,
  pair,
  rec,
  tr,
  TRANSFER_EXAMPLES,
} from "../../tests/helpers/transfers.js";
import type { TransferRecord } from "./index.js";
import { matchTransfers } from "./index.js";

const M = Number.MAX_SAFE_INTEGER;

describe("TM2 the Transfer matching examples of the SPEC", () => {
  it("are 22, T1 to T22, and matchTransfers gives a result for each", () => {
    expect(TRANSFER_EXAMPLES.map(({ name }) => name.split(" ")[0])).toEqual(
      Array.from({ length: 22 }, (_, i) => `T${String(i + 1)}`),
    );
    expect(TRANSFER_EXAMPLES.map((e) => matchTransfers(e.records, e.maxDays))).toHaveLength(22);
  });

  it.each(TRANSFER_EXAMPLES)("$name", ({ records, maxDays, expected }) => {
    expect(matchTransfers(records, maxDays)).toStrictEqual(expected);
  });
});

describe("TM3 two records alone are paired exactly when they are candidates", () => {
  const day = mar(2);

  it("opposite amounts in two accounts are paired, from one øre to the largest safe amount", () => {
    for (const amount of [1, 50_000, M]) {
      const [from, to] = [out("a1", day, amount), into("b1", day, amount)];
      expect(matchTransfers([from, to], 3), String(amount)).toStrictEqual(
        matches([pair(from, to)]),
      );
    }
  });

  it("`from` is the record with money out, whatever its account and its place in the input", () => {
    const [from, to] = [out("b1", day), into("a1", day)];
    expect(matchTransfers([from, to], 3)).toStrictEqual(matches([pair(from, to)]));
    expect(matchTransfers([to, from], 3)).toStrictEqual(matches([pair(from, to)]));
  });

  it("two records of one account give two empty lists", () => {
    expect(matchTransfers([out("a1", day), into("a2", day)], 3)).toStrictEqual(NONE);
  });

  it("amounts that differ by one øre give two empty lists", () => {
    for (const [a, b] of [
      [-50_000, 50_001],
      [-50_000, 49_999],
      [50_000, -50_001],
      [50_000, -49_999],
      [-M, M - 1],
      [0, 1],
      [0, -1],
    ] as const)
      expect(
        matchTransfers([rec("a1", day, a), rec("b1", day, b)], 3),
        `${String(a)} and ${String(b)}`,
      ).toStrictEqual(NONE);
  });

  it("two amounts with the same sign give two empty lists", () => {
    expect(matchTransfers([out("a1", day), out("b1", day)], 3)).toStrictEqual(NONE);
    expect(matchTransfers([into("a1", day), into("b1", day)], 3)).toStrictEqual(NONE);
  });

  it("two amounts of 0 give two empty lists", () => {
    expect(matchTransfers([rec("a1", day, 0), rec("b1", day, 0)], 3)).toStrictEqual(NONE);
  });

  it.each([
    { maxDays: 0, first: "2026-03-02", last: "2026-03-02", next: "2026-03-03", over: "one day" },
    { maxDays: 3, first: "2026-03-02", last: "2026-03-05", next: "2026-03-06", over: "a few days" },
    { maxDays: 1, first: "2026-04-30", last: "2026-05-01", next: "2026-05-02", over: "April" },
    { maxDays: 1, first: "2026-07-31", last: "2026-08-01", next: "2026-08-02", over: "July" },
    { maxDays: 31, first: "2026-01-15", last: "2026-02-15", next: "2026-02-16", over: "January" },
    { maxDays: 2, first: "2026-12-30", last: "2027-01-01", next: "2027-01-02", over: "a new year" },
    { maxDays: 3, first: "2026-02-27", last: "2026-03-02", next: "2026-03-03", over: "Feb 2026" },
    { maxDays: 3, first: "2028-02-27", last: "2028-03-01", next: "2028-03-02", over: "Feb 2028" },
    { maxDays: 1, first: "2028-02-28", last: "2028-02-29", next: "2028-03-01", over: "a leap day" },
    { maxDays: 1, first: "2100-02-28", last: "2100-03-01", next: "2100-03-02", over: "Feb 2100" },
    { maxDays: 2, first: "2400-02-28", last: "2400-03-01", next: "2400-03-02", over: "Feb 2400" },
    { maxDays: 365, first: "2026-03-01", last: "2027-03-01", next: "2027-03-02", over: "a year" },
    {
      maxDays: 366,
      first: "2027-03-01",
      last: "2028-03-01",
      next: "2028-03-02",
      over: "leap year",
    },
    { maxDays: 1, first: "0099-12-31", last: "0100-01-01", next: "0100-01-02", over: "year 99" },
    { maxDays: 1, first: "9999-12-29", last: "9999-12-30", next: "9999-12-31", over: "year 9999" },
  ])(
    "maxDays $maxDays, across $over: $first is paired with $last and not with $next",
    ({ maxDays, first, last, next }) => {
      const [outFirst, inLast] = [out("a1", first), into("b1", last)];
      expect(matchTransfers([outFirst, inLast], maxDays)).toStrictEqual(
        matches([pair(outFirst, inLast)]),
      );
      const [inFirst, outLast] = [into("b1", first), out("a1", last)];
      expect(matchTransfers([inFirst, outLast], maxDays)).toStrictEqual(
        matches([pair(outLast, inFirst)]),
      );
      expect(matchTransfers([outFirst, into("b1", next)], maxDays)).toStrictEqual(NONE);
      expect(matchTransfers([inFirst, out("a1", next)], maxDays)).toStrictEqual(NONE);
    },
  );
});

describe("TM4 the nearer of two possible partners is paired", () => {
  // a1 can go with b1, one day away, or with c1.
  const a1 = out("a1", mar(10));
  const b1 = into("b1", mar(11));
  const c1 = into("c1", mar(12));

  it("the other is in neither list when no candidate is left for it, on either side of the date", () => {
    for (const day of [mar(8), mar(12)]) {
      expect(matchTransfers([a1, b1, into("c1", day)], 3), day).toStrictEqual(
        matches([pair(a1, b1)]),
      );
      const [received, near] = [into("a1", mar(10)), out("b1", mar(9))];
      expect(matchTransfers([received, near, out("c1", day)], 3), day).toStrictEqual(
        matches([pair(near, received)]),
      );
    }
  });

  it("the other is paired when exactly one candidate is left for it, maxDays away", () => {
    const a2 = out("a2", mar(15));
    expect(matchTransfers([a1, a2, b1, c1], 3)).toStrictEqual(
      matches([pair(a1, b1), pair(a2, c1)]),
    );
  });

  it("the other is in neither list when what is left is one day more than maxDays away", () => {
    const a2 = out("a2", mar(16));
    expect(matchTransfers([a1, a2, b1, c1], 3)).toStrictEqual(matches([pair(a1, b1)]));
  });

  it("of two candidates that are left for the other, the nearer one is paired", () => {
    const [a2, b2] = [out("a2", mar(14)), out("b2", mar(15))];
    expect(matchTransfers([a1, a2, b1, b2, c1], 3)).toStrictEqual(
      matches([pair(a1, b1), pair(a2, c1)]),
    );
  });

  it("two candidates that are left for the other at the same distance are ambiguous with it", () => {
    const [a2, b2] = [out("a2", mar(14)), out("b2", mar(14))];
    expect(matchTransfers([a1, a2, b1, b2, c1], 3)).toStrictEqual(
      matches([pair(a1, b1)], [[c1, a2, b2]]),
    );
  });
});

describe("TM5 a group that is not paired is ambiguous as a whole", () => {
  it("records that are joined only through others are in the group", () => {
    // Each is one day after the one before, so only neighbours are joined: two out and two in, on four dates.
    const row = [out("a1", mar(2)), into("b1", mar(3)), out("a2", mar(4)), into("b2", mar(5))];
    // The two ends are 3 days apart, and are not used at that distance either.
    for (const maxDays of [1, 3])
      expect(matchTransfers(row, maxDays), String(maxDays)).toStrictEqual(groupOf(...row));
  });

  it("one more record can join two pairs into one ambiguous group", () => {
    const [a1, b1] = [out("a1", mar(2)), into("b1", mar(2))];
    const [b2, a2] = [out("b2", mar(2)), into("a2", mar(2))];
    const c1 = into("c1", mar(2));
    expect(matchTransfers([a1, b1, b2, a2], 3)).toStrictEqual(
      matches([pair(a1, b1), pair(b2, a2)]),
    );
    expect(matchTransfers([a1, b1, b2, a2, c1], 3)).toStrictEqual(groupOf(a1, b1, b2, a2, c1));
  });

  const group = [out("a1", mar(10)), into("b1", mar(10)), into("c1", mar(10))];

  it("none of its records is paired with a free candidate at a larger distance", () => {
    for (const free of [out("a2", mar(11)), out("b2", mar(9)), into("b2", mar(12))])
      expect(matchTransfers([...group, free], 3), free.id).toStrictEqual(groupOf(...group));
  });

  it("free records near it are still paired with each other", () => {
    const [a2, b2] = [out("a2", mar(11)), into("b2", mar(12))];
    expect(matchTransfers([...group, a2, b2], 3)).toStrictEqual(matches([pair(a2, b2)], [group]));
  });

  it("a group at the distance maxDays is ambiguous too, and one beyond it is in neither list", () => {
    const far = [out("a1", mar(2)), into("b1", mar(5)), into("c1", mar(5))];
    expect(matchTransfers(far, 3)).toStrictEqual(groupOf(...far));
    expect(matchTransfers(far, 2)).toStrictEqual(NONE);
  });

  it("records of other dates or amounts that are not joined are groups of their own", () => {
    const three = (n: string, day: string, amount: number) => [
      out(`a${n}`, day, amount),
      into(`b${n}`, day, amount),
      into(`c${n}`, day, amount),
    ];
    const first = three("1", mar(2), 50_000);
    const second = three("2", mar(9), 50_000);
    const third = three("3", mar(9), 70_000);
    expect(matchTransfers([...third, ...second, ...first], 3)).toStrictEqual(
      matches([], [first, second, third]),
    );
  });
});

/** `count` equal records with the ids `<side>1`, `<side>2` and so on, not in the order of their ids. */
const equal = (make: typeof out, side: "a" | "b", count: number, day: string): TransferRecord[] =>
  [2, 4, 1, 3].filter((n) => n <= count).map((n) => make(`${side}${String(n)}`, day));

describe("TM6 equal records on both sides, each side with one account and one date", () => {
  const COUNTS = [2, 3] as const;
  const day = mar(10);

  it.each(COUNTS)("%i on each side are paired in the order of id, at any distance", (count) => {
    const ids = ["1", "2", "3"].slice(0, count);
    for (const other of [mar(7), mar(9), day, mar(11), mar(13)]) {
      const records = [...equal(into, "b", count, other), ...equal(out, "a", count, day)];
      expect(matchTransfers(records, 3), other).toStrictEqual(
        matches(ids.map((n) => pair(out(`a${n}`, day), into(`b${n}`, other)))),
      );
    }
  });

  it.each(COUNTS)("%i on one side and one more on the other are ambiguous", (count) => {
    for (const other of [day, mar(12)]) {
      const moreOut = [...equal(out, "a", count + 1, day), ...equal(into, "b", count, other)];
      expect(matchTransfers(moreOut, 3), other).toStrictEqual(groupOf(...moreOut));
      const moreIn = [...equal(out, "a", count, day), ...equal(into, "b", count + 1, other)];
      expect(matchTransfers(moreIn, 3), other).toStrictEqual(groupOf(...moreIn));
    }
  });

  it.each(COUNTS)("%i on each side, one of them in a third account, are ambiguous", (count) => {
    for (const other of [day, mar(12)]) {
      const thirdIn = [
        ...equal(out, "a", count, day),
        ...equal(into, "b", count - 1, other),
        into("c1", other),
      ];
      expect(matchTransfers(thirdIn, 3), other).toStrictEqual(groupOf(...thirdIn));
      const thirdOut = [
        ...equal(out, "a", count - 1, day),
        out("c1", day),
        ...equal(into, "b", count, other),
      ];
      expect(matchTransfers(thirdOut, 3), other).toStrictEqual(groupOf(...thirdOut));
    }
  });

  it.each(COUNTS)("%i on each side, one of them on another date, are ambiguous", (count) => {
    // One of the side is 2 days before the other side and the rest 2 days after it: one distance, two dates.
    const twoDates = (make: typeof out, side: "a" | "b") => [
      ...equal(make, side, count - 1, addDays(day, 2)),
      make(`${side}9`, addDays(day, -2)),
    ];
    const inOnTwo = [...equal(out, "a", count, day), ...twoDates(into, "b")];
    expect(matchTransfers(inOnTwo, 3)).toStrictEqual(groupOf(...inOnTwo));
    const outOnTwo = [...twoDates(out, "a"), ...equal(into, "b", count, day)];
    expect(matchTransfers(outOnTwo, 3)).toStrictEqual(groupOf(...outOnTwo));
  });
});

/** Every rotation of `records`, and of `records` turned round. */
const rotations = (records: readonly TransferRecord[]): TransferRecord[][] =>
  [records, [...records].reverse()].flatMap((list) =>
    list.map((_, i) => [...list.slice(i), ...list.slice(0, i)]),
  );

describe("TM7 the order of the result", () => {
  // By code unit "B" comes before "a", and the surrogate pair before U+FF5E. By locale "a" comes before "B".
  const SORTED_IDS = ["B", "a", "\u{1F600}", "\uFF5E"] as const;

  it.each([
    { side: "out", sign: -1 },
    { side: "in", sign: 1 },
  ])(
    "equal records are paired in the order of id by code unit, not by locale: money $side",
    ({ sign }) => {
      const side = SORTED_IDS.map((id) => tr(A, id, mar(2), sign * 500));
      const other = SORTED_IDS.map((_, i) => tr(B, String(i), mar(2), sign * -500));
      const partner = new Map(side.map((record, i) => [record, other[i] ?? record]));
      const expected = [...partner].map(([one, two]) =>
        sign < 0 ? pair(one, two) : pair(two, one),
      );
      const inputs = rotations([...side, ...other]);
      expect(inputs).toHaveLength(16);
      for (const records of inputs)
        expect(matchTransfers(records, 0)).toStrictEqual(matches(expected));
    },
  );

  // By code unit "acc-B" comes before "acc-a" and the id "B" before "a". Each amount is a transfer or group of its own.
  // The pairs in the order of `from`: date, then account, then id. By `to`, distance or amount the order is another.
  const PAIRS = [
    pair(tr("acc-c", "z", mar(1), -400), tr("acc-a", "9", mar(4), 400)),
    pair(tr("acc-B", "z", mar(2), -300), tr("acc-c", "8", mar(3), 300)),
    pair(tr("acc-a", "B", mar(2), -200), tr("acc-c", "7", mar(2), 200)),
    pair(tr("acc-a", "a", mar(2), -100), tr("acc-c", "6", mar(1), 100)),
  ];
  // The groups in the order of their first record: date, then account, then id. The first is found at 2 days.
  const GROUPS = [
    [tr("acc-b", "x", mar(1), 900), tr("acc-a", "o", mar(3), -900), tr("acc-c", "y", mar(5), 900)],
    [tr("acc-B", "B", mar(2), 800), tr("acc-B", "a", mar(2), 800), tr("acc-a", "m", mar(2), -800)],
    [tr("acc-a", "C", mar(2), -700), tr("acc-b", "5", mar(2), 700), tr("acc-c", "4", mar(2), 700)],
    [tr("acc-a", "b", mar(2), 600), tr("acc-a", "c", mar(2), 600), tr("acc-c", "1", mar(2), -600)],
  ];
  const ALONE = [tr("acc-a", "alone", mar(1), -150), tr("acc-b", "zero", mar(2), 0)];
  const ALL = [...PAIRS.flatMap(({ from, to }) => [to, from]), ...GROUPS.flat(), ...ALONE];

  it("pairs by `from`, groups by their first record, records in a group: date, account, id", () => {
    expect(matchTransfers(ALL, 3)).toStrictEqual(matches(PAIRS, GROUPS));
  });

  it("the order of the input has no effect", () => {
    const inputs = rotations(ALL);
    expect(inputs).toHaveLength(2 * 22);
    for (const records of inputs)
      expect(matchTransfers(records, 3)).toStrictEqual(matches(PAIRS, GROUPS));
  });

  it("the input is not changed", () => {
    const records = [...ALL].reverse();
    const before = structuredClone(records);
    // A frozen input also makes a change that is undone later throw.
    expect(matchTransfers(deepFreeze(records), 3)).toStrictEqual(matches(PAIRS, GROUPS));
    expect(records).toStrictEqual(before);
  });

  it("an empty input gives two empty lists", () => {
    for (const maxDays of [0, 3, M]) expect(matchTransfers([], maxDays)).toStrictEqual(NONE);
  });
});
