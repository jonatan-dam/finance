// Entry for `finance:loans`: `node --disable-sigusr1 src/loan-command/main.ts` (SPEC § Entry file, T150). Runs on
// Node's native type stripping without a build step. Only Node's own modules are imported statically: the rest of
// the app is loaded after the start checks, the signal handlers and the resolve hook are in place.

import { registerHooks } from "node:module";
import { join } from "node:path";

const NEEDED_FLAG = "--disable-sigusr1";
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const JS = ".js";
const TS = ".ts";

const out = (line: string): void => {
  process.stdout.write(`${line}\n`);
};
const err = (line: string): void => {
  process.stderr.write(`${line}\n`);
};
// Repeated from output.ts, which cannot be loaded yet when these lines are needed.
const problem = (text: string): void => {
  err(`finance loans: ${text}`);
};

/** Retries a failed relative `.js` specifier with `.ts`, as src/import-command/main.ts does. */
function resolveTypeScript(): void {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context);
      } catch (e) {
        if (specifier.startsWith(".") && specifier.endsWith(JS)) {
          return nextResolve(specifier.slice(0, -JS.length) + TS, context);
        }
        throw e;
      }
    },
  });
}

/** Loads the command and the questions; null when a file or package cannot be loaded. */
async function load() {
  try {
    const { runLoanCommand } = await import("./index.js");
    const { createAsk } = await import("../terminal/index.js");
    return { runLoanCommand, createAsk };
  } catch {
    return null; // The error's text can hold a path, so it is not used.
  }
}

/** Not trusted to be a boolean, whatever the types say: only exactly `true` counts as a terminal. */
function isTerminal(stream: { readonly isTTY?: unknown }): boolean {
  return stream.isTTY === true;
}

/** Resolves once the stream has taken every earlier line, or has failed; never rejects. */
function written(stream: NodeJS.WriteStream): Promise<void> {
  return new Promise((resolve) => {
    stream.write("", () => {
      resolve();
    });
  });
}

async function main(): Promise<0 | 1 | 2> {
  // First of all: without the flag, SIGUSR1 opens the inspector (ADR 0017). NODE_OPTIONS does not count.
  if (!process.execArgv.includes(NEEDED_FLAG)) {
    problem(`start Node.js with ${NEEDED_FLAG}`);
    return 1;
  }
  // With it, Node.js prints lines of its own, some with paths. Any value is refused, also an empty text, and the line
  // never repeats it.
  if (process.env.NODE_DEBUG !== undefined) {
    problem("unset NODE_DEBUG");
    return 1;
  }

  // Without a listener, a closed output ends the process in the middle of the command.
  const ignore = (): void => undefined;
  process.stdout.on("error", ignore);
  process.stderr.on("error", ignore);

  // One controller for the signals and for Ctrl+C in raw mode, which is a character and not a signal. The handlers
  // are never removed: a later signal has no effect, and `show` always finishes.
  const controller = new AbortController();
  const stop = (): void => {
    controller.abort();
  };
  for (const signal of STOP_SIGNALS) process.on(signal, stop);

  resolveTypeScript();
  const loaded = await load();
  if (loaded === null) {
    problem("unexpected error");
    return 1;
  }

  const stdoutIsTerminal = isTerminal(process.stdout);
  const ask = loaded.createAsk({
    input: process.stdin,
    output: process.stdout,
    signal: controller.signal,
    interrupt: stop,
  });
  // From the location of this file, never from the working directory.
  const repoDir = join(import.meta.dirname, "..", "..");
  return loaded.runLoanCommand({
    args: process.argv.slice(2),
    env: process.env,
    repoDir,
    factsPath: join(repoDir, "data", "facts.json"),
    stdoutIsTerminal,
    interactive: isTerminal(process.stdin) && stdoutIsTerminal,
    out,
    err,
    // Visible, because the user of the app must be able to check the day and the amount.
    ask: (prompt) => ask(prompt, { hidden: false }),
    stopped: () => controller.signal.aborted,
    now: () => new Date(),
  });
}

const code = await main();
// process.exit, because an open standard input can keep the process alive. It drops output that still waits, so both
// outputs are written first.
await Promise.all([written(process.stdout), written(process.stderr)]);
process.exit(code);
