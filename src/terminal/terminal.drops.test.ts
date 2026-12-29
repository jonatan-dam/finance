// T149 (from T078) what terminal.ts drops before the prompt and after the answer, with fake streams and a fake clock
// (src/terminal/SPEC.md § Terminal, steps 2 and 6; acceptance criterion TQ6; examples Q8 to Q10).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CTRL_C,
  cut,
  ENTER,
  enterOf,
  FakeTerminal,
  installTerminal,
  LINE_FEED,
  PROMPT,
} from "../../tests/helpers/terminal.js";

installTerminal();

const KINDS = [
  { kind: "hidden", hidden: true },
  { kind: "visible", hidden: false },
] as const;
/** What a question that ends with Enter writes. */
const writtenBy = (hidden: boolean): string => (hidden ? `${PROMPT}\n` : PROMPT);

describe("TQ6 the examples", () => {
  it("Q8 the other lines of a paste, in the same piece and in the next one, do not answer the next question", async () => {
    const terminal = new FakeTerminal();
    expect(await terminal.askWith(true, `one${ENTER}two`, `${ENTER}three`)).toBe("one");
    const second = await terminal.askAndWait(false);
    await terminal.pass(200);
    expect(second.settled()).toBe(false);
    await terminal.type(`2${LINE_FEED}`);
    expect(await terminal.answerOf(second)).toBe("2");
    expect(terminal.written()).toBe(`${PROMPT}\n${PROMPT}`);
    terminal.expectOver();
  });

  it("Q9 a line that was typed before the question does not answer it", async () => {
    const terminal = new FakeTerminal();
    await terminal.type(`y${LINE_FEED}`);
    expect(await terminal.askWith(false, `n${LINE_FEED}`)).toBe("n");
    expect(terminal.written()).toBe(PROMPT);
    terminal.expectOver();
  });

  it("Q10 the second line of a paste for a visible question does not answer the next one", async () => {
    const terminal = new FakeTerminal();
    expect(await terminal.askWith(false, `1${LINE_FEED}`, `2${LINE_FEED}`)).toBe("1");
    expect(await terminal.askWith(false, `s${LINE_FEED}`)).toBe("s");
    expect(terminal.written()).toBe(PROMPT + PROMPT);
    terminal.expectOver();
  });
});

describe("TQ6 before the prompt", () => {
  it.each(KINDS)(
    "the prompt of a $kind question comes when the input has been quiet for 100 ms, not at 99 ms",
    async ({ hidden }) => {
      const terminal = new FakeTerminal();
      terminal.ask(hidden);
      await terminal.pass(99);
      expect(terminal.writes).toEqual([]);
      await terminal.pass(51);
      expect(terminal.written()).toBe(PROMPT);
    },
  );

  it.each(KINDS)(
    "each piece that comes less than 100 ms after the one before is dropped in raw mode, and moves the prompt of a $kind question",
    async ({ hidden }) => {
      const terminal = new FakeTerminal();
      await terminal.type("before the question");
      const question = terminal.ask(hidden);
      for (const piece of [`y${enterOf(hidden)}`, "half a li", `ne${enterOf(hidden)}`, "é"]) {
        await terminal.pass(99);
        expect(terminal.writes).toEqual([]);
        await terminal.type(piece);
      }
      // The first piece came before the question, when nothing reads.
      expect(terminal.rawAtPiece).toEqual([false, true, true, true, true]);
      await terminal.pass(99);
      expect(terminal.writes).toEqual([]);
      await terminal.pass(51);
      expect(terminal.written()).toBe(PROMPT);
      await terminal.type(`n${enterOf(hidden)}`);
      expect(await terminal.answerOf(question)).toBe("n");
      expect(terminal.written()).toBe(writtenBy(hidden));
      terminal.expectOver();
    },
  );

  it.each(KINDS)(
    "a first byte of a character that was dropped is not joined with what a $kind question reads",
    async ({ hidden }) => {
      const [first, second] = cut("é", 1);
      const terminal = new FakeTerminal();
      const question = terminal.ask(hidden);
      await terminal.type(first ?? "");
      await terminal.pass(150);
      expect(terminal.written()).toBe(PROMPT);
      await terminal.type(second ?? "", `x${enterOf(hidden)}`);
      expect(await terminal.answerOf(question)).toBe("\uFFFDx");
    },
  );

  it.each(KINDS)(
    "Ctrl+C before the prompt of a $kind question calls interrupt: null, nothing is written, and the rest is dropped too",
    async ({ hidden }) => {
      const terminal = new FakeTerminal();
      const question = terminal.ask(hidden);
      await terminal.pass(50);
      await terminal.type(`ab${CTRL_C}cd`);
      expect(terminal.interrupts).toBe(1);
      await terminal.pass(99);
      expect(question.settled()).toBe(false);
      await terminal.type("ef");
      expect(terminal.rawAtPiece).toEqual([true, true]);
      expect(await terminal.answerOf(question)).toBeNull();
      expect(terminal.writes).toEqual([]);
      terminal.expectOver();
      await terminal.expectOnlyNullFromNowOn();
    },
  );
});

describe("TQ6 after the answer", () => {
  it.each(KINDS)(
    "each piece that comes less than 100 ms after the one before is dropped in raw mode, and a $kind question is over 100 ms after the last one",
    async ({ hidden }) => {
      const terminal = new FakeTerminal();
      const question = await terminal.askAndWait(hidden);
      await terminal.type(`one${enterOf(hidden)}two`);
      for (const piece of [`${enterOf(hidden)}three`, enterOf(hidden), "four"]) {
        await terminal.pass(99);
        expect(question.settled()).toBe(false);
        await terminal.type(piece);
      }
      expect(terminal.rawAtPiece).toEqual([hidden, true, true, true]);
      await terminal.pass(99);
      expect(question.settled()).toBe(false);
      expect(terminal.input.raw).toBe(true);
      expect(await terminal.answerOf(question)).toBe("one");
      expect(terminal.written()).toBe(writtenBy(hidden));
      terminal.expectOver();

      expect(await terminal.askWith(hidden, `next${enterOf(hidden)}`)).toBe("next");
      expect(terminal.written()).toBe(writtenBy(hidden).repeat(2));
    },
  );

  it.each(KINDS)(
    "Ctrl+C after Enter, in the same piece or in a later one, calls interrupt, and the line stays the answer of a $kind question",
    async ({ hidden }) => {
      for (const pieces of [
        [`ab${enterOf(hidden)}c${CTRL_C}`],
        [`ab${enterOf(hidden)}`, `c${CTRL_C}`],
      ]) {
        const terminal = new FakeTerminal();
        expect(await terminal.askWith(hidden, ...pieces)).toBe("ab");
        expect(terminal.interrupts).toBe(1);
        expect(terminal.written()).toBe(writtenBy(hidden));
        terminal.expectOver();
        await terminal.expectOnlyNullFromNowOn();
      }
    },
  );
});
