// Starting and ending the process that runs the library, and the app's end of the two pipes to it (SPEC.md § The
// client › Library process, "Message channel", "What the process gets" and "Paths"; ADR 0017). The limits below protect the API key and the budget: never loosen one
// without asking the owner.
import { type ChildProcess, spawn } from "node:child_process";
import { MAX_MESSAGE_LENGTH, type ToLibrary } from "./library-messages.js";

/** One started process. */
export type LibraryProcess = {
  /** Sends one message. Never throws; a message to a process that is gone is dropped. */
  send(message: ToLibrary): void;
  /** Ends the process at once with SIGKILL. Safe to call again. */
  kill(): void;
  /** Resolves when the process is gone or could not be started. Never rejects. */
  readonly gone: Promise<void>;
};

/**
 * Starts the process for a work folder. `onMessage` gets every message from it, unchecked, and `undefined` for a
 * broken line. Never throws.
 */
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
  // For a failure that another event also tells, and for a process that is not there.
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
    // The messages go to the standard input, and the answers come from descriptor 3. The library prints budget
    // data, so its output leads nowhere.
    stdio: ["pipe", "ignore", "ignore", "pipe"],
  });
}

const LINE_FEED = 0x0a;

/**
 * Puts the lines from the process together and gives `onMessage` each one, read as JSON, or `undefined` for the
 * first broken one. Nothing is read after that, or after `stop`. Never throws by itself.
 */
function lineReader(onMessage: (message: unknown) => void) {
  // Wrong bytes throw, and a byte order mark is not dropped, so nothing is changed unnoticed.
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  // The line is kept as bytes: text put together from many small pieces can take many times its size in memory.
  let line = Buffer.alloc(0);
  let used = 0;
  let length = 0; // of the line so far, in UTF-16 code units
  let stopped = false;

  function startLine(): void {
    line = Buffer.alloc(0);
    used = 0;
    length = 0;
  }

  function stop(): void {
    stopped = true;
    startLine();
  }

  /** Adds a piece to the line. Gives false when the line is broken. */
  function keep(piece: Buffer, isEnd: boolean): boolean {
    try {
      // At the end of the line, half a character throws too.
      length += decoder.decode(piece, { stream: !isEnd }).length;
    } catch {
      return false;
    }
    if (length > MAX_MESSAGE_LENGTH) return false;
    const needed = used + piece.length;
    if (needed > line.length) {
      const larger = Buffer.alloc(Math.max(needed, 2 * line.length));
      larger.set(line.subarray(0, used));
      line = larger;
    }
    line.set(piece, used);
    used = needed;
    return true;
  }

  /** The text of the whole line. Lets go of its bytes, so that they take no memory while the text is read. */
  function takeText(): string {
    const text = decoder.decode(line.subarray(0, used));
    startLine();
    return text;
  }

  /** The message in the line that ends with this piece; undefined when the line is broken. */
  function endLine(piece: Buffer): unknown {
    if (!keep(piece, true)) return undefined;
    try {
      return JSON.parse(takeText());
    } catch {
      return undefined;
    }
  }

  function read(piece: Buffer): void {
    let start = 0;
    while (!stopped) {
      const end = piece.indexOf(LINE_FEED, start);
      if (end < 0) {
        if (keep(piece.subarray(start), false)) return;
        stop();
        onMessage(undefined);
        return;
      }
      const message = endLine(piece.subarray(start, end));
      start = end + 1;
      if (message === undefined) stop();
      onMessage(message); // can call `stop`
    }
  }

  return { read, stop };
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
      // Also comes when ending fails. Only without a pid was the process never started.
      child.on("error", () => {
        if (child.pid === undefined) resolve();
      });
    });

    // Without a free file descriptor, Node.js gives a child without any pipe, and `error` comes later.
    if (!child.stdin) return { send: doNothing, kill: doNothing, gone };
    const messages = child.stdin;
    const answers = child.stdio[3] as NonNullable<ChildProcess["stdout"]>;
    const reader = lineReader(onMessage);

    const kill = () => {
      reader.stop();
      child.kill("SIGKILL");
      // From here on, neither the pipes nor a process that does not go away keeps the app running.
      messages.destroy();
      answers.destroy();
      child.unref();
    };

    answers.on("data", reader.read);
    for (const pipe of [messages, answers]) {
      // An error without a listener would throw in the app. `close` comes after it, and also after the end.
      pipe.on("error", doNothing);
      // The process can no longer answer, or gets no more messages.
      pipe.on("close", kill);
    }

    return {
      send: (message) => {
        if (!messages.destroyed) messages.write(`${JSON.stringify(message)}\n`);
      },
      kill,
      gone,
    };
  };
}
