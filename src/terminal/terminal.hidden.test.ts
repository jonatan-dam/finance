// T149 (from T078) hidden questions of terminal.ts, with fake streams and a fake clock (src/terminal/SPEC.md § Terminal;
// acceptance criterion TQ4; examples Q1 to Q6 and Q12).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BACKSPACE,
  CONTROLS,
  CTRL_C,
  CTRL_D,
  cut,
  ENTER,
  FakeTerminal,
  installTerminal,
  LINE_FEED,
  LONGEST,
  type Piece,
  PROMPT,
} from "../../tests/helpers/terminal.js";

installTerminal();

/** Asks one hidden question in a new terminal, and checks what is written and what is left behind. */
async function hidden(
  ...pieces: readonly Piece[]
): Promise<{ readonly answer: string | null; readonly interrupts: number }> {
  const terminal = new FakeTerminal();
  const answer = await terminal.askWith(true, ...pieces);
  expect(terminal.written()).toBe(`${PROMPT}\n`);
  expect(terminal.rawAtPiece, "raw mode is on for every piece").not.toContain(false);
  terminal.expectOver();
  return { answer, interrupts: terminal.interrupts };
}
const answered = (answer: string | null) => ({ answer, interrupts: 0 });
const INTERRUPTED = { answer: null, interrupts: 1 };

describe("TQ4 the examples of a hidden question: only the prompt and one line break are written", () => {
  it("Q1 a line in two pieces is one answer", async () => {
    expect(await hidden("https://app.exa", `mple/x${ENTER}`)).toEqual(
      answered("https://app.example/x"),
    );
  });

  it("Q2 Backspace removes one character each time", async () => {
    expect(await hidden(`abé${BACKSPACE}${BACKSPACE}c${ENTER}`)).toEqual(answered("ac"));
  });

  it("Q3 a character whose bytes come in two pieces is read whole", async () => {
    const [first, second] = cut("é", 1);
    expect(await hidden(first ?? "", second ?? "", ENTER)).toEqual(answered("é"));
  });

  it("Q4 Ctrl+C gives null and calls interrupt once", async () => {
    expect(await hidden(`ab${CTRL_C}`)).toEqual(INTERRUPTED);
  });

  it("Q5 Ctrl+D is ignored after a character, and gives null without interrupt in an empty line", async () => {
    expect(await hidden("a", CTRL_D, BACKSPACE, CTRL_D)).toEqual(answered(null));
  });

  it("Q6 a line of 16385 characters gives the empty text", async () => {
    expect(await hidden("x".repeat(16_385), ENTER)).toEqual(answered(""));
  });

  it("Q12 Enter alone gives the empty text", async () => {
    expect(await hidden(ENTER)).toEqual(answered(""));
  });
});

/** Every row of the table in § A hidden line: what is typed, and the answer. Ctrl+C also calls interrupt. */
const ROWS: readonly {
  readonly row: string;
  readonly typed: string;
  readonly answer: string | null;
}[] = [
  { row: "a carriage return ends the line", typed: "ab\r", answer: "ab" },
  { row: "a line feed ends the line", typed: "ab\n", answer: "ab" },
  { row: "only the line before a carriage return with a line feed", typed: "ab\r\n", answer: "ab" },
  { row: "Backspace as U+0008", typed: "abc\u0008d\r", answer: "abd" },
  { row: "Backspace as U+007F", typed: "abc\u007Fd\r", answer: "abd" },
  { row: "Backspace takes a whole code point", typed: "a😀\u007Fb\r", answer: "ab" },
  { row: "Backspace takes one code point only", typed: "ae\u0301\u007F\r", answer: "ae" },
  { row: "Backspace in an empty line does nothing", typed: "\u007F\u0008ab\r", answer: "ab" },
  { row: "Ctrl+C in an empty line", typed: "\u0003", answer: null },
  { row: "Ctrl+C after text, with more behind it", typed: "ab\u0003cd\r", answer: null },
  { row: "Ctrl+D in an empty line, with more behind it", typed: "\u0004ab\r", answer: null },
  { row: "Ctrl+D after text is ignored", typed: "a\u0004b\r", answer: "ab" },
  { row: "an arrow key loses only its control character", typed: "a\u001B[Ab\r", answer: "a[Ab" },
  {
    row: "so do the marks around a paste",
    typed: "\u001B[200~ab\u001B[201~\r",
    answer: "[200~ab[201~",
  },
  { row: "characters of two to four bytes", typed: "é€😀\r", answer: "é€😀" },
  {
    row: "characters that are not of category Cc stay",
    typed: "\uFEFF a\u00A0\u200B\u2028 \r",
    answer: "\uFEFF a\u00A0\u200B\u2028 ",
  },
];

describe("TQ4 each row of the table, whole and with a piece that ends at any place, also inside a character", () => {
  it.each(ROWS)("$row", async ({ typed, answer }) => {
    const expected = { answer, interrupts: typed.includes(CTRL_C) ? 1 : 0 };
    const length = Buffer.byteLength(typed);
    expect(await hidden(typed), "whole").toEqual(expected);
    for (let place = 1; place < length; place += 1)
      expect(await hidden(...cut(typed, place)), `cut at byte ${String(place)}`).toEqual(expected);
    const everywhere = Array.from({ length }, (_, i) => i);
    expect(await hidden(...cut(typed, ...everywhere)), "byte by byte").toEqual(expected);
  });

  it("every other control character of category Cc is dropped, the character alone", async () => {
    const special = ["\u0003", "\u0004", "\u0008", "\u007F", "\n", "\r"];
    const dropped = CONTROLS.filter((c) => !special.includes(c));
    expect(dropped).toHaveLength(65 - special.length);
    for (const c of dropped)
      expect(await hidden(`${c}a${c}b${c}\r`), JSON.stringify(c)).toEqual(answered("ab"));
  });

  it("bytes that are not valid UTF-8 become U+FFFD, also when the line ends inside a character", async () => {
    expect(await hidden(Uint8Array.of(0x61, 0xff, 0x62, 0x0d))).toEqual(answered("a\uFFFDb"));
    expect(await hidden(Uint8Array.of(0x61, 0xc3, 0x0d))).toEqual(answered("a\uFFFD"));
    expect(await hidden(Uint8Array.of(0x61, 0xc3), Uint8Array.of(0x0d))).toEqual(
      answered("a\uFFFD"),
    );
  });
});

describe("TQ4 the longest line", () => {
  const FULL = "x".repeat(LONGEST);

  it("a line of 16384 characters is given unchanged, in one piece and in pieces of 4095 bytes", async () => {
    const text = `${"0123456789abcdef".repeat(1_023)}ends exactly now`;
    expect(text).toHaveLength(16_384);
    expect(await hidden(text, ENTER)).toEqual(answered(text));
    expect(await hidden(...cut(text + ENTER, 4_095, 8_190, 12_285, 16_380))).toEqual(
      answered(text),
    );
  });

  it("the length counts UTF-16 units: a last character of two units makes 16384 or 16385", async () => {
    const fits = `${"x".repeat(LONGEST - 2)}😀`;
    expect(await hidden(fits, ENTER)).toEqual(answered(fits));
    expect(await hidden(`${"x".repeat(LONGEST - 1)}😀`, ENTER)).toEqual(answered(""));
  });

  it("only what is in the line counts: a control character, or one that Backspace removed, does not", async () => {
    expect(await hidden(FULL, "\u0001\u001B", ENTER)).toEqual(answered(FULL));
    expect(await hidden(FULL, `${BACKSPACE}y`, ENTER)).toEqual(answered(`${FULL.slice(1)}y`));
  });

  it("a longer line gives the empty text whatever follows before Enter: Backspace, more text or Ctrl+D", async () => {
    expect(await hidden(FULL, "x", BACKSPACE, ENTER)).toEqual(answered(""));
    expect(await hidden(FULL, "x", BACKSPACE.repeat(LONGEST + 1), "abc", ENTER)).toEqual(
      answered(""),
    );
    expect(await hidden(FULL, "x", CTRL_D, "abc", ENTER)).toEqual(answered(""));
    expect(await hidden(FULL, FULL, "abc", LINE_FEED)).toEqual(answered(""));
  });

  it("Ctrl+C still ends a longer line with null", async () => {
    expect(await hidden(FULL, "x", CTRL_C)).toEqual(INTERRUPTED);
  });
});
