// Shared helpers for the tests of the message channel over pipes (src/actual-sync/library.channel*.test.ts,
// T056): the bytes that the raw stand-in of library-raw.ts sends, and a client that has opened it. Test code
// only; all data is invented.
import { readdirSync, readlinkSync } from "node:fs";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import type { ActualClient, ActualEntry, ClientResult } from "../../src/actual-sync/index.js";
import { entry } from "./actual-sync.js";
import {
  type App,
  endAfterTest,
  exists,
  NO_LIMIT_MS,
  rawProgram,
  realClient,
  startApp,
  success,
} from "./library.js";
import { type RawAction, rawScript } from "./library-raw.js";
import type { Place } from "./work-folder.js";

/** `MAX_MESSAGE_LENGTH` of the SPEC, in UTF-16 code units. */
export const MAX_LENGTH = 16_777_216;

/** Line feeds, quotes, U+2028, and characters of two, three and four bytes; two of them are surrogate pairs. */
export const ODD_TEXT = 'a\nb\r\n"c" \\n \u2028\u2029 æøå € \u{1D11E}\u{1F9FE} \u0000';

// ---- Lines ----

/** The value of `entries` with one entry that holds this text. */
export const entriesWith = (text: string): readonly ActualEntry[] => [
  entry({ actualId: "e1", importedId: text }),
];

/** The message with the result of call `id`, without its line feed. `open` is call 1. */
export const answerTo = (id: number, result: unknown): string => JSON.stringify({ id, result });

/** The right answer to a call of `entries`, without its line feed. */
export const rightAnswer = (id: number, text: string): string =>
  answerTo(id, success(entriesWith(text)));

// ---- What the raw stand-in does ----

const bytesOf = (data: string | Uint8Array): Buffer => Buffer.from(data as string);

/** Sends all of it at once. */
export const send = (data: string | Uint8Array): RawAction => ({
  do: "send",
  pieces: [bytesOf(data).toString("base64")],
});

/** Sends it cut at these places, which are numbers of bytes. */
export function sendCut(data: string | Uint8Array, places: readonly number[]): RawAction {
  const bytes = bytesOf(data);
  const cuts = [0, ...places.filter((at) => at < bytes.length), bytes.length];
  cuts.sort((a, b) => a - b);
  const pieces = cuts.slice(1).map((to, i) => bytes.subarray(cuts[i], to).toString("base64"));
  return { do: "send", pieces: pieces.filter((piece) => piece !== "") };
}

/** Sends it in pieces of `size` bytes. */
export function sendInPieces(data: string, size: number): RawAction {
  const { length } = bytesOf(data);
  return sendCut(
    data,
    Array.from({ length: Math.floor(length / size) }, (_, i) => (i + 1) * size),
  );
}

export const repeat = (text: string, times: number): RawAction => ({ do: "repeat", text, times });
export const pause = (ms: number): RawAction => ({ do: "pause", ms });
export const close = (fd: 0 | 3): RawAction => ({ do: "close", fd });

// ---- Clients ----

/** Calls `entries`; the raw stand-in then does these actions. */
export const runScript = (
  client: Pick<ActualClient, "entries">,
  ...actions: readonly RawAction[]
): Promise<ClientResult<readonly ActualEntry[]>> => client.entries(rawScript(...actions));

/** The process id that the raw stand-in gives as the server version. */
function pidFrom(opened: unknown): number {
  const { ok, value } = opened as { ok: boolean; value?: { serverVersion: string } };
  expect(ok, "the raw stand-in has answered open").toBe(true);
  const pid = Number(value?.serverVersion);
  expect(exists(pid)).toBe(true);
  endAfterTest(pid);
  return pid;
}

/** A client in this process that has opened the raw stand-in. The next call has id 2. */
export async function openRaw(
  place: Place,
  stepTimeoutMs = NO_LIMIT_MS,
): Promise<{ readonly client: ActualClient; readonly pid: number }> {
  const client = realClient(place, rawProgram(place), { stepTimeoutMs });
  return { client, pid: pidFrom(await client.open()) };
}

/** An app of its own with a client that has opened the raw stand-in. The next call has id 2. */
export async function openRawApp(
  place: Place,
  nodeOptions: readonly string[] = [],
): Promise<{ readonly app: App; readonly pid: number }> {
  const app = await startApp(place, {}, { program: rawProgram(place), nodeOptions });
  return { app, pid: pidFrom(await app.call("open")) };
}

// ---- Open files ----

/** The open file descriptors of a process with what they lead to, such as `socket:[123]`. */
export function openFiles(pid: number): ReadonlyMap<number, string> {
  const dir = `/proc/${String(pid)}/fd`;
  const found = new Map<number, string>();
  for (const name of readdirSync(dir)) {
    try {
      found.set(Number(name), readlinkSync(`${dir}/${name}`));
    } catch {
      // Closed in the meantime, such as the one that was open to read this list.
    }
  }
  return found;
}
