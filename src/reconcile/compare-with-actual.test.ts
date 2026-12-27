// T113 reconcile: compareWithActual, which balance is used and what the result is (src/push-command/SPEC.md § Balance
// in Actual, "What is compared" and "Result"; acceptance criteria BA2 to BA4). The examples J1 to J20 are in
// fixtures/reconcile/actual-examples.json. Unless a test says otherwise, balance n has number n and day 2026-03-0n,
// `importedTo` is the latest day of a balance, `startDate` is 2026-03-01 and the tolerance is 0. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACTUAL_EXAMPLES,
  ACTUAL_EXAMPLES_FILE,
  actualExample,
  actualInput,
  compared,
  NO_USABLE,
  withoutBalance,
} from "../../tests/helpers/actual-comparison.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, rec } from "../../tests/helpers/reconcile.js";
import type { ActualComparison, ActualComparisonInput, ActualUnknown } from "./index.js";
import { compareWithActual } from "./index.js";

const compare = (...args: Parameters<typeof actualInput>) =>
  compareWithActual(actualInput(...args));

/** `r0` of the examples: it came with the first response, so every balance has it already. */
const R0 = rec(1, "2026-02-20", -5_000);

describe("BA2 the examples of compareWithActual in the SPEC", () => {
  it("the fixture is synthetic and has the examples J1 to J20, and the first gives its result", () => {
    expect(readJson(ACTUAL_EXAMPLES_FILE)).toHaveProperty("_synthetic", true);
    expect(ACTUAL_EXAMPLES.map(({ name }) => name.split(" ")[0])).toEqual(
      Array.from({ length: 20 }, (_, i) => `J${String(i + 1)}`),
    );
    const { input, expected } = actualExample("J1");
    expect(compareWithActual(input)).toStrictEqual(expected);
  });

  it.each(ACTUAL_EXAMPLES)("$name", ({ input, expected }) => {
    expect(compareWithActual(input)).toStrictEqual(expected);
  });
});

type Result = ActualComparison | ActualUnknown;
type RuleCase = {
  /** The number of the balance that the rule is about. */
  readonly number: number;
  /** Inputs in which that balance passes all rules, and the result. */
  readonly passes: readonly ActualComparisonInput[];
  readonly used: Result;
  /** The same just past the limit, so that it fails this rule only, and the result. */
  readonly fails: readonly ActualComparisonInput[];
  readonly notUsed: Result;
};

/** Balance 1 is equal to `cleared`; balance 2 differs by -12000. `over` changes balance 2. */
const pair = (
  over: Parameters<typeof bal>[2] = {},
  rest: Parameters<typeof actualInput>[3] = {},
  records = [R0],
) => actualInput([bal(1, 100_000), bal(2, 88_000, over)], records, 100_000, rest);
const SECOND_USED = compared("unconfirmed", 2, -12_000);
const FIRST_USED = compared("equal", 1, 0);

/** As `pair`, but the clock was put back: balance 1 is of 2026-03-05, and the newer balance 2 of 2026-03-03. */
const clockBack = (rest: Parameters<typeof actualInput>[3]) =>
  actualInput(
    [bal(1, 100_000, { day: mar(5) }), bal(2, 88_000, { day: mar(3) })],
    [R0],
    100_000,
    rest,
  );

/** Balance 1 is from before the first record of the store. Both differ from `cleared` when both are used. */
const beforeFirst = (...records: Parameters<typeof actualInput>[1]) =>
  actualInput([bal(1, 100_000, { day: mar(5) }), bal(2, 88_000, { day: mar(6) })], records, 95_000);

const RULE_CASES: Readonly<Record<string, RuleCase>> = {
  "rule 1: the balance type, which must be equal and not only alike": {
    number: 2,
    passes: [pair()],
    used: SECOND_USED,
    fails: ["CLBD", "itbd", "ITBD ", "ITB", "ITBDX"].map((balanceType) => pair({ balanceType })),
    notUsed: FIRST_USED,
  },
  "rule 1: a day equal to rules.from, and one day before it": {
    number: 2,
    passes: [clockBack({ rules: { from: mar(3) } })],
    used: compared("unconfirmed", 3, -12_000),
    fails: [clockBack({ rules: { from: mar(4) } })],
    notUsed: compared("equal", 5, 0),
  },
  "rule 2: a day equal to importedTo, and one day after it": {
    number: 2,
    passes: [pair({}, { importedTo: mar(2) }), pair({}, { importedTo: mar(3) })],
    used: SECOND_USED,
    fails: [pair({}, { importedTo: mar(1) })],
    notUsed: FIRST_USED,
  },
  "rule 3: a record booked on the reference date, and one booked a day after it": {
    number: 2,
    passes: [
      pair({ referenceDate: mar(2) }, {}, [R0, rec(2, mar(2), 0)]),
      // A record that came after the balance does not matter, whatever its booking date.
      pair({ referenceDate: mar(2) }, {}, [R0, rec(2, mar(2), 0), rec(3, mar(9), 0)]),
      pair({ referenceDate: null }, {}, [R0, rec(2, mar(9), 0)]),
    ],
    used: SECOND_USED,
    fails: [
      pair({ referenceDate: mar(1) }, {}, [R0, rec(2, mar(2), 0)]),
      // Any record up to the balance counts for the rule, not only the last one.
      pair({ referenceDate: mar(1) }, {}, [rec(1, mar(2), 0), rec(2, mar(1), 0)]),
    ],
    notUsed: FIRST_USED,
  },
  "rule 4: the first record booked a day after the balance, and one booked on its day": {
    number: 1,
    passes: [
      beforeFirst(rec(2, mar(6), 0)),
      // Only the records with the lowest number decide.
      beforeFirst(rec(2, mar(6), 0), rec(3, mar(1), 0)),
      beforeFirst(rec(1, mar(1), 0), rec(2, mar(1), 0)),
      beforeFirst(),
    ],
    used: compared("mismatch", 6, -7_000),
    fails: [
      beforeFirst(rec(2, mar(5), 0)),
      beforeFirst(rec(2, mar(1), 0)),
      // One of several records with the lowest number is enough.
      beforeFirst(rec(2, mar(6), 0), rec(2, mar(5), 0)),
    ],
    notUsed: compared("unconfirmed", 6, -7_000),
  },
  "rule 5: a day equal to startDate, and one day before it": {
    number: 2,
    passes: [clockBack({ startDate: mar(3) })],
    used: compared("unconfirmed", 3, -12_000),
    fails: [clockBack({ startDate: mar(4) })],
    notUsed: compared("equal", 5, 0),
  },
};

describe("BA3 a balance that fails one of the five rules has no effect on the result", () => {
  it.each(Object.entries(RULE_CASES))("%s", (_name, { number, passes, used, fails, notUsed }) => {
    for (const [i, input] of passes.entries())
      expect(compareWithActual(input), `passes ${String(i)}`).toStrictEqual(used);
    for (const [i, input] of fails.entries()) {
      const result = compareWithActual(input);
      expect(result, `fails ${String(i)}`).toStrictEqual(notUsed);
      expect(compareWithActual(withoutBalance(input, number)), `without ${String(i)}`).toEqual(
        result,
      );
    }
  });

  it("importedTo null: no balance is used", () => {
    expect(compareWithActual(pair({}, { importedTo: null }))).toStrictEqual(NO_USABLE);
  });

  it("a balance between two usable ones that fails a rule does not confirm or refute a difference", () => {
    const three = (first: number, second: number) =>
      compare(
        [bal(1, first), bal(2, second, { balanceType: "CLBD" }), bal(3, 88_000)],
        [],
        100_000,
      );
    // Balance 2 would refute the difference in the first case, and confirm it in the second.
    expect(three(90_000, 100_000)).toStrictEqual(compared("mismatch", 3, -12_000));
    expect(three(100_000, 90_000)).toStrictEqual(compared("unconfirmed", 3, -12_000));
  });

  it("without a usable balance the result is unknown with no-usable-balance, also when cleared is 0", () => {
    const only = (
      over: Parameters<typeof bal>[2],
      rest: Parameters<typeof actualInput>[3] = {},
      records: Parameters<typeof actualInput>[1] = [],
    ) => [bal(1, 0, { day: mar(5), ...over }), rest, records] as const;
    const cases = {
      type: only({ balanceType: "CLBD" }),
      "first day": only({}, { rules: { from: mar(6) } }),
      importedTo: only({}, { importedTo: mar(4) }),
      "nothing imported": only({}, { importedTo: null }),
      "reference date": only({ referenceDate: mar(3) }, {}, [rec(1, mar(4), 0)]),
      "before the first record": only({}, {}, [rec(2, mar(5), 0)]),
      startDate: only({}, { startDate: mar(6) }),
    };
    for (const cleared of [0, 100_000]) {
      for (const [name, [balance, rest, records]] of Object.entries(cases))
        expect(compare([balance], records, cleared, rest), name).toStrictEqual(NO_USABLE);
      expect(compare([], [], cleared)).toStrictEqual(NO_USABLE);
      expect(compare([], [R0], cleared, { importedTo: mar(9) })).toStrictEqual(NO_USABLE);
    }
    // The balance that these cases start from is usable.
    expect(compare([bal(1, 0, { day: mar(5) })], [], 0)).toStrictEqual(compared("equal", 5, 0));
  });
});

describe("BA2 the bank's side: the balance plus the records with a higher number", () => {
  it("a record counts exactly when its number is above that of the balance", () => {
    const withRecord = (number: number) =>
      compare([{ ...bal(5, 100_000), day: mar(5) }], [R0, rec(number, mar(5), -700)], 100_000);
    for (const number of [6, 7, 100])
      expect(withRecord(number), String(number)).toStrictEqual(compared("unconfirmed", 5, -700));
    for (const number of [1, 4, 5])
      expect(withRecord(number), String(number)).toStrictEqual(compared("equal", 5, 0));
  });

  it("booking dates do not decide it: before, on and after the day of the balance, and before startDate", () => {
    const dates = ["2026-01-15", "2026-02-28", mar(4), mar(5), mar(6), mar(20)];
    for (const date of dates) {
      const records = (number: number) => [R0, rec(number, date, -700)];
      expect(compare([bal(5, 100_000)], records(6), 99_300), date).toStrictEqual(
        compared("equal", 5, 0),
      );
      expect(compare([bal(5, 100_000)], records(5), 100_000), date).toStrictEqual(
        compared("equal", 5, 0),
      );
    }
  });

  it("each balance gets the records after it, also for the balance that confirms a difference", () => {
    const records = [R0, rec(2, mar(2), -300), rec(3, mar(3), -40)];
    // bank(1) = 1000 - 340 = 660 and bank(2) = 700 - 40 = 660.
    expect(compare([bal(1, 1_000), bal(2, 700)], records, 660)).toStrictEqual(
      compared("equal", 2, 0),
    );
    // bank(2) = 760, but bank(1) is still 660.
    expect(compare([bal(1, 1_000), bal(2, 800)], records, 660)).toStrictEqual(
      compared("unconfirmed", 2, 100),
    );
  });

  it("owed_positive turns only the balance round, not the records, for both balances", () => {
    const debt = (first: number, second: number, cleared: number) =>
      compare(
        [bal(1, first), bal(2, second)],
        [R0, rec(2, mar(2), -5_000), rec(3, mar(3), 1_000)],
        cleared,
        { rules: { sign: "owed_positive" } },
      );
    // bank(1) = -20000 - 5000 + 1000 = -24000 and bank(2) = -25000 + 1000 = -24000.
    expect(debt(20_000, 25_000, -24_000)).toStrictEqual(compared("equal", 2, 0));
    expect(debt(20_000, 25_500, -24_000)).toStrictEqual(compared("unconfirmed", 2, -500));
    expect(debt(20_100, 25_500, -24_000)).toStrictEqual(compared("mismatch", 2, -500));
  });
});

describe("BA4 the kind of the result", () => {
  const one = (difference: number, tolerance: number) =>
    compare([bal(1, 50_000 + difference)], [], 50_000, { rules: { toleranceOre: m(tolerance) } });

  it("a difference equal to the tolerance is equal, in either direction, and one øre more is not", () => {
    for (const tolerance of [0, 1, 100])
      for (const sign of [1, -1]) {
        const at = sign * tolerance + 0;
        const past = sign * (tolerance + 1);
        expect(one(at, tolerance)).toStrictEqual(compared("equal", 1, at));
        expect(one(past, tolerance)).toStrictEqual(compared("unconfirmed", 1, past));
      }
  });

  /** The differences of balances 1, 2, 3 ... to `cleared`, with tolerance 100. */
  const differences = (...values: readonly number[]) =>
    compare(
      values.map((value, i) => bal(i + 1, 50_000 + value)),
      [],
      50_000,
      { rules: { toleranceOre: m(100) } },
    );

  it("mismatch when the second newest usable balance is above the tolerance too, whatever its size and sign", () => {
    for (const newest of [101, -101, 40_000])
      for (const before of [101, -101, 102, -7_000, 90_000, newest])
        expect(differences(before, newest), `${String(before)}, ${String(newest)}`).toStrictEqual(
          compared("mismatch", 2, newest),
        );
  });

  it("unconfirmed when the second newest usable balance is within the tolerance, or there is none", () => {
    for (const newest of [101, -101, 40_000]) {
      for (const before of [0, 1, -1, 100, -100])
        expect(differences(before, newest), `${String(before)}, ${String(newest)}`).toStrictEqual(
          compared("unconfirmed", 2, newest),
        );
      expect(differences(newest)).toStrictEqual(compared("unconfirmed", 1, newest));
    }
  });

  it("only the two newest usable balances decide", () => {
    expect(differences(5_000, 0, 5_000)).toStrictEqual(compared("unconfirmed", 3, 5_000));
    expect(differences(0, 5_000, 5_000)).toStrictEqual(compared("mismatch", 3, 5_000));
    expect(differences(5_000, 5_000, 5_000, 100)).toStrictEqual(compared("equal", 4, 100));
  });

  it("the newest balance is the one with the highest number, also when the clock was put back", () => {
    const balances = [
      bal(8, 50_000, { day: mar(9) }),
      bal(9, 57_000, { day: mar(5) }),
      bal(10, 53_000, { day: mar(4) }),
    ];
    expect(compare(balances, [], 50_000)).toStrictEqual(compared("mismatch", 4, 3_000));
    expect(compare(balances.slice(0, 2), [], 50_000)).toStrictEqual(
      compared("unconfirmed", 5, 7_000),
    );
  });
});
