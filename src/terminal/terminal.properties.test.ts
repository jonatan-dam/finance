// T149 (from T078) property tests of terminal.ts, with fake streams, a fake clock and generated input
// (src/terminal/SPEC.md § Invariants; acceptance criterion TQ8). Deterministic: fast-check with a fixed seed. Each test
// counts the kinds of input that it is about, and requires at least one of each.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BACKSPACE,
  CTRL_C,
  CTRL_D,
  cut,
  enterOf,
  FakeTerminal,
  installTerminal,
  LONGEST,
  PROMPT,
} from "../../tests/helpers/terminal.js";

installTerminal();

const RUNS = 300;
const SEED = 78_078;
/** Every run lets the fake clock pass several times, so the properties have a time limit of their own. */
const LIMIT = 120_000;

/** Counts how often each kind came. */
class Seen {
  private readonly counts: Record<string, number> = {};
  note(kind: string, isSeen = true): void {
    this.counts[kind] = (this.counts[kind] ?? 0) + (isSeen ? 1 : 0);
  }
  expectAll(): void {
    const never = Object.entries(this.counts).filter(([, count]) => count === 0);
    expect(never, "kinds that were never generated").toEqual([]);
  }
}

// ---- Generated input ----

const letter = fc.constantFrom("a", "b", "7", " ", "&", "é", "€", "😀", "\u0301", "\uFEFF");
const control = fc.constantFrom("\u0001", "\t", "\u001B", "\u0085", BACKSPACE, "\u0008", CTRL_D);
/** Text around the longest line that is an answer. */
const long = fc.integer({ min: LONGEST - 3, max: LONGEST + 3 }).map((n) => "x".repeat(n));
const enter = fc.constantFrom("\r", "\n");
const chars = fc.oneof(
  { weight: 12, arbitrary: letter },
  { weight: 5, arbitrary: control },
  { weight: 1, arbitrary: enter },
);
const text = fc
  .tuple(
    fc.array(chars, { maxLength: 8 }),
    fc.option(long, { nil: "", freq: 6 }),
    fc.array(chars, { maxLength: 8 }),
  )
  .map(([before, middle, after]) => before.join("") + middle + after.join(""));
/** Places for cuts, as parts of the whole length in thousandths. */
const places = fc.array(fc.nat({ max: 999 }), { maxLength: 6 });
const cutAt = (whole: string, parts: readonly number[]): Uint8Array[] => {
  const length = Buffer.byteLength(whole);
  return cut(whole, ...parts.map((part) => Math.floor((part * length) / 1000)));
};
/** True when a piece begins inside a character. */
const cutsCharacter = (pieces: readonly Uint8Array[]): boolean =>
  pieces.some(([first]) => first !== undefined && (first & 0xc0) === 0x80);

describe("§ Invariants of terminal.ts", { timeout: LIMIT }, () => {
  it("the answer does not depend on how the bytes are cut; a hidden one has no control character and at most 16384 characters", async () => {
    const seen = new Seen();
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        text,
        fc.constantFrom("", CTRL_C),
        places,
        async (hidden, typed, last, parts) => {
          // A visible line has no carriage return: the terminal gives it as a line feed.
          const line = hidden ? typed + last : typed.replaceAll("\r", "");
          const all = line + enterOf(hidden);
          const pieces = cutAt(all, parts);
          const whole = await new FakeTerminal().askWith(hidden, all);
          expect(await new FakeTerminal().askWith(hidden, ...pieces)).toBe(whole);
          if (hidden && whole !== null) {
            expect(whole).not.toMatch(/\p{Cc}/u);
            expect(whole.length).toBeLessThanOrEqual(LONGEST);
          }
          seen.note("a cut inside a character", cutsCharacter(pieces));
          seen.note("a hidden answer", hidden && whole !== null && whole !== "");
          seen.note("a visible answer", !hidden && whole !== "");
          seen.note("a hidden null", whole === null);
          seen.note("a hidden line of 16384 characters", hidden && whole?.length === LONGEST);
          seen.note(
            "a hidden line that is too long",
            hidden && whole === "" && typed.length > LONGEST,
          );
        },
      ),
      { numRuns: RUNS, seed: SEED },
    );
    seen.expectAll();
  });

  it("only the prompt and at most one line break are written, ask never rejects, and at the end raw mode is off and the input is paused", async () => {
    const seen = new Seen();
    const endings = ["enter", "stop", "end", "error", "close"] as const;
    const step = fc.record({
      wait: fc.nat({ max: 160 }),
      piece: fc.array(fc.oneof({ weight: 9, arbitrary: chars }, fc.constant(CTRL_C)), {
        minLength: 1,
        maxLength: 5,
      }),
    });
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.array(step, { maxLength: 5 }),
        fc.nat({ max: 160 }),
        fc.constantFrom(...endings),
        async (hidden, steps, wait, ending) => {
          const terminal = new FakeTerminal();
          const question = terminal.ask(hidden);
          for (const { wait: before, piece } of steps) {
            await terminal.pass(before);
            await terminal.type(piece.join(""));
          }
          await terminal.pass(wait);
          const wasOpen = !question.settled();
          const hadPrompt = terminal.written().startsWith(PROMPT);
          if (ending === "stop") terminal.stop();
          else if (ending === "end") terminal.input.push(null);
          else if (ending === "error") terminal.input.destroy(new Error("synthetic"));
          else if (ending === "close") terminal.input.destroy();
          else {
            // Enter once the prompt is there; a question that is over leaves it unread.
            await terminal.pass(150);
            await terminal.type(enterOf(hidden));
          }
          const answer = await terminal.answerOf(question);
          expect(terminal.written()).toMatch(/^(?:P: )?\n?$/);
          terminal.expectOver();
          expect(terminal.input.raw).toBe(false);
          for (const kind of endings) {
            seen.note(`${kind} before the prompt`, ending === kind && wasOpen && !hadPrompt);
            seen.note(`${kind} after the prompt`, ending === kind && wasOpen && hadPrompt);
          }
          seen.note("a stop with Ctrl+C", terminal.interrupts > 0);
          seen.note("an answer", answer !== null);
        },
      ),
      { numRuns: RUNS, seed: SEED },
    );
    seen.expectAll();
  });

  it("of two questions in a row, no byte that came before the second prompt is in the second answer", async () => {
    const seen = new Seen();
    // Before the second prompt come digits, line breaks and parts of characters; after it only letters.
    const early = fc.uint8Array({ minLength: 1, maxLength: 6 }).map((bytes) => {
      const from = [0x31, 0x32, 0x0a, 0x0d, 0xc3, 0xa9, 0xe2, 0x82];
      return bytes.map((byte) => from[byte % from.length] ?? 0x31);
    });
    const earlyPieces = fc.array(fc.record({ wait: fc.nat({ max: 99 }), piece: early }), {
      maxLength: 4,
    });
    const answerText = fc.array(fc.constantFrom("a", "b", "é", "€", "😀"), { maxLength: 6 });
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.boolean(),
        earlyPieces,
        earlyPieces,
        answerText,
        places,
        async (firstHidden, secondHidden, afterFirst, beforeSecond, expected, parts) => {
          const terminal = new FakeTerminal();
          const first = await terminal.askAndWait(firstHidden);
          await terminal.type(`first${enterOf(firstHidden)}`);
          for (const { wait, piece } of afterFirst) {
            await terminal.pass(wait);
            await terminal.type(piece);
          }
          expect(await terminal.answerOf(first)).toBe("first");
          // Typed between the questions, and during the second one before its prompt.
          for (const { piece } of beforeSecond.slice(0, 1)) await terminal.type(piece);
          const second = terminal.ask(secondHidden);
          for (const { wait, piece } of beforeSecond.slice(1)) {
            await terminal.pass(wait);
            await terminal.type(piece);
          }
          const before = terminal.written();
          await terminal.pass(150);
          expect(terminal.written()).toBe(before + PROMPT);
          const line = expected.join("");
          await terminal.type(...cutAt(line + enterOf(secondHidden), parts));
          expect(await terminal.answerOf(second)).toBe(line);
          terminal.expectOver();
          seen.note("a hidden second question", secondHidden);
          seen.note("a visible second question", !secondHidden);
          seen.note("input after the first line", afterFirst.length > 0);
          seen.note("input between the questions", beforeSecond.length > 0);
          seen.note("input before the second prompt", beforeSecond.length > 1);
        },
      ),
      { numRuns: RUNS, seed: SEED },
    );
    seen.expectAll();
  });
});
