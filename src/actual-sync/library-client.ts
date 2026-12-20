// The client in the app's process (SPEC.md § The client › Library process; ADR 0017). It opens the work folder,
// starts the library's process, sends one message per call and checks each answer. All state is in the closure,
// so that inspecting the client shows no option value.
import {
  type Check,
  checkAnswer,
  isAccounts,
  isEntries,
  isNull,
  isOpened,
} from "./library-messages.js";
import type { LibraryProcess, StartLibrary } from "./library-process.js";
import type { ActualClient, ActualClientErrorKind, ClientResult, WorkFolder } from "./types.js";
import { openWorkFolder } from "./work-folder.js";

export type ActualClientOptions = {
  /** Config `actual.server_url`. */
  readonly serverUrl: string;
  /** The value behind `actual.budget_ref`. */
  readonly budgetId: string;
  /** The value behind `actual.api_key_ref`. */
  readonly apiKey: string;
  /** The value behind `actual.encryption_password_ref`; null when that is not configured. */
  readonly encryptionPassword: string | null;
  /** Config `actual.work_dir`. */
  readonly workDir: string;
  /** Absolute path of this repository. */
  readonly repoDir: string;
  /** Config `actual.step_timeout_ms`. */
  readonly stepTimeoutMs: number;
};

/** The longest delay that a Node.js timer keeps. */
const MAX_TIMEOUT_MS = 2_147_483_647;

/** The one call that waits for its answer. */
type CallInProgress = {
  /** Ends the call with the result in the message. Null when the message is wrong; the call then goes on. */
  readonly answer: (message: unknown) => ClientResult<unknown> | null;
  readonly fail: (error: ActualClientErrorKind) => void;
};

const failure = (error: ActualClientErrorKind): ClientResult<never> => ({ ok: false, error });

/** A client for one run. Nothing is opened or started before `open`. Throws RangeError for a wrong time limit. */
export function createLibraryClient(
  options: ActualClientOptions,
  start: StartLibrary,
): ActualClient {
  const { serverUrl, budgetId, apiKey, encryptionPassword, workDir, repoDir, stepTimeoutMs } =
    options;
  if (!Number.isInteger(stepTimeoutMs) || stepTimeoutMs < 1 || stepTimeoutMs > MAX_TIMEOUT_MS) {
    throw new RangeError(
      `stepTimeoutMs must be an integer from 1 to ${String(MAX_TIMEOUT_MS)} milliseconds`,
    );
  }

  /** "new" until `open` has succeeded; "ended" for good once nothing more may be sent. */
  let state: "new" | "open" | "ended" = "new";
  let run: { readonly folder: WorkFolder; readonly library: LibraryProcess } | null = null;
  let current: CallInProgress | null = null;
  let lastId = 0;
  let closing: Promise<ClientResult<null>> | null = null;

  /** Ends the process for good; a call in progress gives `error` first. The only place that does this. */
  function end(error: ActualClientErrorKind): void {
    if (state === "ended") return;
    state = "ended";
    current?.fail(error);
    run?.library.kill();
  }

  /** Gets every message from the process. */
  function receive(message: unknown): void {
    if (state === "ended") return;
    const result = current?.answer(message) ?? null;
    if (result === null) end("invalid-response");
    else if (state === "new") {
      if (result.ok) state = "open";
      else end("failed"); // `open` has given its own error; the process must not keep the key
    }
  }

  /** Makes one call: `send` sends its message. Out of order, it gives `failed` and sends nothing. */
  function call<T>(
    needed: "new" | "open",
    isValue: Check<T>,
    send: (id: number) => void,
  ): Promise<ClientResult<T>> {
    if (state !== needed || current !== null) return Promise.resolve(failure("failed"));
    lastId += 1;
    const id = lastId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        end("timeout");
      }, stepTimeoutMs);
      const settle = (result: ClientResult<T>) => {
        clearTimeout(timer);
        current = null;
        resolve(result);
      };
      current = {
        answer: (message) => {
          const result = checkAnswer(message, id, isValue);
          if (result !== null) settle(result);
          return result;
        },
        fail: (error) => {
          settle(failure(error));
        },
      };
      send(id);
    });
  }

  /** Opens the work folder, starts the process in it and sends the first message. */
  function begin(id: number): void {
    const opened = openWorkFolder({ workDir, repoDir });
    if (!opened.ok) {
      end(opened.error);
      return;
    }
    const folder = opened.value;
    // The permission model would open every path that begins like the part before the `*`.
    if (folder.path.includes("*")) {
      folder.remove();
      end("work-folder");
      return;
    }
    const library = start(folder.path, receive);
    run = { folder, library };
    void library.gone.then(() => {
      end("failed");
    });
    library.send({
      id,
      call: "open",
      start: { serverUrl, budgetId, apiKey, encryptionPassword, dataDir: folder.path },
    });
  }

  /** Ends the process and removes the folder once it is gone, also when that is after the time limit. */
  function shutDown(): Promise<ClientResult<null>> {
    end("failed");
    if (run === null) return Promise.resolve({ ok: true, value: null });
    const { folder, library } = run;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve(failure("timeout"));
      }, stepTimeoutMs);
      void library.gone.then(() => {
        const removed = folder.remove();
        clearTimeout(timer);
        resolve(removed);
      });
    });
  }

  return {
    open: () => call("new", isOpened, begin),
    accounts: () => call("open", isAccounts, (id) => run?.library.send({ id, call: "accounts" })),
    entries: (actualAccountId) =>
      call("open", isEntries, (id) => run?.library.send({ id, call: "entries", actualAccountId })),
    create: (actualAccountId, creates) =>
      call("open", isNull, (id) =>
        run?.library.send({ id, call: "create", actualAccountId, creates }),
      ),
    update: (update) =>
      call("open", isNull, (id) => run?.library.send({ id, call: "update", update })),
    remove: (entry) =>
      call("open", isNull, (id) => run?.library.send({ id, call: "remove", entry })),
    sync: () => call("open", isNull, (id) => run?.library.send({ id, call: "sync" })),
    close: () => (closing ??= shutDown()),
  };
}
