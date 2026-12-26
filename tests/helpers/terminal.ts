// Helpers for the tests of src/consent-command/terminal.ts (T078; src/consent-command/SPEC.md § Terminal, § Synthetic
// examples, Q1 to Q12). Test code only; nothing here is the implementation. All values are synthetic.
//
// A `FakeTerminal` is a real Node.js stream as the input, with a `setRawMode` that takes notes, an output that keeps
// what is written, and a fake clock. Each piece of input comes in a turn of its own, as from a real terminal. What is
// typed while no question reads stays in the stream until one does, as in a terminal's own buffer.
import { getEventListeners } from "node:events";
import { existsSync } from "node:fs";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import { afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/consent-command
import type { ConsentCommandIo } from "../../src/consent-command/index.js";
import { repoPath } from "./json.js";

export const TERMINAL = "src/consent-command/terminal.ts";
export const PROMPT = "P: ";
/** How long the input must be quiet before the prompt and before the end of a question (§ Config options). */
export const QUIET_MS = 100;
/** How much later than that a prompt or an answer may come in a test. */
const SLACK_MS = 50;
/** The longest hidden line that is an answer, as `length` counts (§ Config options). */
export const LONGEST = 16_384;

export const CTRL_C = "\u0003";
export const CTRL_D = "\u0004";
export const BACKSPACE = "\u007f";
/** What the Enter key gives in raw mode, and in normal mode. */
export const ENTER = "\r";
export const LINE_FEED = "\n";
export const enterOf = (hidden: boolean): string => (hidden ? ENTER : LINE_FEED);
/** Every control character: category Cc. */
export const CONTROLS: readonly string[] = Array.from({ length: 0xa0 }, (_, code) =>
  String.fromCharCode(code),
).filter((c) => /\p{Cc}/u.test(c));

/** `createAsk`, with the types of the SPEC. */
type CreateAsk = (parts: {
  readonly input: NodeJS.ReadableStream & { readonly setRawMode?: (on: boolean) => unknown };
  readonly output: Pick<NodeJS.WritableStream, "write">;
  readonly signal: AbortSignal;
  readonly interrupt: () => void;
}) => ConsentCommandIo["ask"];

let createAsk: CreateAsk | null = null;

/** Loads terminal.ts before the tests of a file, and gives every test a fake clock. */
export function installTerminal(): void {
  beforeAll(async () => {
    // terminal.ts is not part of the public API, so there is no stub of it: it is found when the tests run.
    const path = repoPath(TERMINAL);
    if (!existsSync(path)) throw new Error(`not implemented: ${TERMINAL} does not exist`);
    const file = pathToFileURL(path).href;
    ({ createAsk } = (await import(/* @vite-ignore */ file)) as { createAsk: CreateAsk });
  });
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}

/** What a call of `setRawMode` does: it works, it throws, or it makes the input give an `error` event. */
export type RawResult = "works" | "throws" | "error event";

class FakeInput extends Readable {
  /** Whether raw mode is on. */
  raw = false;
  /** The argument of every call of `setRawMode`. */
  readonly rawCalls: boolean[] = [];
  rawResult: (on: boolean) => RawResult = () => "works";
  override _read(): void {
    // Pieces come only from the test.
  }
}

export type Question = {
  readonly settled: () => boolean;
  /** The answer; fails when `ask` has rejected or the question is still open. */
  readonly answer: () => string | null;
};

/** One piece of input: a text, or its bytes. */
export type Piece = string | Uint8Array;

export class FakeTerminal {
  readonly input = new FakeInput();
  /** Every text that was given to `write`, in order. */
  readonly writes: string[] = [];
  /** Whether raw mode was on at each of these writes. */
  readonly rawAtWrite: boolean[] = [];
  /** When true, every `write` throws. */
  writeThrows = false;
  /** How many times `interrupt` was called. */
  interrupts = 0;
  /** Whether raw mode was on when each piece came. */
  readonly rawAtPiece: boolean[] = [];
  private readonly controller = new AbortController();
  private readonly askTerminal: ConsentCommandIo["ask"];
  private readonly listenersBefore: ReadonlyMap<string | symbol, number>;

  /** With `isTerminal` false, the input has no `setRawMode`. */
  constructor(isTerminal = true) {
    if (createAsk === null) throw new Error("test helper: installTerminal() was not called");
    const { input } = this;
    if (isTerminal)
      Object.assign(input, {
        setRawMode: (on: boolean): unknown => {
          input.rawCalls.push(on);
          const result = input.rawResult(on);
          if (result === "throws") throw new Error("synthetic failure of setRawMode");
          if (result === "error event") input.emit("error", new Error("synthetic failure"));
          else input.raw = on;
          return input;
        },
      });
    this.askTerminal = createAsk({
      input,
      output: {
        write: (text: string | Uint8Array, ...rest: readonly unknown[]): boolean => {
          this.writes.push(typeof text === "string" ? text : Buffer.from(text).toString());
          this.rawAtWrite.push(input.raw);
          if (this.writeThrows) throw new Error("synthetic failure of write");
          for (const f of rest) if (typeof f === "function") queueMicrotask(f as () => void);
          return true;
        },
      },
      signal: this.controller.signal,
      // As main.ts does.
      interrupt: () => {
        this.interrupts += 1;
        this.stop();
      },
    });
    this.listenersBefore = this.listeners();
  }

  /** Everything that was written, as one text. */
  written(): string {
    return this.writes.join("");
  }

  /** The first stop signal. */
  stop(): void {
    this.controller.abort();
  }

  /** Lets this much time pass, and everything happen that does not wait for time. */
  async pass(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
  }

  /** These pieces come, each directly after the one before. */
  async type(...pieces: readonly Piece[]): Promise<void> {
    for (const piece of pieces) {
      this.rawAtPiece.push(this.input.raw);
      this.input.push(typeof piece === "string" ? Buffer.from(piece) : piece);
      await this.pass(0);
    }
  }

  /** Starts a question. */
  ask(hidden: boolean, prompt: string = PROMPT): Question {
    const results: ({ readonly answer: string | null } | { readonly error: unknown })[] = [];
    this.askTerminal(prompt, { hidden }).then(
      (answer) => results.push({ answer }),
      (error: unknown) => results.push({ error }),
    );
    return {
      settled: () => results.length > 0,
      answer: () => {
        const [result] = results;
        if (result === undefined) throw new Error("the question is still open");
        if ("error" in result) throw new Error("ask has rejected", { cause: result.error });
        return result.answer;
      },
    };
  }

  /** Starts a question and waits for its prompt. */
  async askAndWait(hidden: boolean, prompt: string = PROMPT): Promise<Question> {
    const before = this.writes.length;
    const question = this.ask(hidden, prompt);
    await this.pass(QUIET_MS + SLACK_MS);
    expect(this.writes.slice(before).join(""), "the prompt, after a quiet input").toBe(prompt);
    return question;
  }

  /** Waits until a question that has nothing more to read is over, and gives its answer. */
  async answerOf(question: Question): Promise<string | null> {
    await this.pass(QUIET_MS + SLACK_MS);
    return question.answer();
  }

  /** One question from its start to its end, with these pieces directly after the prompt. */
  async askWith(hidden: boolean, ...pieces: readonly Piece[]): Promise<string | null> {
    const question = await this.askAndWait(hidden);
    await this.type(...pieces);
    return this.answerOf(question);
  }

  private listeners(): Map<string | symbol, number> {
    return new Map<string | symbol, number>([
      ...this.input.eventNames().map((name) => [name, this.input.listenerCount(name)] as const),
      ["abort of the signal", getEventListeners(this.controller.signal, "abort").length],
    ]);
  }

  /** The input is paused, and no listener is left but those that `createAsk` had added before the first question. */
  expectAtRest(): void {
    // Node.js gives nothing more from a stream that was destroyed, and does not pause it.
    expect(this.input.destroyed || this.input.isPaused(), "the input is paused").toBe(true);
    const added = [...this.listeners()].filter(
      ([name, count]) => count > (this.listenersBefore.get(name) ?? 0),
    );
    expect(added, "listeners of the question that are left").toEqual([]);
  }

  /** What holds after every question whose `setRawMode` did not fail. */
  expectOver(): void {
    expect(this.input.rawCalls.at(-1), "the last call of setRawMode").toBe(false);
    this.expectAtRest();
  }

  /** A hidden and a visible question each give null at once, write nothing and do not call `setRawMode`. */
  async expectOnlyNullFromNowOn(): Promise<void> {
    const before = [this.writes.length, this.input.rawCalls.length];
    for (const hidden of [true, false]) {
      const question = this.ask(hidden);
      await this.pass(0);
      expect(question.answer()).toBeNull();
    }
    expect([this.writes.length, this.input.rawCalls.length], "writes, mode calls").toEqual(before);
  }
}

/** The bytes of a text, cut at these places into pieces. */
export function cut(whole: Piece, ...places: readonly number[]): Uint8Array[] {
  const bytes = Buffer.from(whole);
  const starts = [0, ...new Set(places)].sort((a, b) => a - b);
  return starts
    .map((from, i) => Uint8Array.from(bytes.subarray(from, starts[i + 1])))
    .filter((piece) => piece.length > 0);
}
