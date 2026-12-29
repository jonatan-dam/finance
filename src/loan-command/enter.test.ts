// T146 loan command: enter (src/loan-command/SPEC.md § Questions, § Enter; criteria LC8, LC9 and LC10; examples K5, K7, K9
// and K13). `run` also checks that nothing is stored before the `yes`, and that exactly one entry is added with code 0.
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  AMOUNT,
  afterToday,
  badAmount,
  badForm,
  CONFIRM,
  documentOf,
  ENTER_DAY,
  JANUARY,
  loanC,
  loanQ,
  machine,
  nothingStored,
  type Ran,
  run,
  S,
} from "../../tests/helpers/loan-command.js";

afterEach(removeTempDirs);

const ENTER = ["enter", "loan-c"];
const STORED = "loan-c: stored";
const K2_C = [
  "loan-c: compared, large difference, balance 10150.00 kr on 2030-02-28, forecast 10000.00 kr from 2030-01-31, payments 1, difference 150.00 kr",
  "loan-c: rate from payment 1: 12 %, config",
];

/** The command stored `document`, after this summary, which was there when the confirmation was asked. */
function expectStored(
  ran: Ran,
  summary: readonly string[],
  document: readonly [string, number],
): void {
  expect(ran).toMatchObject({
    code: 0,
    out: [...summary, STORED],
    added: [documentOf("loan-c", ...document)],
  });
  expect(ran.moments.at(-1)).toMatchObject({ prompt: CONFIRM, out: summary });
}

describe("LC10 enter", () => {
  it("K5 the summary, the confirmation and the stored entry", async () => {
    const setup = await machine({ stored: JANUARY });
    const ran = await run(setup, ENTER, { answers: ["2030-02-28", "10 150,00", "yes"] });
    expectStored(ran, K2_C, ["2030-02-28", 1_015_000]);
    expect(ran.err).toEqual([]);
    expect(ran.prompts).toEqual([ENTER_DAY, AMOUNT, CONFIRM]);
    // Nothing of the summary is written before the last question.
    expect(ran.moments.map(({ out }) => out.length)).toEqual([0, 0, 2]);
  });

  it("K7 a balance that replaces another for the same day", async () => {
    const stored = {
      "loan-c": [...(JANUARY["loan-c"] ?? []), ["2030-02-28", 10_150_000] as const],
    };
    const setup = await machine({ stored });
    const ran = await run(setup, ENTER, { answers: ["2030-02-28", "10150", "yes"] });
    const replaces =
      "loan-c: replaces 101500.00 kr for this day; the older entry stays in the store";
    expectStored(ran, [...K2_C, replaces], ["2030-02-28", 1_015_000]);
  });

  it("K9 an empty answer is today in sync.timezone; unusable answers are asked again", async () => {
    const ran = await run(await machine(), ENTER, {
      now: "2030-02-09T23:30:00Z",
      answers: ["10.02.2030", "2030-02-11", "", "1.234", "1 234", "yes"],
    });
    expectStored(
      ran,
      ["loan-c: first balance, balance 1234.00 kr on 2030-02-10"],
      ["2030-02-10", 123_400],
    );
    expect(ran.err).toEqual([badForm("loan-c"), afterToday("loan-c"), badAmount("loan-c")]);
    expect(ran.prompts).toEqual([ENTER_DAY, ENTER_DAY, ENTER_DAY, AMOUNT, AMOUNT, CONFIRM]);
  });

  it("K13 a balance before others: the comparison of the new one, and the day of the newest", async () => {
    const setup = await machine({ stored: S });
    const ran = await run(setup, ENTER, { answers: ["2030-01-10", "12000", "yes"] });
    const summary = [
      "loan-c: first balance, balance 12000.00 kr on 2030-01-10",
      "loan-c: a newer balance is stored, for 2030-02-28",
    ];
    expectStored(ran, summary, ["2030-01-10", 1_200_000]);
  });

  it("the replaced amount comes before the newer balance, and is the one that was added last", async () => {
    const stored = {
      "loan-c": [["2030-01-31", 5], ...(S["loan-c"] ?? [])] as (readonly [string, number | null])[],
    };
    const setup = await machine({ stored });
    const ran = await run(setup, ENTER, { answers: ["2030-01-31", "11000,00", "yes"] });
    const summary = [
      "loan-c: first balance, balance 11000.00 kr on 2030-01-31",
      "loan-c: replaces 11000.00 kr for this day; the older entry stays in the store",
      "loan-c: a newer balance is stored, for 2030-02-28",
    ];
    // The same day and amount twice is allowed.
    expectStored(ran, summary, ["2030-01-31", 1_100_000]);
  });

  it("a balance that was withdrawn is not replaced", async () => {
    const setup = await machine({
      stored: {
        "loan-c": [
          ["2030-01-31", 5],
          ["2030-01-31", null],
        ],
      },
    });
    const ran = await run(setup, ENTER, { answers: ["2030-01-31", "0", "yes"] });
    expectStored(ran, ["loan-c: first balance, balance 0.00 kr on 2030-01-31"], ["2030-01-31", 0]);
  });

  it("a summary with no forecast can be confirmed", async () => {
    const loans = [loanC({ term_months: 1 }), loanQ()];
    const setup = await machine({ loans, stored: JANUARY });
    const ran = await run(setup, ENTER, { answers: ["2030-02-28", "10150", "yes"] });
    const line =
      "loan-c: no forecast, term-ended, balance 10150.00 kr on 2030-02-28, forecast from 2030-01-31";
    expectStored(ran, [line], ["2030-02-28", 1_015_000]);
  });

  it("a summary with out-of-range can be confirmed", async () => {
    const setup = await machine({
      loans: [loanC({ term_months: 1 })],
      stored: { "loan-c": [["2030-01-10", Number.MAX_SAFE_INTEGER]] },
    });
    const ran = await run(setup, ENTER, { answers: ["2030-01-31", "11000", "yes"] });
    const line = "loan-c: error, out-of-range, balance 11000.00 kr on 2030-01-31";
    expectStored(ran, [line], ["2030-01-31", 1_100_000]);
  });

  it("white space around each answer is ignored", async () => {
    const setup = await machine({ stored: JANUARY });
    const answers = ["  2030-02-28\t", "\u00a010150 ", " yes \r"];
    expectStored(await run(setup, ENTER, { answers }), K2_C, ["2030-02-28", 1_015_000]);
  });

  it("a write lock on the store during `add` gives `not stored: storage` and 2", {
    timeout: 60_000,
  }, async () => {
    const setup = await machine({ stored: JANUARY });
    const other = new DatabaseSync(setup.storePath);
    try {
      const lock = (): string => {
        other.exec("BEGIN IMMEDIATE");
        return "yes";
      };
      const answers = ["2030-02-28", "10150", lock];
      // The other connection ends with the message, so that `run` finds only what the command left open.
      const err = (): void => {
        if (other.isOpen) other.close();
      };
      const ran = await run(setup, ENTER, { answers, err });
      expect(ran).toMatchObject({
        code: 2,
        out: K2_C,
        err: ["loan-c: not stored: storage"],
        added: [],
      });
    } finally {
      if (other.isOpen) other.close();
    }
  });
});

describe("LC9 the day of enter", () => {
  /** An answer that nobody would take for a day; it must be in no line. */
  const MARKER = "daymark-lc9x";

  it.each(["2030-2-10", "10.02.2030", "2030-02-30", "20300210", "२०३०-०२-१०", "today", MARKER])(
    "%s gives the message for the form, and the question again",
    async (typed) => {
      const ran = await run(await machine(), ENTER, { answers: [typed, null], secret: [MARKER] });
      expect(ran).toMatchObject({
        code: 2,
        out: [],
        err: [badForm("loan-c"), nothingStored("loan-c")],
        prompts: [ENTER_DAY, ENTER_DAY],
      });
    },
  );

  it("today is the last day that is usable, in the time zone of the config", async () => {
    // 2030-02-10 in Europe/Oslo and 2030-02-09 in America/New_York.
    const now = "2030-02-09T23:30:00Z";
    for (const [timezone, today, tomorrow] of [
      ["Europe/Oslo", "2030-02-10", "2030-02-11"],
      ["America/New_York", "2030-02-09", "2030-02-10"],
    ] as const) {
      const setup = await machine({ timezone });
      const answers = [tomorrow, today, "1", "yes"];
      const ran = await run(setup, ENTER, { now, answers });
      expect(ran.err).toEqual([afterToday("loan-c")]);
      expect(ran.added).toEqual([documentOf("loan-c", today, 100)]);
      const empty = await run(setup, ENTER, { now, answers: [" ", "2", "yes"] });
      expect(empty.added).toEqual([documentOf("loan-c", today, 200)]);
    }
  });

  it("the clock is read once, directly before the first question", async () => {
    let reads = 0;
    const now = (): Date => {
      reads += 1;
      return new Date(reads === 1 ? "2030-02-10T12:00:00Z" : "2031-01-01T12:00:00Z");
    };
    let atFirst = 0;
    const first = (): string => {
      atFirst = reads;
      return "2030-02-11";
    };
    const ran = await run(await machine(), ENTER, { now, answers: [first, "", "1", "yes"] });
    expect(atFirst).toBe(1);
    expect(reads).toBe(1);
    expect(ran.added).toEqual([documentOf("loan-c", "2030-02-10", 100)]);
  });
});

describe("LC8 the amount of enter", () => {
  const MARKER = "amountmark-lc8x";

  it.each(["1.234", "1,234", "-10150", "+1", "10,5", "kr 100", "", "0".repeat(65), MARKER])(
    "%j gives the message, and the question again",
    async (typed) => {
      const answers = ["2030-01-31", typed, "11000", "yes"];
      const ran = await run(await machine(), ENTER, { answers, secret: [MARKER] });
      expectStored(
        ran,
        ["loan-c: first balance, balance 11000.00 kr on 2030-01-31"],
        ["2030-01-31", 1_100_000],
      );
      expect(ran.err).toEqual([badAmount("loan-c")]);
      expect(ran.prompts).toEqual([ENTER_DAY, AMOUNT, AMOUNT, CONFIRM]);
    },
  );

  it("the third answer for the day and the third for the amount can still be used", async () => {
    const answers = ["x", "x", "2030-01-31", "x", "x", "11000", "yes"];
    const ran = await run(await machine(), ENTER, { answers });
    expect(ran.code).toBe(0);
    expect(ran.err).toEqual([
      ...[1, 2].map(() => badForm("loan-c")),
      ...[1, 2].map(() => badAmount("loan-c")),
    ]);
  });
});
