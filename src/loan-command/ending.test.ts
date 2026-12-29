// T146 loan command: ending without storing, and exceptions (src/loan-command/SPEC.md § Questions, § Failures, § Stop signal;
// criterion LC12; examples K6 and K10). `run` also checks that the stored entries are unchanged and the store file is closed.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Answer,
  badAmount,
  badForm,
  JANUARY,
  machine,
  nothingStored,
  type RunOptions,
  run,
  S,
  UNEXPECTED,
} from "../../tests/helpers/loan-command.js";

afterEach(removeTempDirs);

/** The commands with answers that would store an entry. */
const COMMANDS: readonly {
  readonly args: readonly [string, string];
  readonly answers: readonly string[];
}[] = [
  { args: ["enter", "loan-c"], answers: ["2030-02-28", "10150", "yes"] },
  { args: ["withdraw", "loan-c"], answers: ["2030-02-28", "yes"] },
];
/** One case for each question of each command. */
const QUESTIONS = COMMANDS.flatMap(({ args, answers }) =>
  answers.map((_, at) => ({ command: args[0], args, answers, at, question: at + 1 })),
);
const ENDED = { code: 2, err: [nothingStored("loan-c")], added: [] };

describe("LC12 ending without storing gives `nothing was stored` and 2", () => {
  it("K6 the confirmation `no`, after the summary", async () => {
    const setup = await machine({ stored: JANUARY });
    const answers = ["2030-02-28", "101 500,00", "no"];
    expect(await run(setup, ["enter", "loan-c"], { answers })).toMatchObject({
      ...ENDED,
      out: [
        "loan-c: compared, large difference, balance 101500.00 kr on 2030-02-28, forecast 10000.00 kr from 2030-01-31, payments 1, difference 91500.00 kr",
        "loan-c: rate from payment 1: 12 %, config",
      ],
    });
  });

  it("K10 a third unusable amount", async () => {
    const answers = ["2030-02-28", "-100", "1.234", "kr 100"];
    const ran = await run(await machine(), ["enter", "loan-c"], { answers });
    expect(ran).toMatchObject({ code: 2, out: [] });
    expect(ran.err).toEqual([...[1, 2, 3].map(() => badAmount("loan-c")), nothingStored("loan-c")]);
    expect(ran.prompts).toHaveLength(4);
  });

  it.each(COMMANDS)("a third unusable day: $args", async ({ args }) => {
    const setup = await machine({ stored: S });
    const ran = await run(setup, args, { answers: ["1", "2", "3"] });
    expect(ran).toMatchObject({ code: 2, out: [] });
    expect(ran.err).toEqual([...[1, 2, 3].map(() => badForm("loan-c")), nothingStored("loan-c")]);
    expect(ran.prompts).toHaveLength(3);
  });

  it.each(
    COMMANDS.flatMap((c) =>
      ["y", "YES", "Yes", "no", "", " ", "yes yes", "yes.", "ja"].map((answer) => ({
        ...c,
        answer,
      })),
    ),
  )("the confirmation $answer: $args", async ({ args, answers, answer }) => {
    const setup = await machine({ stored: S });
    const ran = await run(setup, args, { answers: [...answers.slice(0, -1), answer] });
    expect(ran).toMatchObject(ENDED);
    expect(ran.prompts).toHaveLength(answers.length);
  });

  it.each(QUESTIONS)("null from question $question of $command", async ({ args, answers, at }) => {
    const setup = await machine({ stored: S });
    const ran = await run(setup, args, { answers: [...answers.slice(0, at), null] });
    expect(ran).toMatchObject(ENDED);
    expect(ran.prompts).toHaveLength(at + 1);
  });

  it.each(QUESTIONS)(
    "stopped() true before question $question of $command",
    async ({ args, answers, at }) => {
      const setup = await machine({ stored: S });
      let asked = 0;
      const ran = await run(setup, args, {
        // True from after the answer before this question has been read as not stopped.
        stopped: stopAfterReading(() => asked, at),
        answers: answers.map((answer) => () => {
          asked += 1;
          return answer;
        }),
      });
      expect(ran).toMatchObject(ENDED);
      expect(ran.prompts.length).toBeLessThanOrEqual(at + 1);
    },
  );

  it.each(QUESTIONS)(
    "stopped() true after the answer to question $question of $command",
    async ({ args, answers, at }) => {
      const setup = await machine({ stored: S });
      let signal = false;
      const list: Answer[] = answers.map((answer, i) => () => {
        signal = i === at;
        return answer;
      });
      const ran = await run(setup, args, { stopped: () => signal, answers: list });
      expect(ran).toMatchObject(ENDED);
      expect(ran.prompts).toHaveLength(at + 1);
    },
  );
});

/** False until `at` answers were given and `stopped` was read once after the last of them; then true. */
function stopAfterReading(asked: () => number, at: number): () => boolean {
  let read = at === 0;
  return () => {
    if (asked() < at) return false;
    if (read) return true;
    read = true;
    return false;
  };
}

describe("LC12 an exception before `add` gives `unexpected error` and 1", () => {
  const MARKER = "exceptionmark-lc12x";
  const fail = (): never => {
    throw new RangeError(`synthetic ${MARKER}`);
  };
  const failed = { code: 1, err: [UNEXPECTED], added: [] };

  it.each(COMMANDS)("from now: $args", async ({ args }) => {
    const setup = await machine({ stored: S });
    const ran = await run(setup, args, { now: fail, secret: [MARKER] });
    expect(ran).toMatchObject({ ...failed, out: [], prompts: [] });
  });

  it.each(COMMANDS)("from a clock without a valid time: $args", async ({ args }) => {
    const setup = await machine({ stored: S });
    const ran = await run(setup, args, { now: () => new Date(Number.NaN) });
    expect(ran).toMatchObject({ ...failed, out: [], prompts: [] });
  });

  it.each(QUESTIONS)(
    "from ask at question $question of $command",
    async ({ args, answers, at }) => {
      const setup = await machine({ stored: S });
      const list: Answer[] = [...answers.slice(0, at), fail];
      const ran = await run(setup, args, { answers: list, secret: [MARKER] });
      expect(ran).toMatchObject(failed);
      expect(ran.prompts).toHaveLength(at + 1);
    },
  );

  it.each(QUESTIONS)(
    "from stopped after question $question of $command",
    async ({ args, answers, at }) => {
      const setup = await machine({ stored: S });
      let broken = false;
      const list: Answer[] = answers.map((answer, i) => () => {
        broken = i === at;
        return answer;
      });
      const stopped = (): boolean => (broken ? fail() : false);
      const ran = await run(setup, args, { stopped, answers: list, secret: [MARKER] });
      expect(ran).toMatchObject(failed);
      expect(ran.prompts).toHaveLength(at + 1);
    },
  );

  it.each(COMMANDS)("from out during the summary: $args", async ({ args, answers }) => {
    const setup = await machine({ stored: S });
    const ran = await run(setup, args, { out: fail, answers, secret: [MARKER] });
    expect(ran).toMatchObject(failed);
    // Nobody can confirm what was not shown.
    expect(ran.prompts).toHaveLength(answers.length - 1);
  });

  it("from out at the second line of the summary", async () => {
    const setup = await machine({ stored: S });
    let lines = 0;
    const out = (): void => {
      lines += 1;
      if (lines === 2) fail();
    };
    const { args, answers } = COMMANDS[0] ?? { args: [], answers: [] };
    const ran = await run(setup, args, { out, answers, secret: [MARKER] });
    expect(ran).toMatchObject(failed);
    expect(ran.prompts).toHaveLength(2);
  });
});

describe("exceptions that are ignored (§ Failures)", () => {
  const fail = (): never => {
    throw new Error("synthetic");
  };

  it("from err: the command goes on, and the exit code stays the same", async () => {
    const setup = await machine({ stored: S });
    const io: RunOptions = { err: fail };
    const enter = ["enter", "loan-c"];
    expect((await run(setup, [], io)).code).toBe(1);
    expect((await run(setup, ["enter", "loan-x"], io)).code).toBe(1);
    expect((await run(setup, enter, { ...io, answers: [null] })).code).toBe(2);
    const answers = ["x", "2030-02-28", "x", "10150", "yes"];
    expect((await run(setup, enter, { ...io, answers })).code).toBe(0);
    expect((await run(setup, enter, { ...io, now: fail })).code).toBe(1);
  });

  it("from out in show, and after the entry was stored", async () => {
    const setup = await machine({ stored: S });
    const shown = await run(setup, ["show"], { out: fail });
    expect(shown).toMatchObject({ code: 0, err: [] });
    for (const { args, answers } of COMMANDS) {
      const out = (line: string): void => {
        if (line === "loan-c: stored") fail();
      };
      expect(await run(setup, args, { out, answers })).toMatchObject({ code: 0, err: [] });
    }
  });
});
