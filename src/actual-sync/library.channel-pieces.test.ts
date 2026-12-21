// T062 Message channel over pipes: a long line in pieces of one byte, and byte order marks (src/actual-sync/SPEC.md
// § The client › Library process, "Message channel"; acceptance criteria M6 and M7). For M6, and for the pieces of
// M7 that must begin at an exact byte, `spawn` gives a process in memory: a real pipe joins small pieces. The other
// tests of M7 use a real process, the raw stand-in of tests/helpers/library-raw.ts.
import { type ChildProcess, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough, Readable } from "node:stream";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  exists,
  expectOnlyLock,
  failure,
  installLibraryCleanup,
  libraryStarter,
  success,
  until,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  entriesWith,
  MAX_LENGTH,
  openRaw,
  rightAnswer,
  runScript,
  sendCut,
} from "../../tests/helpers/library-channel.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makePlace, PATIENCE_MS } from "../../tests/helpers/work-folder.js";

// The real `spawn`, unless a test replaces it for one call.
vi.mock("node:child_process", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:child_process")>();
  return { ...real, spawn: vi.fn(real.spawn) };
});

installLibraryCleanup();
afterEach(() => {
  vi.mocked(spawn).mockClear();
});

// ---- A process in memory ----

type InMemory = {
  /** What `onMessage` has got. */
  readonly messages: readonly unknown[];
  /** Gives the app this piece, exactly as it is. */
  readonly give: (piece: Buffer) => void;
  /** Lets the app read what it has been given. */
  readonly letRead: () => Promise<void>;
};

/** Starts a library process whose process and pipes are in memory. */
async function startInMemory(): Promise<InMemory> {
  const answers = new Readable({ read: () => undefined });
  const child = Object.assign(new EventEmitter(), {
    pid: 2 ** 30, // no process has it
    stdin: new PassThrough(),
    stdio: [null, null, null, answers],
    kill: () => {
      setImmediate(() => child.emit("exit", null, "SIGKILL"));
      return true;
    },
    unref: () => undefined,
  });
  vi.mocked(spawn).mockImplementationOnce(() => child as unknown as ChildProcess);
  const messages: unknown[] = [];
  const start = libraryStarter({ entry: "/invented/main.ts", readable: ["/invented"] });
  const before = vi.mocked(spawn).mock.calls.length;
  start("/invented/work", (message) => messages.push(message));
  expect(vi.mocked(spawn)).toHaveBeenCalledTimes(before + 1);
  const letRead = () =>
    new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  await letRead(); // the pipe starts to flow
  return {
    messages,
    give: (piece) => {
      if (!answers.destroyed) answers.push(piece);
    },
    letRead,
  };
}

// ---- M6 ----

setFlagsFromString("--expose-gc");
const collectGarbage = runInNewContext("gc") as () => void;

const memory = (): number => {
  const { heapUsed, arrayBuffers } = process.memoryUsage();
  return heapUsed + arrayBuffers;
};

const MAX_GROWTH = 128 * 1024 * 1024;

describe("M6 a line in pieces of one byte each", () => {
  /** The right answer to call 2 as a line of `length` ASCII characters, without its line feed. */
  function asciiAnswer(length: number): { readonly line: Buffer; readonly text: string } {
    const room = length - rightAnswer(2, "").length;
    const text = "synthetic-id-0123456789 ".repeat(Math.ceil(room / 24)).slice(0, room);
    const line = Buffer.from(rightAnswer(2, text));
    expect(line.length).toBe(length); // so every character is one byte
    return { line, text };
  }

  /** Gives every byte as a piece of its own. Throws as soon as the memory in use has grown by more than the limit. */
  async function giveByteByByte({ give, letRead }: InMemory, line: Buffer): Promise<void> {
    collectGarbage();
    const before = memory();
    for (let at = 0; at < line.length; at += 1) {
      give(Buffer.from([line[at] ?? 0]));
      if (at % 16_384 !== 0 && at !== line.length - 1) continue;
      await letRead();
      if (memory() - before <= MAX_GROWTH) continue;
      collectGarbage(); // garbage that nobody has collected yet is not in use
      const growth = memory() - before;
      if (growth > MAX_GROWTH)
        throw new Error(
          `the memory in use grew by ${String(growth)} bytes in ${String(at)} pieces`,
        );
    }
  }

  it(
    "a right answer of exactly MAX_MESSAGE_LENGTH takes at most 128 MB more memory, and onMessage gets it once, unchanged",
    async () => {
      const process = await startInMemory();
      const { line, text } = asciiAnswer(MAX_LENGTH);
      await giveByteByByte(process, line);
      expect(process.messages).toHaveLength(0);
      process.give(Buffer.from("\n"));
      await process.letRead();
      expect(process.messages).toHaveLength(1);
      // Compared as one text: a difference would be too long to print.
      const same = JSON.stringify(process.messages[0]) === rightAnswer(2, text);
      expect(same, "the same answer").toBe(true);
    },
    2 * PATIENCE_MS,
  );

  it(
    "with one more character in the line, onMessage gets undefined once",
    async () => {
      const process = await startInMemory();
      await giveByteByByte(process, asciiAnswer(MAX_LENGTH + 1).line);
      process.give(Buffer.from("\n"));
      await process.letRead();
      expect(process.messages.length).toBe(1);
      expect(process.messages[0] === undefined, "undefined").toBe(true);
    },
    2 * PATIENCE_MS,
  );
});

// ---- M7 ----

const MARK = "\uFEFF";
const MARK_BYTES = [0xef, 0xbb, 0xbf];

describe("M7 a right answer after a byte order mark is broken", () => {
  const CUTS: readonly { readonly how: string; readonly places: readonly number[] }[] = [
    { how: "whole, in one piece with the answer", places: [] },
    { how: "whole, in a piece of its own", places: [3] },
    { how: "cut after its first byte", places: [1] },
    { how: "cut after its second byte", places: [2] },
    { how: "in three pieces", places: [1, 2, 3] },
  ];

  for (const { how, places } of CUTS)
    it(
      `the mark ${how}: invalid-response during a call, and the process is ended`,
      async () => {
        const place = makePlace();
        const { client, pid } = await openRaw(place);
        const bytes = Buffer.from(`${MARK}${rightAnswer(2, "r1")}\n`);
        expect([...bytes.subarray(0, 3)]).toEqual(MARK_BYTES);
        expect(await runScript(client, sendCut(bytes, places))).toStrictEqual(
          failure("invalid-response"),
        );
        await until("the process is gone", () => !exists(pid));
        expect(await client.close()).toStrictEqual(success(null));
        expectOnlyLock(place);
      },
      PATIENCE_MS,
    );

  it("with pieces that begin at exactly these bytes, onMessage gets undefined once", async () => {
    const bytes = Buffer.from(`${MARK}${rightAnswer(2, "r1")}\n`);
    for (const { how, places } of CUTS) {
      const process = await startInMemory();
      const ends = [...places, bytes.length];
      for (const [i, end] of ends.entries()) process.give(bytes.subarray(ends[i - 1] ?? 0, end));
      await process.letRead();
      expect(process.messages, how).toStrictEqual([undefined]);
    }
  });
});

describe("M7 the character U+FEFF inside a text of a right answer arrives unchanged", () => {
  const TEXTS: readonly { readonly where: string; readonly text: string }[] = [
    { where: "as the first character of the text", text: `${MARK}r1` },
    { where: "in the middle and at the end", text: `r${MARK}1${MARK}` },
    { where: "as the only character, and twice", text: `${MARK}${MARK}` },
  ];

  for (const { where, text } of TEXTS)
    it(
      `${where}, also at the start of a piece`,
      async () => {
        const line = Buffer.from(`${rightAnswer(2, text)}\n`);
        const first = line.indexOf(Buffer.from(MARK_BYTES));
        const last = line.lastIndexOf(Buffer.from(MARK_BYTES));
        expect(first).toBeGreaterThan(0);
        for (const places of [[], [first], [first, last], [first + 1, last + 2]]) {
          const { client } = await openRaw(makePlace());
          expect(await runScript(client, sendCut(line, places))).toStrictEqual(
            success(entriesWith(text)),
          );
        }
        // The same with pieces that begin at exactly the first byte of a mark.
        const process = await startInMemory();
        process.give(line.subarray(0, first));
        process.give(line.subarray(first));
        await process.letRead();
        expect(process.messages).toStrictEqual([JSON.parse(rightAnswer(2, text))]);
      },
      PATIENCE_MS,
    );
});
