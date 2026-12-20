// A stand-in that talks over the two pipes by itself, without `serveLibrary`, for the tests of the message
// channel (src/actual-sync/library.channel*.test.ts, T056). Test code only; all data is invented.
//
// It runs in the process that `libraryStarter` starts. It reads one JSON message per line from its standard
// input and writes to file descriptor 3. It answers `open` with its process id as the server version. A call
// of `entries` carries a script (`rawScript`) instead of an account id: the bytes to send, pauses, and pipes
// to close. It never ends just because a pipe was closed, so that only the app can end it; a process that
// the app forgets ends by itself after a while.
import { closeSync, readSync, writeSync } from "node:fs";
import type { ToLibrary } from "./library-types.js";

export type RawAction =
  /** Sends these pieces (base64), each with a write of its own and a short pause after it. */
  | { readonly do: "send"; readonly pieces: readonly string[] }
  /** Sends a text many times, without pauses. */
  | { readonly do: "repeat"; readonly text: string; readonly times: number }
  | { readonly do: "pause"; readonly ms: number }
  /** Closes the standard input (0) or the pipe for the answers (3). */
  | { readonly do: "close"; readonly fd: 0 | 3 };

/** The account id that makes the raw stand-in do these actions. Nothing else is answered. */
export const rawScript = (...actions: readonly RawAction[]): string => JSON.stringify(actions);

const INPUT = 0;
const ANSWERS = 3;
const LINE_FEED = 0x0a;
/** How long it stays when it has nothing left to read. Longer than any test waits. */
const STAY_MS = 60_000;
const BLOCK = 1 << 20;

/** Waits without letting other code run. SIGKILL still ends the process. */
function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

const codeOf = (e: unknown): unknown => (e instanceof Error && "code" in e ? e.code : undefined);

/** Does `work` again until the pipe is ready for it. */
function whenReady(work: () => number): number {
  for (;;) {
    try {
      return work();
    } catch (e) {
      if (codeOf(e) !== "EAGAIN") throw e;
      pause(1);
    }
  }
}

function send(bytes: Buffer): void {
  let at = 0;
  while (at < bytes.length) at += whenReady(() => writeSync(ANSWERS, bytes, at));
}

function repeat(text: string, times: number): void {
  const perBlock = Math.max(1, Math.floor(BLOCK / Buffer.byteLength(text)));
  const block = Buffer.from(text.repeat(perBlock));
  let left = times;
  for (; left >= perBlock; left -= perBlock) send(block);
  send(Buffer.from(text.repeat(left)));
}

/** Does one action. Gives false when the standard input was closed. */
function act(action: RawAction): boolean {
  switch (action.do) {
    case "send":
      for (const piece of action.pieces) {
        send(Buffer.from(piece, "base64"));
        pause(1);
      }
      return true;
    case "repeat":
      repeat(action.text, action.times);
      return true;
    case "pause":
      pause(action.ms);
      return true;
    case "close":
      closeSync(action.fd);
      return action.fd !== INPUT;
  }
}

/** Answers one message. Gives false when no other message can come. */
function handle(line: Buffer): boolean {
  const message = JSON.parse(line.toString("utf8")) as ToLibrary;
  if (message.call === "open") {
    const result = { ok: true, value: { serverVersion: String(process.pid) } };
    send(Buffer.from(`${JSON.stringify({ id: message.id, result })}\n`));
    return true;
  }
  if (message.call !== "entries") return true; // never answered
  const actions = JSON.parse(message.actualAccountId) as readonly RawAction[];
  return actions.map(act).every(Boolean);
}

export function runRawProgram(): void {
  const block = Buffer.alloc(1 << 16);
  let kept = Buffer.alloc(0);
  let started = false;
  try {
    for (;;) {
      const end = kept.indexOf(LINE_FEED);
      if (end >= 0) {
        const line = kept.subarray(0, end);
        kept = kept.subarray(end + 1);
        started = true;
        if (!handle(line)) break;
        continue;
      }
      const length = whenReady(() => readSync(INPUT, block));
      if (length === 0) break;
      kept = Buffer.concat([kept, block.subarray(0, length)]);
    }
  } catch {
    // The app has closed a pipe. It must still end this process.
  }
  if (started) pause(STAY_MS);
}
