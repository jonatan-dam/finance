// The questions of the consent command in a terminal (SPEC.md § Terminal, T078): the function behind `ask`. The
// streams are arguments, so tests need no real terminal. Nothing that is typed is ever written.

import { MAX_HIDDEN_LINE_LENGTH, QUIET_INPUT_MS } from "./limits.js";
import type { ConsentCommandIo } from "./types.js";

/** What the questions need of the process. */
export type TerminalParts = {
  /** `process.stdin`. Without `setRawMode` it is not a terminal, and every answer is null. */
  readonly input: NodeJS.ReadableStream & { readonly setRawMode?: (on: boolean) => unknown };
  /** `process.stdout`; gets the prompts and line breaks, never what is typed. */
  readonly output: Pick<NodeJS.WritableStream, "write">;
  /** Aborted at the first stop signal; ends an open question with null. */
  readonly signal: AbortSignal;
  /** Called when Ctrl+C is read as a character; `main.ts` aborts `signal` with it. */
  readonly interrupt: () => void;
};

const CTRL_C = "\u0003";
const CTRL_C_BYTE = 0x03;
const CTRL_D = "\u0004";
const BACKSPACES: readonly string[] = ["\u0008", "\u007F"];
const LINE_ENDS: readonly string[] = ["\r", "\n"];
const CONTROL = /\p{Cc}/u;

/** How a line ended, and what was left of the piece that ended it. */
type LineEnd = {
  readonly answer: string | null;
  readonly interrupted: boolean;
  readonly rest: string;
};

/** Takes the text of one piece; null while the line has not ended. */
type LineReader = (text: string) => LineEnd | null;

/** A line in normal mode: the terminal has edited it, so nothing is removed. */
function visibleLine(): LineReader {
  let line = "";
  return (text) => {
    const at = text.search(/[\r\n]/);
    if (at === -1) {
      line += text;
      return null;
    }
    return { answer: line + text.slice(0, at), interrupted: false, rest: text.slice(at + 1) };
  };
}

/** A line in raw mode, by the table of § Terminal. */
function hiddenLine(): LineReader {
  let line: string[] = []; // Code points, so that Backspace removes a whole one.
  let length = 0; // As `length` of the joined line counts.
  let tooLong = false; // Stays until the line ends; its answer is then the empty text.
  return (text) => {
    let at = 0;
    for (const char of text) {
      at += char.length;
      const end = (answer: string | null, interrupted = false): LineEnd => ({
        answer,
        interrupted,
        rest: text.slice(at),
      });
      if (LINE_ENDS.includes(char)) return end(line.join(""));
      if (BACKSPACES.includes(char)) {
        length -= line.pop()?.length ?? 0;
      } else if (char === CTRL_C) {
        return end(null, true);
      } else if (char === CTRL_D) {
        if (line.length === 0 && !tooLong) return end(null);
      } else if (!CONTROL.test(char) && !tooLong) {
        line.push(char);
        length += char.length;
        if (length > MAX_HIDDEN_LINE_LENGTH) {
          tooLong = true;
          line = [];
          length = 0;
        }
      }
    }
    return null;
  };
}

/**
 * Where a question is: `before` drops what came before the prompt (step 2), `line` reads (step 4), `after` drops
 * what is left (step 6), and `over` has resolved.
 */
type State = "before" | "line" | "after" | "over";

/** Makes the function behind `ask`. That function never rejects and is called for one question at a time. */
export function createAsk(parts: TerminalParts): ConsentCommandIo["ask"] {
  const { input, output, signal, interrupt } = parts;

  // Once the input has ended or failed, every question gives null. These listeners stay between questions.
  let gone = false;
  let onGone: (() => void) | null = null; // Tells the open question.
  const lose = (): void => {
    if (gone) return;
    gone = true;
    onGone?.();
  };
  for (const event of ["end", "error", "close"]) input.on(event, lose);

  /** Both give whether the question can go on; a failure counts as an error of the input. */
  const setRaw = (on: boolean): boolean => {
    try {
      input.setRawMode?.(on);
    } catch {
      lose();
    }
    return !gone;
  };
  const write = (text: string): boolean => {
    try {
      output.write(text);
    } catch {
      lose();
    }
    return !gone;
  };

  const question = (prompt: string, hidden: boolean, resolve: (a: string | null) => void): void => {
    let state: State = "before";
    let answer: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // ignoreBOM keeps a U+FEFF at the start of the line.
    const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
    const readLine = hidden ? hiddenLine() : visibleLine();
    // A function, because `interrupt`, `setRaw` and `write` can change the state while they run.
    const is = (expected: State): boolean => state === expected;

    /** The one end of every question: raw mode is always put off. */
    const finish = (): void => {
      if (is("over")) return;
      state = "over";
      onGone = null;
      clearTimeout(timer);
      input.off("data", onData);
      signal.removeEventListener("abort", onAbort);
      setRaw(false);
      input.pause();
      resolve(answer);
    };

    const waitForQuiet = (): void => {
      clearTimeout(timer);
      timer = setTimeout(onQuiet, QUIET_INPUT_MS);
    };

    const onQuiet = (): void => {
      if (is("after")) finish();
      // When one of the two fails, the question is over already.
      else if ((hidden || setRaw(false)) && write(prompt)) state = "line";
    };

    const endLine = (line: string | null): void => {
      if (!is("line")) return;
      state = "after";
      answer = line;
      // The terminal has shown the Enter of a visible line itself.
      if (hidden || line === null) write("\n");
      if (!hidden && !gone) setRaw(true);
      if (gone) finish();
      else waitForQuiet();
    };

    const onAbort = (): void => {
      if (is("before")) {
        state = "after";
        waitForQuiet();
      } else {
        endLine(null);
      }
    };

    const onData = (piece: Uint8Array): void => {
      if (is("line")) {
        const end = readLine(decoder.decode(piece, { stream: true }));
        if (end === null) return;
        endLine(end.answer); // Before `interrupt`, so a line that was read stays the answer.
        if (end.interrupted || end.rest.includes(CTRL_C)) interrupt();
        return;
      }
      const interrupted = piece.includes(CTRL_C_BYTE);
      if (interrupted) state = "after";
      waitForQuiet();
      if (interrupted) interrupt();
    };

    onGone = () => {
      endLine(null);
      finish();
    };
    if (!setRaw(true)) return;
    signal.addEventListener("abort", onAbort);
    input.on("data", onData);
    input.resume(); // A listener alone does not start an input that was paused.
    waitForQuiet();
  };

  return (prompt, { hidden }) =>
    new Promise((resolve) => {
      if (signal.aborted || gone || input.setRawMode === undefined) resolve(null);
      else question(prompt, hidden, resolve);
    });
}
