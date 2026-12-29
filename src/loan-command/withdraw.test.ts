// T146 loan command: withdraw (src/loan-command/SPEC.md § Withdraw, § Day; criteria LC9 and LC11; example K8). `run` also
// checks that nothing is stored before the `yes`, and that exactly one entry is added with code 0.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  afterToday,
  badForm,
  CONFIRM,
  documentOf,
  JANUARY,
  loanC,
  machine,
  noneForDay,
  nothingStored,
  run,
  S,
  WITHDRAW_DAY,
} from "../../tests/helpers/loan-command.js";

afterEach(removeTempDirs);

const WITHDRAW = ["withdraw", "loan-c"];

describe("LC11 withdraw", () => {
  it("K8 the prompts, the lines and the document; show then no longer counts the balance", async () => {
    const setup = await machine({ stored: S });
    const summary =
      "loan-c: withdraws the balance 10150.00 kr on 2030-02-28; the older entry stays in the store";
    const ran = await run(setup, WITHDRAW, { answers: ["2030-02-28", "yes"] });
    expect(ran).toMatchObject({
      code: 0,
      out: [summary, "loan-c: stored"],
      err: [],
      prompts: [WITHDRAW_DAY, CONFIRM],
      added: [documentOf("loan-c", "2030-02-28", null)],
    });
    expect(ran.moments.at(-1)?.out).toEqual([summary]);
    const shown = await run(setup, ["show"]);
    expect(shown.out[0]).toBe("loan-c: first balance");
  });

  it("entering the day again after that makes a balance count for it", async () => {
    const setup = await machine({ stored: S });
    await run(setup, WITHDRAW, { answers: ["2030-02-28", "yes"] });
    const answers = ["2030-02-28", "10000", "yes"];
    expect((await run(setup, ["enter", "loan-c"], { answers })).code).toBe(0);
    const { out } = await run(setup, ["show", "--show-amounts"]);
    expect(out[0]).toBe(
      "loan-c: compared, within tolerance, balance 10000.00 kr on 2030-02-28, forecast 10000.00 kr from 2030-01-31, payments 1, difference 0.00 kr",
    );
  });

  it("the amount is that of the entry that counts, also for a day before the newest", async () => {
    const entries = [["2030-01-31", 5] as const, ...(S["loan-c"] ?? [])];
    const setup = await machine({ loans: [loanC()], stored: { "loan-c": entries } });
    const ran = await run(setup, WITHDRAW, { answers: [" 2030-01-31 ", " yes "] });
    expect(ran.out[0]).toBe(
      "loan-c: withdraws the balance 11000.00 kr on 2030-01-31; the older entry stays in the store",
    );
    expect(ran.added).toEqual([documentOf("loan-c", "2030-01-31", null)]);
  });
});

describe("LC9 the day of withdraw", () => {
  it.each(["2030-2-10", "10.02.2030", "2030-02-30", "20300210", "", "  "])(
    "%j gives the message for the form, and the question again",
    async (typed) => {
      const setup = await machine({ stored: S });
      const ran = await run(setup, WITHDRAW, { answers: [typed, null] });
      expect(ran).toMatchObject({
        code: 2,
        out: [],
        err: [badForm("loan-c"), nothingStored("loan-c")],
        prompts: [WITHDRAW_DAY, WITHDRAW_DAY],
      });
    },
  );

  it("a day after today, a day without a balance and one that was withdrawn have their messages", async () => {
    const stored = {
      "loan-c": [
        ...(JANUARY["loan-c"] ?? []),
        ["2030-02-28", 1_015_000] as const,
        ["2030-02-28", null] as const,
      ],
      // A balance of another loan does not count.
      "loan-q": S["loan-q"] ?? [],
    };
    const setup = await machine({ stored });
    const none = await run(setup, WITHDRAW, {
      answers: ["2030-02-28", "2030-02-10", "2030-04-05"],
    });
    expect(none.err).toEqual([
      ...[1, 2, 3].map(() => noneForDay("loan-c")),
      nothingStored("loan-c"),
    ]);
    expect(none).toMatchObject({ code: 2, out: [] });
    const future = await run(setup, WITHDRAW, { answers: ["2030-04-06", "2030-01-31", "yes"] });
    expect(future).toMatchObject({ code: 0, err: [afterToday("loan-c")] });
  });

  it("a balance that is dated after today can be withdrawn only once that day has come", async () => {
    const setup = await machine({ stored: { "loan-c": [["2030-04-06", 100]] } });
    const early = await run(setup, WITHDRAW, { answers: ["2030-04-06", null] });
    expect(early.err).toEqual([afterToday("loan-c"), nothingStored("loan-c")]);
    const now = "2030-04-06T12:00:00Z";
    const ran = await run(setup, WITHDRAW, { now, answers: ["2030-04-06", "yes"] });
    expect(ran.added).toEqual([documentOf("loan-c", "2030-04-06", null)]);
  });
});
