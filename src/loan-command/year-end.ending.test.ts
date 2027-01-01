// T167 loan command, `year-end`: unusable answers, ending without a comparison, and exceptions from outside
// (src/loan-command/SPEC.md § Questions of `year-end`, § Exit codes and failures of `year-end`; criterion LR6, and of LR11 the
// exceptions from `now`, `ask`, `stopped` and `out`). `yearEnd` also checks that the store file is closed and its rows are
// unchanged. An exception from a function of src/loans is in year-end.calls.test.ts.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Answer, expectRefused, UNEXPECTED } from "../../tests/helpers/loan-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { build } from "../../tests/helpers/loan-payments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ASK_DEBT,
  ASK_INTEREST,
  BAD_FIGURE,
  BOTH,
  expectExample,
  NOT_OVER,
  NOTHING_COMPARED,
  WORLD,
  X1,
  X1_ARGS,
  X6,
  yearArgs,
  yearEnd,
} from "../../tests/helpers/loan-year-end.js";

afterEach(removeTempDirs);

const [DEBT, INTEREST] = ["12 000,00", "2220"] as const;
/** One case for each question: the usable answers before it. */
const QUESTIONS: readonly { readonly question: string; readonly before: readonly string[] }[] = [
  { question: "the debt", before: [] },
  { question: "the interest", before: [DEBT] },
];
const UNUSABLE = ["1.234", "-100", "kr 100"] as const;
const ENDED = { code: 2, out: [], err: [NOTHING_COMPARED] };

describe("LR6 an answer that is not usable", () => {
  it.each(
    QUESTIONS.flatMap((q) => [
      ...UNUSABLE.map((answer) => ({ ...q, answers: [answer, answer, answer] })),
      { ...q, answers: [...UNUSABLE] },
    ]),
  )(
    "$answers at $question give the message three times, then `nothing was compared` and 2",
    async ({ before, answers }) => {
      const ran = await yearEnd(await build(WORLD), X1_ARGS, { answers: [...before, ...answers] });
      const prompt = before.length === 0 ? ASK_DEBT : ASK_INTEREST;
      expect(ran).toMatchObject({
        code: 2,
        out: [],
        err: [BAD_FIGURE, BAD_FIGURE, BAD_FIGURE, NOTHING_COMPARED],
        prompts: [...BOTH.slice(0, before.length), prompt, prompt, prompt],
      });
    },
  );

  it.each([
    { where: "the debt", answers: ["1.234", "-100", DEBT, INTEREST], asked: [3, 1] },
    { where: "the interest", answers: [DEBT, "kr 100", "1.234", INTEREST], asked: [1, 3] },
    {
      where: "both questions",
      answers: ["1.234", "-100", DEBT, "kr 100", "1.234", INTEREST],
      asked: [3, 3],
    },
  ])("two and then a usable one at $where go on: X1", async ({ answers, asked }) => {
    const ran = await yearEnd(await build(WORLD), X1_ARGS, { answers });
    const [debt = 0, interest = 0] = asked;
    expect(ran).toMatchObject({
      code: 0,
      out: X1.out,
      err: Array.from({ length: debt + interest - 2 }, () => BAD_FIGURE),
      prompts: [
        ...Array.from({ length: debt }, () => ASK_DEBT),
        ...Array.from({ length: interest }, () => ASK_INTEREST),
      ],
    });
  });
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

/** Runs X1 with a stop signal that comes once `at` answers were given and `stopped` was read as false after the last. */
async function stopLate(at: number): Promise<Awaited<ReturnType<typeof yearEnd>>> {
  let asked = 0;
  const answers: Answer[] = [DEBT, INTEREST].map((answer) => () => {
    asked += 1;
    return answer;
  });
  const stopped = stopAfterReading(() => asked, at);
  return yearEnd(await build(WORLD), X1_ARGS, { answers, stopped });
}

describe("LR6 ending without a comparison gives `nothing was compared` and 2", () => {
  it.each(QUESTIONS)("null from ask at $question", async ({ before }) => {
    const ran = await yearEnd(await build(WORLD), X1_ARGS, { answers: [...before, null] });
    expect(ran).toMatchObject({ ...ENDED, prompts: BOTH.slice(0, before.length + 1) });
  });

  it("stopped() true before the debt: no question is asked", async () => {
    expect(await stopLate(0)).toMatchObject({ ...ENDED, prompts: [] });
  });

  it("stopped() true before the interest", async () => {
    const ran = await stopLate(1);
    expect(ran).toMatchObject(ENDED);
    // It may show only at the reading after the answer.
    expect([[ASK_DEBT], BOTH]).toContainEqual(ran.prompts);
  });

  it.each(QUESTIONS)("stopped() true after the answer to $question", async ({ before }) => {
    let signal = false;
    const answers: Answer[] = [DEBT, INTEREST].map((answer, i) => () => {
      signal = i === before.length;
      return answer;
    });
    const ran = await yearEnd(await build(WORLD), X1_ARGS, { answers, stopped: () => signal });
    expect(ran).toMatchObject({ ...ENDED, prompts: BOTH.slice(0, before.length + 1) });
  });

  it("a stopped() that turns true after it was read as false after the last answer changes nothing: X1", async () => {
    expect(await stopLate(2)).toMatchObject({ code: 0, out: X1.out, err: [], prompts: BOTH });
  });

  it("a stop signal during the start: a refusal keeps its message and 1", async () => {
    const ran = await yearEnd(await build(WORLD), yearArgs("2031", "loan-y"), {
      stopped: () => true,
    });
    expectRefused(ran, NOT_OVER);
  });
});

describe("LR11 an exception from outside", () => {
  const MARKER = "exceptionmark-lr11x";
  const fail = (): never => {
    throw new RangeError(`synthetic ${MARKER}`);
  };
  const secret = [MARKER];
  const FAILED = { code: 1, out: [], err: [UNEXPECTED] };

  it("from now: `unexpected error`, 1 and no question", async () => {
    const ran = await yearEnd(await build(WORLD), X1_ARGS, { now: fail, secret });
    expect(ran).toMatchObject({ ...FAILED, prompts: [] });
  });

  it("from a clock without a valid time: `unexpected error`, 1 and no question", async () => {
    const now = (): Date => new Date(Number.NaN);
    const ran = await yearEnd(await build(WORLD), X1_ARGS, { now });
    expect(ran).toMatchObject({ ...FAILED, prompts: [] });
  });

  it.each(QUESTIONS)("from ask at $question: `unexpected error` and 1", async ({ before }) => {
    const ran = await yearEnd(await build(WORLD), X1_ARGS, { answers: [...before, fail], secret });
    expect(ran).toMatchObject({ ...FAILED, prompts: BOTH.slice(0, before.length + 1) });
  });

  it.each(QUESTIONS)(
    "from stopped after the answer to $question: `unexpected error` and 1",
    async ({ before }) => {
      let broken = false;
      const answers: Answer[] = [DEBT, INTEREST].map((answer, i) => () => {
        broken = i === before.length;
        return answer;
      });
      const stopped = (): boolean => (broken ? fail() : false);
      const ran = await yearEnd(await build(WORLD), X1_ARGS, { answers, stopped, secret });
      expect(ran).toMatchObject({ ...FAILED, prompts: BOTH.slice(0, before.length + 1) });
    },
  );

  it.each([X1, X6])(
    "from out, at every line of $name: the code and the lines stay the same",
    async (example) => {
      await expectExample(await build(example.world), example, { out: fail, secret });
    },
  );

  it("from err: the command goes on, and the exit code stays the same", async () => {
    const setup = await build(WORLD);
    const io = { err: fail, secret };
    const answers = ["1.234", DEBT, "-100", INTEREST];
    expect(await yearEnd(setup, X1_ARGS, { ...io, answers })).toMatchObject({
      code: 0,
      out: X1.out,
    });
    expect((await yearEnd(setup, X1_ARGS, { ...io, answers: [null] })).code).toBe(2);
    expect((await yearEnd(setup, yearArgs("2031", "loan-y"), io)).code).toBe(1);
  });
});
