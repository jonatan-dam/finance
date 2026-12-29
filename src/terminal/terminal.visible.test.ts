// T149 (from T078) visible questions of terminal.ts, with fake streams and a fake clock (src/terminal/SPEC.md § Terminal;
// acceptance criterion TQ7; examples Q7 and Q11), and the types of terminal.ts.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BACKSPACE,
  CONTROLS,
  cut,
  FakeTerminal,
  installTerminal,
  LINE_FEED,
  type Piece,
  PROMPT,
} from "../../tests/helpers/terminal.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";

installTerminal();

/** Asks one visible question in a new terminal that ends with Enter: only the prompt is written. */
async function visible(...pieces: readonly Piece[]): Promise<string | null> {
  const terminal = new FakeTerminal();
  const answer = await terminal.askWith(false, ...pieces);
  expect(terminal.written()).toBe(PROMPT);
  expect(terminal.interrupts).toBe(0);
  terminal.expectOver();
  return answer;
}

describe("TQ7 a visible question", () => {
  it("Q7 the line before a line feed is the answer, and no line break is written", async () => {
    expect(await visible(`1${LINE_FEED}`)).toBe("1");
  });

  it("Enter alone gives the empty text", async () => {
    expect(await visible(LINE_FEED)).toBe("");
  });

  it("the prompt is written after raw mode went off, and raw mode stays off until Enter; before a hidden prompt it stays on", async () => {
    for (const hidden of [false, true]) {
      const terminal = new FakeTerminal();
      const question = terminal.ask(hidden);
      await terminal.pass(50);
      expect(terminal.input.raw, "raw mode before the prompt").toBe(true);
      expect(terminal.writes).toEqual([]);
      await terminal.pass(100);
      expect(terminal.written()).toBe(PROMPT);
      expect(terminal.rawAtWrite).not.toContain(!hidden);
      await terminal.type("a", "b", "\n");
      expect(terminal.rawAtPiece).toEqual([hidden, hidden, hidden]);
      expect(await terminal.answerOf(question)).toBe("ab");
    }
  });

  it("a prompt of several lines and characters of several bytes is written as it is", async () => {
    const prompt = "1. CARD …1111\n2. SPAREKONTO Æ …2222\na number links, s skips: ";
    for (const hidden of [false, true]) {
      const terminal = new FakeTerminal();
      await terminal.askAndWait(hidden, prompt);
      expect(terminal.written()).toBe(prompt);
    }
  });

  it("a line in several pieces is joined, wherever a piece ends, also inside a character", async () => {
    const line = "yé€😀s";
    const typed = line + LINE_FEED;
    const length = Buffer.byteLength(typed);
    expect(length).toBe(12);
    for (let place = 1; place < length; place += 1)
      expect(await visible(...cut(typed, place)), `cut at byte ${String(place)}`).toBe(line);
    expect(await visible(...cut(typed, ...Array.from({ length }, (_, i) => i)))).toBe(line);
  });

  it("control characters stay in the line, so a line that holds only one is not empty", async () => {
    // The terminal gives a carriage return as a line feed in normal mode, so it is left out.
    const kept = CONTROLS.filter((c) => c !== "\n" && c !== "\r");
    expect(kept).toHaveLength(63);
    for (const c of kept) expect(await visible(c + LINE_FEED), JSON.stringify(c)).toBe(c);
    expect(await visible(`ab${BACKSPACE}\u001B[A \t${LINE_FEED}`)).toBe("ab\u007F\u001B[A \t");
  });

  it("Q11 a stop in the middle of a line gives null, and a line break is written", async () => {
    const terminal = new FakeTerminal();
    const question = await terminal.askAndWait(false);
    await terminal.type("ab");
    terminal.stop();
    expect(await terminal.answerOf(question)).toBeNull();
    expect(terminal.written()).toBe(`${PROMPT}\n`);
    expect(terminal.interrupts).toBe(0);
    terminal.expectOver();
  });
});

describe("§ Terminal, the types", () => {
  it("TerminalParts and createAsk have the SPEC's types (type checker)", {
    timeout: 60_000,
  }, () => {
    const source = `
import type { ConsentCommandIo } from "../consent-command/index.js";
import { createAsk, type TerminalParts } from "./index.js";
type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Expected = {
  readonly input: NodeJS.ReadableStream & { readonly setRawMode?: (on: boolean) => unknown };
  readonly output: Pick<NodeJS.WritableStream, "write">;
  readonly signal: AbortSignal;
  readonly interrupt: () => void;
};
export const parts: Same<TerminalParts, Expected> = true;
export const create: Same<typeof createAsk, (parts: TerminalParts) => ConsentCommandIo["ask"]> = true;
`;
    expect(typeErrors("src/terminal/terminal-types.virtual.ts", source)).toEqual([]);
  });
});
