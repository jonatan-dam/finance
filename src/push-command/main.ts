// Entry for `finance:push`: `node --disable-sigusr1 src/push-command/main.ts` (SPEC § Entry file, T062). Runs on
// Node's native type stripping without a build step. Only Node's own modules are imported statically: the rest of
// the app is loaded after the start check, the signal handlers and the resolve hook are in place.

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
  err(`finance push: ${text}`);
};

/** Retries a failed relative `.js` specifier with `.ts`, as src/planner-web/main.ts does. */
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

/** Loads the command and the real client; null when a file or package cannot be loaded. */
async function load() {
  try {
    const { runPushCommand } = await import("./index.js");
    const { createActualClient } = await import("../actual-sync/index.js");
    return { runPushCommand, createActualClient };
  } catch {
    return null; // The error's text can hold a path, so it is not used.
  }
}

async function main(): Promise<0 | 1 | 2> {
  // First of all: without the flag, SIGUSR1 opens the inspector (ADR 0017). NODE_OPTIONS does not count.
  if (!process.execArgv.includes(NEEDED_FLAG)) {
    problem(`start Node.js with ${NEEDED_FLAG}`);
    return 1;
  }

  // Without a listener, a closed output ends the process before the unencrypted budget copy is deleted.
  const ignore = (): void => undefined;
  process.stdout.on("error", ignore);
  process.stderr.on("error", ignore);

  // The handlers are never removed: a later signal must not interrupt the clean-up of the budget copy.
  const stopped = new Promise<void>((resolve) => {
    const stop = (): void => {
      resolve();
    };
    for (const signal of STOP_SIGNALS) process.on(signal, stop);
  });

  resolveTypeScript();
  const loaded = await load();
  if (loaded === null) {
    problem("unexpected error");
    return 1;
  }

  // Not trusted to be a boolean, whatever the types say: only exactly `true` lets amounts be printed.
  const isTTY: unknown = process.stdout.isTTY;

  return loaded.runPushCommand({
    args: process.argv.slice(2),
    env: process.env,
    repoDir: join(import.meta.dirname, "..", ".."),
    out,
    err,
    stdoutIsTerminal: isTTY === true,
    stopped,
    createClient: loaded.createActualClient,
  });
}

// No process.exit: the process ends when nothing is left to do, so all output is written.
process.exitCode = await main();
