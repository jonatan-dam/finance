// T078 every way in which a question of terminal.ts can end, with fake streams and a fake clock
// (src/consent-command/SPEC.md § Terminal, "The end of a question without an answer"; acceptance criterion CC37).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  enterOf,
  FakeTerminal,
  installTerminal,
  PROMPT,
  type Question,
  type RawResult,
} from "../../tests/helpers/terminal.js";

installTerminal();

const KINDS = [
  { kind: "hidden", hidden: true },
  { kind: "visible", hidden: false },
] as const;

/** The steps of § Terminal in which a question waits. */
const STEPS = ["step 2, before the prompt", "step 4, in the line", "step 6, after Enter"] as const;
type Step = (typeof STEPS)[number];

/** Starts a question and brings it to this step. */
async function reach(terminal: FakeTerminal, step: Step, hidden: boolean): Promise<Question> {
  if (step === STEPS[0]) {
    const question = terminal.ask(hidden);
    await terminal.type("early");
    await terminal.pass(50);
    expect(terminal.writes).toEqual([]);
    return question;
  }
  const question = await terminal.askAndWait(hidden);
  await terminal.type(step === STEPS[1] ? "ab" : `ab${enterOf(hidden)}`);
  await terminal.pass(50);
  expect(question.settled()).toBe(false);
  return question;
}

/** What is written by a question that ended in step 4 or 6. */
const writtenAfter = (step: Step, hidden: boolean): string =>
  step === STEPS[2] && !hidden ? PROMPT : `${PROMPT}\n`;

const cases = KINDS.flatMap(({ kind, hidden }) => STEPS.map((step) => ({ kind, hidden, step })));

/** What can happen to the input. `emit` alone gives one event; the others are what a real stream does. */
const ENDINGS: readonly { readonly how: string; readonly act: (t: FakeTerminal) => unknown }[] = [
  { how: "an `end` event", act: ({ input }) => input.emit("end") },
  { how: "an `error` event", act: ({ input }) => input.emit("error", new Error("synthetic")) },
  { how: "a `close` event", act: ({ input }) => input.emit("close") },
  { how: "the end of the stream", act: ({ input }) => input.push(null) },
  { how: "a stream destroyed with an error", act: (t) => t.input.destroy(new Error("synthetic")) },
];

describe("CC37 Enter", () => {
  it.each(KINDS)("a $kind question gives the line, and the next one works too", async (k) => {
    const { hidden } = k;
    const terminal = new FakeTerminal();
    for (const line of ["one", "two"]) {
      expect(await terminal.askWith(hidden, line, enterOf(hidden))).toBe(line);
      terminal.expectOver();
    }
    expect(terminal.interrupts).toBe(0);
  });
});

describe("CC37 the signal is aborted", () => {
  it.each(cases)(
    "$kind question, $step: null, but a line that was read stays the answer; then only null",
    async ({ hidden, step }) => {
      const terminal = new FakeTerminal();
      const question = await reach(terminal, step, hidden);
      terminal.stop();
      // Step 6 is still done: what comes now is dropped in raw mode.
      await terminal.pass(30);
      await terminal.type("late");
      expect(terminal.rawAtPiece.at(-1)).toBe(true);
      await terminal.pass(99);
      expect(question.settled(), "99 ms after the last piece").toBe(false);
      expect(await terminal.answerOf(question)).toBe(step === STEPS[2] ? "ab" : null);
      expect(terminal.written()).toBe(step === STEPS[0] ? "" : writtenAfter(step, hidden));
      expect(terminal.interrupts).toBe(0);
      terminal.expectOver();
      await terminal.expectOnlyNullFromNowOn();
    },
  );
});

describe("CC37 the input ends, fails or is closed", () => {
  for (const { how, act } of ENDINGS)
    it.each(cases)(
      `${how}, $kind question, $step: null at once, but a line that was read stays the answer; then only null`,
      async ({ hidden, step }) => {
        const terminal = new FakeTerminal();
        const question = await reach(terminal, step, hidden);
        act(terminal);
        await terminal.pass(1);
        expect(question.settled(), "without a wait for a quiet input").toBe(true);
        expect(question.answer()).toBe(step === STEPS[2] ? "ab" : null);
        // Whether a line break is written without a prompt is not settled (SPEC-QUESTION in the task file).
        if (step === STEPS[0]) expect(["", "\n"]).toContain(terminal.written());
        else expect(terminal.written()).toBe(writtenAfter(step, hidden));
        terminal.expectOver();
        await terminal.expectOnlyNullFromNowOn();
      },
    );

  it.each(ENDINGS.filter(({ how }) => how !== "the end of the stream"))(
    "$how between two questions: only null from then on",
    // A stream that is paused gives no `end` event of its own, so that case is one of step 2.
    async ({ act }) => {
      const terminal = new FakeTerminal();
      expect(await terminal.askWith(true, "ab", enterOf(true))).toBe("ab");
      act(terminal);
      await terminal.pass(1);
      await terminal.expectOnlyNullFromNowOn();
    },
  );

  it("a stop between two questions: only null from then on", async () => {
    const terminal = new FakeTerminal();
    expect(await terminal.askWith(true, "ab", enterOf(true))).toBe("ab");
    terminal.stop();
    await terminal.expectOnlyNullFromNowOn();
  });
});

const FAILURES = KINDS.flatMap(({ kind, hidden }) =>
  (["throws", "error event"] as const).map((result) => ({ kind, hidden, result })),
);

describe("CC37 setRawMode throws, or makes the input give an `error` event", () => {
  /** Makes `setRawMode(on)` fail from now on. */
  const failFor = (terminal: FakeTerminal, on: boolean, result: RawResult): void => {
    terminal.input.rawResult = (asked) => (asked === on ? result : "works");
  };

  it.each(FAILURES)(
    "$result when raw mode goes on before a $kind question: null, and no prompt",
    async ({ hidden, result }) => {
      const terminal = new FakeTerminal();
      failFor(terminal, true, result);
      const question = terminal.ask(hidden);
      await terminal.type(`ab${enterOf(hidden)}`);
      expect(await terminal.answerOf(question)).toBeNull();
      expect(terminal.written()).not.toContain(PROMPT);
      terminal.expectAtRest();
      await terminal.expectOnlyNullFromNowOn();
    },
  );

  it.each(FAILURES.filter(({ hidden }) => !hidden))(
    "$result when raw mode goes off for the prompt of a $kind question: null, and no prompt",
    async ({ hidden, result }) => {
      const terminal = new FakeTerminal();
      failFor(terminal, false, result);
      const question = terminal.ask(hidden);
      expect(await terminal.answerOf(question)).toBeNull();
      expect(terminal.written()).not.toContain(PROMPT);
      terminal.expectAtRest();
      await terminal.expectOnlyNullFromNowOn();
    },
  );

  it.each(FAILURES.filter(({ hidden }) => !hidden))(
    "$result when raw mode goes on after the line of a $kind question: the line stays the answer",
    async ({ hidden, result }) => {
      const terminal = new FakeTerminal();
      const question = await terminal.askAndWait(hidden);
      failFor(terminal, true, result);
      await terminal.type(`ab${enterOf(hidden)}`);
      expect(await terminal.answerOf(question)).toBe("ab");
      terminal.expectAtRest();
      await terminal.expectOnlyNullFromNowOn();
    },
  );

  it.each(FAILURES)(
    "$result when raw mode goes off at the end of a $kind question: the line stays the answer",
    async ({ hidden, result }) => {
      const terminal = new FakeTerminal();
      const question = await terminal.askAndWait(hidden);
      await terminal.type(`ab${enterOf(hidden)}`);
      failFor(terminal, false, result);
      expect(await terminal.answerOf(question)).toBe("ab");
      terminal.expectAtRest();
      await terminal.expectOnlyNullFromNowOn();
    },
  );

  it.each(KINDS)(
    "an input without setRawMode is not a terminal: a $kind question gives null, and no prompt",
    async ({ hidden }) => {
      const terminal = new FakeTerminal(false);
      const question = terminal.ask(hidden);
      await terminal.type(`ab${enterOf(hidden)}`);
      expect(await terminal.answerOf(question)).toBeNull();
      expect(terminal.written()).not.toContain(PROMPT);
      expect(terminal.input.readableFlowing).not.toBe(true);
    },
  );
});

describe("CC37 write throws", () => {
  it.each(KINDS)("for the prompt of a $kind question: null", async ({ hidden }) => {
    const terminal = new FakeTerminal();
    terminal.writeThrows = true;
    const question = terminal.ask(hidden);
    await terminal.pass(150);
    expect(await terminal.answerOf(question)).toBeNull();
    expect(terminal.writes[0]).toBe(PROMPT);
    terminal.expectOver();
    await terminal.expectOnlyNullFromNowOn();
  });

  it("for the line break after a stop, in a hidden and in a visible question: null", async () => {
    for (const { hidden } of KINDS) {
      const terminal = new FakeTerminal();
      const question = await reach(terminal, STEPS[1], hidden);
      terminal.writeThrows = true;
      terminal.stop();
      expect(await terminal.answerOf(question)).toBeNull();
      expect(terminal.writes).toHaveLength(2);
      terminal.expectOver();
      await terminal.expectOnlyNullFromNowOn();
    }
  });

  it("for the line break after Enter in a hidden question: it ends without a rejection, then only null", async () => {
    const terminal = new FakeTerminal();
    const question = await terminal.askAndWait(true);
    terminal.writeThrows = true;
    await terminal.type(`ab${enterOf(true)}`);
    // Whether the line stays the answer is not settled (SPEC-QUESTION in the task file).
    expect(["ab", null]).toContain(await terminal.answerOf(question));
    expect(terminal.writes).toHaveLength(2);
    terminal.expectOver();
    await terminal.expectOnlyNullFromNowOn();
  });
});
