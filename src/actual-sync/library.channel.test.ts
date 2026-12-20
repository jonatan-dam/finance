// T056 Message channel over pipes: what the process has open, and answers that arrive unchanged
// (src/actual-sync/SPEC.md § The client › Library process, "Message channel"; acceptance criteria M1 and M3, and
// the invariant about any bytes in any pieces). Real processes: the stand-in with `serveLibrary`, and the raw
// one of tests/helpers/library-raw.ts, which sends exactly the bytes that a test asks for. Unless a test is
// about the time limit, the limit is much longer than the test may take.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  appMaxLength,
  exists,
  expectOnlyLock,
  failure,
  installLibraryCleanup,
  libraryStarter,
  openReal,
  rawProgram,
  received,
  reportOf,
  success,
  until,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  answerTo,
  close,
  entriesWith,
  MAX_LENGTH,
  ODD_TEXT,
  openFiles,
  openRaw,
  repeat,
  rightAnswer,
  runScript,
  send,
  sendCut,
  sendInPieces,
} from "../../tests/helpers/library-channel.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type RawAction, rawScript } from "../../tests/helpers/library-raw.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed (fc.configureGlobal)
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makePlace, PATIENCE_MS } from "../../tests/helpers/work-folder.js";

installLibraryCleanup();

describe("M1 what the process has open", () => {
  it(
    "process.send is undefined, and only descriptors 0 and 3 are sockets or pipes to the app",
    async () => {
      const before = openFiles(process.pid);
      const client = await openReal(makePlace());
      const { pid, send: typeOfSend } = await reportOf(client);
      expect(typeOfSend).toBe("undefined");
      // Both ends of a pipe have the same name. The ends of a socket do not, so every socket counts. A pipe that
      // only the process itself has is Node.js's own. What the app had open under the same number before it
      // started the process can come from the program that started the app, such as a CI runner, and is not
      // counted. Descriptors 0 to 3 are set by the app, so they always count.
      const ofApp = new Set(openFiles(process.pid).values());
      const toApp = [...openFiles(pid)].filter(
        ([fd, what]) =>
          (fd <= 3 || before.get(fd) !== what) &&
          (what.startsWith("socket:") || (what.startsWith("pipe:") && ofApp.has(what))),
      );
      expect(toApp.map(([fd]) => fd).sort()).toEqual([0, 3]);
    },
    PATIENCE_MS,
  );

  it("MAX_MESSAGE_LENGTH is 16777216", () => {
    expect(appMaxLength()).toBe(MAX_LENGTH);
  });
});

describe("M3 an answer arrives unchanged", () => {
  for (const size of [1, 2, 3, 5, 64])
    it(
      `in pieces of ${String(size)} bytes, also when a piece ends inside a character`,
      async () => {
        const { client } = await openRaw(makePlace());
        const line = `${rightAnswer(2, ODD_TEXT)}\n`;
        expect(await runScript(client, sendInPieces(line, size))).toStrictEqual(
          success(entriesWith(ODD_TEXT)),
        );
      },
      PATIENCE_MS,
    );

  it(
    "from serveLibrary, with line feeds, quotes, U+2028 and characters outside the basic plane, and so does a message to it",
    async () => {
      const place = makePlace();
      const long = ODD_TEXT.repeat(20_000); // many times what a pipe holds
      const entries = entriesWith(long);
      const creates = [
        { importedId: ODD_TEXT, date: "2026-03-10", amount: m(-12_000), payeeName: long },
      ].map((create) => ({ ...create, cleared: true }));
      const client = await openReal(place, { entries: { [ODD_TEXT]: entries } });
      expect(await client.entries(ODD_TEXT)).toStrictEqual(success(entries));
      expect(await client.create(ODD_TEXT, creates)).toStrictEqual(success(null));
      expect(received(place).at(-1)).toStrictEqual({ call: "create", args: [ODD_TEXT, creates] });
    },
    PATIENCE_MS,
  );

  it(
    "a message from the app has no maximum length",
    async () => {
      const place = makePlace();
      const client = await openReal(place, { entries: { "act-001": [] } });
      const payeeName = "å".repeat(MAX_LENGTH + 1);
      const create = { importedId: "r1", date: "2026-03-10", amount: m(-12_000), cleared: true };
      expect(await client.create("act-001", [{ ...create, payeeName }])).toStrictEqual(
        success(null),
      );
      const [, creates] = received(place).at(-1)?.args ?? [];
      const [got] = creates as { payeeName: string }[];
      expect(got?.payeeName === payeeName, "the same text").toBe(true); // too long to print
    },
    PATIENCE_MS,
  );
});

describe("M3 the maximum length", () => {
  /**
   * The right answer to call 2 as a line of `length` UTF-16 code units. It has many more bytes than that and
   * fewer characters, so that only a count of code units gives the right limit.
   */
  function longAnswer(length: number): { text: string; actions: readonly RawAction[] } {
    const [head = "", tail = ""] = rightAnswer(2, "@").split("@");
    const room = length - head.length - tail.length;
    const pairs = Math.floor(room / 4);
    const singles = room - 2 * pairs;
    const text = "\u{1D11E}".repeat(pairs) + "å".repeat(singles);
    expect(head.length + text.length + tail.length).toBe(length);
    const actions = [
      send(head),
      repeat("\u{1D11E}", pairs),
      repeat("å", singles),
      send(`${tail}\n`),
    ];
    return { text, actions };
  }

  it(
    "an answer of exactly MAX_MESSAGE_LENGTH is used",
    async () => {
      const { client } = await openRaw(makePlace());
      const { text, actions } = longAnswer(MAX_LENGTH);
      const result = await runScript(client, ...actions);
      expect(result.ok).toBe(true);
      // Too long to print when it differs.
      expect(result.ok && result.value[0]?.importedId === text, "the same text").toBe(true);
    },
    PATIENCE_MS,
  );

  it(
    "an answer that is one longer is broken",
    async () => {
      const { client, pid } = await openRaw(makePlace());
      const result = await runScript(client, ...longAnswer(MAX_LENGTH + 1).actions);
      expect(result.ok ? "used" : result.error).toBe("invalid-response");
      await until("the process is gone", () => !exists(pid));
    },
    PATIENCE_MS,
  );
});

describe("M3 the line feed ends a message", () => {
  it(
    "a right answer without its line feed gives timeout at the limit",
    async () => {
      const place = makePlace();
      const { client, pid } = await openRaw(place, 3_000);
      const started = performance.now();
      expect(await runScript(client, send(rightAnswer(2, "r1")))).toStrictEqual(failure("timeout"));
      expect(performance.now() - started).toBeGreaterThanOrEqual(2_990);
      await until("the process is gone", () => !exists(pid));
      expect(await client.close()).toStrictEqual(success(null));
      expectOnlyLock(place);
    },
    PATIENCE_MS,
  );

  it(
    "two lines at once during a call: the first is the answer, the second ends the process",
    async () => {
      const place = makePlace();
      const { client, pid } = await openRaw(place);
      // The second would be the right answer to the next call.
      const both = `${rightAnswer(2, "r1")}\n${answerTo(3, success([]))}\n`;
      expect(await runScript(client, send(both))).toStrictEqual(success(entriesWith("r1")));
      await until("the process is gone", () => !exists(pid));
      expect(await client.accounts()).toStrictEqual(failure("failed"));
      expect(await client.close()).toStrictEqual(success(null));
      expectOnlyLock(place);
    },
    PATIENCE_MS,
  );
});

// ---- Any bytes, cut into any pieces ----

/** The text of these bytes. Throws when they are not valid UTF-8. */
const textOf = (bytes: Buffer): string =>
  new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);

/** What the lines in `bytes` hold, up to and with the first broken one, which is `undefined`. */
function messagesIn(bytes: Buffer): unknown[] {
  const messages: unknown[] = [];
  let rest = bytes;
  for (let end = rest.indexOf("\n"); end >= 0; end = rest.indexOf("\n")) {
    try {
      messages.push(JSON.parse(textOf(rest.subarray(0, end))));
    } catch {
      return [...messages, undefined];
    }
    rest = rest.subarray(end + 1);
  }
  return messages;
}

/**
 * Ends the last line when it is not valid UTF-8: the SPEC does not say whether wrong bytes may be noticed before
 * their line has ended, so both are right.
 */
function endWrongLine(bytes: Buffer): Buffer {
  try {
    textOf(bytes.subarray(bytes.lastIndexOf("\n") + 1));
    return bytes;
  } catch {
    return Buffer.concat([bytes, Buffer.from("\n")]);
  }
}

const cuts = fc.array(fc.nat({ max: 300 }), { maxLength: 8 });

/** Bytes that are often right lines, sometimes nearly right and sometimes anything. */
const someBytes = fc
  .array(
    fc.oneof(
      { weight: 4, arbitrary: fc.json().map((text) => Buffer.from(`${text}\n`)) },
      {
        weight: 2,
        arbitrary: fc
          .string({ unit: "binary" })
          .map((text) => Buffer.from(`${rightAnswer(1, text)}\n`)),
      },
      { weight: 1, arbitrary: fc.uint8Array({ maxLength: 12 }).map((b) => Buffer.from(b)) },
      { weight: 1, arbitrary: fc.constantFrom("\n", "{", '"å').map((s) => Buffer.from(s)) },
    ),
    { maxLength: 8 },
  )
  .map((parts) => endWrongLine(Buffer.concat(parts)))
  // The SPEC does not say whether a byte order mark is a part of the JSON.
  .filter((bytes) => !bytes.includes(Buffer.from([0xef, 0xbb, 0xbf])));

describe("M3, Invariants: any bytes from the process, cut into any pieces", () => {
  it(
    "a right answer gives the same result however it is cut",
    async () => {
      const { client } = await openRaw(makePlace());
      let id = 1;
      await fc.assert(
        fc.asyncProperty(fc.string({ unit: "binary" }), cuts, async (text, places) => {
          id += 1;
          const line = `${rightAnswer(id, text)}\n`;
          expect(await runScript(client, sendCut(line, places))).toStrictEqual(
            success(entriesWith(text)),
          );
        }),
        { numRuns: 100 },
      );
    },
    PATIENCE_MS,
  );

  it(
    "nothing throws in the app: each whole line gives one message, and a broken one gives undefined",
    async () => {
      const place = makePlace();
      const start = libraryStarter(rawProgram(place));
      await fc.assert(
        fc.asyncProperty(someBytes, cuts, async (bytes, places) => {
          const messages: unknown[] = [];
          const process = start(place.workDir, (message) => {
            messages.push(message);
            if (message === undefined) process.kill(); // as the client does
          });
          const actualAccountId = rawScript(sendCut(bytes, places), close(3));
          process.send({ id: 1, call: "entries", actualAccountId });
          await process.gone;
          const broken = messages.indexOf(undefined);
          const used = broken < 0 ? messages : messages.slice(0, broken + 1);
          expect(used).toStrictEqual(messagesIn(bytes));
        }),
        { numRuns: 40 },
      );
    },
    2 * PATIENCE_MS,
  );
});
