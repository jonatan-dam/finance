// The program's side of the library process (SPEC.md § The client › Library process, "The program's side";
// ADR 0017). It runs in the process that library-process.ts starts. The text of an exception is never sent,
// because it can hold paths, ids or budget data.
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

/** Sends an answer. The app checks its form. Throws when the result cannot be written as JSON. */
function send(id: number, result: ClientResult<unknown>): void {
  process.send?.({ id, result }, undefined, undefined, () => {
    // It fails only when the app is gone; `disconnect` then ends this process.
  });
}

async function answer(calls: LibraryCalls, message: ToLibrary): Promise<void> {
  try {
    send(message.id, await perform(calls, message));
  } catch {
    send(message.id, FAILED);
  }
}

/** Answers the app's messages with `calls`, and ends the process when the app's process is gone. */
export function serveLibrary(calls: LibraryCalls): void {
  process.on("disconnect", () => process.exit());
  // The app can be gone before this program got here; `disconnect` does not come then.
  if (!process.connected) process.exit();
  process.on("message", (message) => {
    // The app's own code sends nothing but these messages.
    void answer(calls, message as ToLibrary);
  });
}
