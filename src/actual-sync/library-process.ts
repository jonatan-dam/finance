// Starting and ending the process that runs the library (SPEC.md § The client › Library process, "What the
// process gets" and "Paths"; ADR 0017). The limits below protect the API key and the budget: never loosen one
// without asking the owner.
import { type ChildProcess, spawn } from "node:child_process";
import type { ToLibrary } from "./library-messages.js";

/** One started process. */
export type LibraryProcess = {
  /** Sends one message. Never throws; a message to a process that is gone is dropped. */
  send(message: ToLibrary): void;
  /** Ends the process at once with SIGKILL. Safe to call again. */
  kill(): void;
  /** Resolves when the process is gone or could not be started. Never rejects. */
  readonly gone: Promise<void>;
};

/** Starts the process for a work folder. `onMessage` gets every message from it, unchecked. Never throws. */
export type StartLibrary = (
  folder: string,
  onMessage: (message: unknown) => void,
) => LibraryProcess;

/**
 * The program to run, and the only files and directories, next to the work folder, that it may read. Every path is
 * absolute and has no `*`.
 */
export type LibraryProgram = { readonly entry: string; readonly readable: readonly string[] };

const doNothing = () => {
  // Sending fails only when the process is gone, and `gone` tells that.
};

/** For a process that could not even be tried to start. */
const NEVER_STARTED: LibraryProcess = {
  send: doNothing,
  kill: doNothing,
  gone: Promise.resolve(),
};

/** The Node.js options of the process. Each path needs an option of its own: a list grants nothing. */
function limits(folder: string, readable: readonly string[]): string[] {
  return [
    "--permission",
    ...[folder, ...readable].map((path) => `--allow-fs-read=${path}`),
    `--allow-fs-write=${folder}`,
    // The library needs these two.
    "--allow-addons",
    "--allow-net",
    "--use-system-ca",
  ];
}

/** Starts the process. Throws when an argument cannot be given to a process at all. */
function startChild(entry: string, readable: readonly string[], folder: string): ChildProcess {
  return spawn(process.execPath, [...limits(folder, readable), entry], {
    cwd: folder,
    // Empty. Node.js would copy this one variable from the app's environment if the key were not there.
    env: { NODE_V8_COVERAGE: undefined },
    // The library prints budget data, so its output leads nowhere.
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
}

/** Gives the function that starts `program`. Starts nothing itself. Throws RangeError for a wrong path. */
export function libraryStarter(program: LibraryProgram): StartLibrary {
  const { entry } = program;
  const readable = [...program.readable];
  // The permission model would open every path that begins like the part before a `*`.
  if ([entry, ...readable].some((path) => !path.startsWith("/") || path.includes("*"))) {
    throw new RangeError("libraryStarter: every path must be absolute and without a star");
  }

  return (folder, onMessage) => {
    let child: ChildProcess;
    try {
      child = startChild(entry, readable, folder);
    } catch {
      return NEVER_STARTED;
    }

    const gone = new Promise<void>((resolve) => {
      child.on("exit", () => {
        resolve();
      });
      // Also comes when sending or ending fails. Only without a pid was the process never started.
      child.on("error", () => {
        if (child.pid === undefined) resolve();
      });
    });

    child.on("message", (message, handle) => {
      // Never used; an open one would keep the app running.
      if (handle) {
        if ("destroy" in handle) handle.destroy();
        else handle.close();
      }
      onMessage(message);
    });

    return {
      send: (message) => {
        if (child.connected) child.send(message, doNothing);
      },
      kill: () => {
        child.kill("SIGKILL");
        // From here on, neither the channel nor a process that does not go away keeps the app running.
        if (child.connected) child.disconnect();
        child.unref();
      },
      gone,
    };
  };
}
