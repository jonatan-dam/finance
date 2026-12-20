// T056 Message channel over pipes: broken lines, closed pipes and a hostile line that needs much memory
// (src/actual-sync/SPEC.md § The client › Library process, "Message channel"; acceptance criteria M2, M4 and
// M5). The app is a process of its own here, so that an uncaught exception or an unhandled rejection ends it and
// its whole output can be read. The raw stand-in of tests/helpers/library-raw.ts never ends by itself, so only
// the app can have ended it. The time limit is much longer than a test may take.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type App,
  exists,
  expectOnlyLock,
  failure,
  installLibraryCleanup,
  runFolder,
  success,
  until,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  close,
  entriesWith,
  MAX_LENGTH,
  openFiles,
  openRawApp,
  pause,
  repeat,
  rightAnswer,
  runScript,
  send,
} from "../../tests/helpers/library-channel.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { RawAction } from "../../tests/helpers/library-raw.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makePlace, PATIENCE_MS, type Place } from "../../tests/helpers/work-folder.js";

installLibraryCleanup();

const MARKER = "MARK-line";
/** Time for the app to use an answer before the next thing happens. */
const A_MOMENT = pause(50);

/**
 * The app has ended the process; the next call gives `failed`, and `close` removes the folder. The app then ends
 * normally, so it had no uncaught exception or unhandled rejection, and the marker is nowhere in its output.
 */
async function expectEndedWell(place: Place, app: App, pid: number): Promise<void> {
  await until("the process is gone", () => !exists(pid));
  runFolder(place); // still there
  expect(await app.call("accounts")).toStrictEqual(failure("failed"));
  expect(await app.call("close")).toStrictEqual(success(null));
  expectOnlyLock(place);
  await app.call("leave");
  expect(await app.ended).toBe(0);
  expect(app.output()).not.toContain(MARKER);
}

describe("M2 a broken line", () => {
  /** The right answer to call `id`, with these bytes in a text. */
  const withBytes = (id: number, ...bytes: readonly number[]) => {
    const [head = "", tail = ""] = rightAnswer(id, `${MARKER}@`).split("@");
    return send(Buffer.concat([Buffer.from(head), Buffer.from(bytes), Buffer.from(`${tail}\n`)]));
  };
  /** Each gives what the process sends when `id` is the id of the call that waits, or would be next. */
  const BROKEN: Readonly<Record<string, (id: number) => readonly RawAction[]>> = {
    "a text that is not JSON": () => [send(`${MARKER} is not JSON\n`)],
    "an empty line": () => [send("\n")],
    "half a message": (id) => {
      const whole = rightAnswer(id, MARKER);
      return [send(`${whole.slice(0, whole.indexOf(MARKER) + MARKER.length)}\n`)];
    },
    "a right answer with a byte that is never in UTF-8": (id) => [withBytes(id, 0xff)],
    "a right answer with a part of a character": (id) => [withBytes(id, 0xe2, 0x82)],
    "a right answer with half a surrogate pair as bytes": (id) => [withBytes(id, 0xed, 0xa0, 0x80)],
    "a line that is one too long and has no end": () => [
      send(MARKER),
      repeat("x", MAX_LENGTH + 1 - MARKER.length),
    ],
    "a line that goes on for ever": () => [send(MARKER), repeat("x", Number.MAX_SAFE_INTEGER)],
  };

  for (const [what, sends] of Object.entries(BROKEN)) {
    it(
      `${what}, during a call: invalid-response, the process is ended, and close removes the folder`,
      async () => {
        const place = makePlace();
        const { app, pid } = await openRawApp(place);
        expect(await runScript(app.client, ...sends(2))).toStrictEqual(failure("invalid-response"));
        await expectEndedWell(place, app, pid);
      },
      PATIENCE_MS,
    );

    it(
      `${what}, between two calls: the process is ended, and the next call gives failed`,
      async () => {
        const place = makePlace();
        const { app, pid } = await openRawApp(place);
        const answer = send(`${rightAnswer(2, "r1")}\n`);
        expect(await runScript(app.client, answer, A_MOMENT, ...sends(3))).toStrictEqual(
          success(entriesWith("r1")),
        );
        await expectEndedWell(place, app, pid);
      },
      PATIENCE_MS,
    );
  }
});

describe("M4 a process that closes file descriptor 3 but keeps running", () => {
  it(
    "during a call: failed without waiting for the limit, and the app ends it",
    async () => {
      const place = makePlace();
      const { app, pid } = await openRawApp(place);
      expect(await runScript(app.client, close(3))).toStrictEqual(failure("failed"));
      await expectEndedWell(place, app, pid);
    },
    PATIENCE_MS,
  );

  it(
    "between two calls: the app ends it, and the next call gives failed",
    async () => {
      const place = makePlace();
      const { app, pid } = await openRawApp(place);
      const answer = send(`${rightAnswer(2, "r1")}\n`);
      expect(await runScript(app.client, answer, A_MOMENT, close(3))).toStrictEqual(
        success(entriesWith("r1")),
      );
      await expectEndedWell(place, app, pid);
    },
    PATIENCE_MS,
  );

  for (const [size, times] of [
    ["short", 1],
    ["long", 500_000], // many times what a pipe holds
  ] as const)
    it(
      `a ${size} answer that was sent whole just before the closing is used`,
      async () => {
        const place = makePlace();
        const { app, pid } = await openRawApp(place);
        const [head = "", tail = ""] = rightAnswer(2, "@").split("@");
        const result = await runScript(
          app.client,
          send(head),
          repeat("r1 å", times),
          send(`${tail}\n`),
          close(3),
        );
        expect(result.ok ? "used" : result.error).toBe("used");
        // Too long to print when it differs.
        const isSame = result.ok && result.value[0]?.importedId === "r1 å".repeat(times);
        expect(isSame, "the same text").toBe(true);
        await expectEndedWell(place, app, pid);
      },
      PATIENCE_MS,
    );

  it(
    "an answer without its line feed just before the closing is not used: failed",
    async () => {
      const place = makePlace();
      const { app, pid } = await openRawApp(place);
      expect(await runScript(app.client, send(rightAnswer(2, "r1")), close(3))).toStrictEqual(
        failure("failed"),
      );
      await expectEndedWell(place, app, pid);
    },
    PATIENCE_MS,
  );
});

describe("M4 a process that closes its standard input but keeps running", () => {
  for (const [when, actions] of [
    ["during a call: it can still answer", [close(0), A_MOMENT, send(`${rightAnswer(2, "r1")}\n`)]],
    ["between two calls", [send(`${rightAnswer(2, "r1")}\n`), A_MOMENT, close(0)]],
  ] as const)
    it(
      `${when}; the next call gives failed without waiting for the limit, and the process is ended`,
      async () => {
        const place = makePlace();
        const { app, pid } = await openRawApp(place);
        expect(await runScript(app.client, ...actions)).toStrictEqual(success(entriesWith("r1")));
        await until("the standard input is closed", () => !openFiles(pid).has(0));
        expect(await app.call("sync")).toStrictEqual(failure("failed"));
        await expectEndedWell(place, app, pid);
      },
      PATIENCE_MS,
    );
});

describe("M5 a line of exactly MAX_MESSAGE_LENGTH with only nested empty lists, in an app with a heap of 1024 MB", () => {
  const half = MAX_LENGTH / 2;
  const inner = (MAX_LENGTH - 1) / 3; // "[]," for each, without the last comma, and the outer "[" and "]"
  const SHAPES: Readonly<Record<string, readonly (readonly [text: string, times: number])[]>> = {
    "one inside the other": [
      ["[", half],
      ["]", half],
    ],
    "next to each other in one list": [
      ["[", 1],
      ["[],", inner - 1],
      ["[]]", 1],
    ],
  };
  for (const [shape, parts] of Object.entries(SHAPES))
    it(
      `${shape}: invalid-response, the app keeps running, and close removes the folder`,
      async () => {
        expect(parts.reduce((sum, [text, times]) => sum + text.length * times, 0)).toBe(MAX_LENGTH);
        const place = makePlace();
        const { app, pid } = await openRawApp(place, ["--max-old-space-size=1024"]);
        const line = parts.map(([text, times]) => repeat(text, times));
        expect(await runScript(app.client, ...line, send("\n"))).toStrictEqual(
          failure("invalid-response"),
        );
        await expectEndedWell(place, app, pid);
      },
      PATIENCE_MS,
    );
});
