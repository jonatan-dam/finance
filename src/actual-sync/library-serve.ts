// The program's side of the library process (SPEC.md § The client › Library process, "The program's side";
// ADR 0017). It runs in the process that library-process.ts starts. The text of an exception is never sent,
// because it can hold paths, ids or budget data.
import { Socket } from "node:net";
import type { LibraryStart, ToLibrary } from "./library-messages.js";
import type { ActualClient, ClientResult } from "./types.js";

/** What the program does for each call. The follow-up task writes it with the library; tests use stand-ins. */
export type LibraryCalls = Omit<ActualClient, "open" | "close"> & {
  open(start: LibraryStart): ReturnType<ActualClient["open"]>;
};

const FAILED = { ok: false, error: "failed" } as const;

function perform(calls: LibraryCalls, message: ToLibrary): Promise<ClientResult<unknown>> {
  switch (message.call) {
    case "open":
      return calls.open(message.start);
    case "accounts":
      return calls.accounts();
    case "entries":
      return calls.entries(message.actualAccountId);
    case "create":
      return calls.create(message.actualAccountId, message.creates);
    case "update":
      return calls.update(message.update);
    case "remove":
      return calls.remove(message.entry);
    case "sync":
      return calls.sync();
  }
}

/** Sends one answer as a line. The app checks its form. Throws when it cannot be written as JSON. */
type Send = (id: number, result: ClientResult<unknown>) => void;

async function answer(calls: LibraryCalls, message: ToLibrary, send: Send): Promise<void> {
  try {
    send(message.id, await perform(calls, message));
  } catch {
    send(message.id, FAILED);
  }
}

/** Answers the app's messages with `calls`, and ends the process when the app's process is gone. */
export function serveLibrary(calls: LibraryCalls): void {
  const endProcess = () => process.exit();

  const answers = new Socket({ fd: 3, readable: false, writable: true });
  answers.on("error", endProcess);
  const send: Send = (id, result) => {
    answers.write(`${JSON.stringify({ id, result })}\n`);
  };

  /** The line that has not ended yet. It can be very long, so only new pieces are searched for a line feed. */
  let line = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (piece: string) => {
    const [first = "", ...others] = piece.split("\n");
    line += first;
    for (const next of others) {
      // The app's own code sends nothing but these messages.
      void answer(calls, JSON.parse(line) as ToLibrary, send);
      line = next;
    }
  });
  // The app has closed the pipe or is gone. An app that was killed can also show as an error.
  process.stdin.on("end", endProcess);
  process.stdin.on("error", endProcess);
}
