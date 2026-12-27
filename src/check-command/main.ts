// Entry for `finance:check`: `node --disable-sigusr1 src/check-command/main.ts` (SPEC § Entry file, T094). Runs on
// Node's native type stripping without a build step. Only Node's own modules are imported statically: the rest of
// the app is loaded after the start checks and the resolve hook are in place.

import { registerHooks } from "node:module";
import { join } from "node:path";

const NEEDED_FLAG = "--disable-sigusr1";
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
  err(`finance check: ${text}`);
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

/** Loads the command; null when a file or package cannot be loaded. */
async function load() {
  try {
    return await import("./index.js");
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
  // With it, Node.js prints lines of its own, some with paths. Any value is refused, also an empty text, and the line
  // never repeats it.
  if (process.env.NODE_DEBUG !== undefined) {
    problem("unset NODE_DEBUG");
    return 1;
  }

  // Without a listener, a closed output ends the process with exit code 1, which would say "refused".
  const ignore = (): void => undefined;
  process.stdout.on("error", ignore);
  process.stderr.on("error", ignore);

  // No signal handler: the command only reads, so a signal may end the process at once. A handler would not run
  // while the store waits, because node:sqlite is synchronous.

  resolveTypeScript();
  const loaded = await load();
  if (loaded === null) {
    problem("unexpected error");
    return 1;
  }

  // Not trusted to be a boolean, whatever the types say: only exactly `true` lets amounts be printed.
  const isTTY: unknown = process.stdout.isTTY;
  // From the location of this file, never from the working directory.
  const repoDir = join(import.meta.dirname, "..", "..");
  return loaded.runCheckCommand({
    args: process.argv.slice(2),
    env: process.env,
    repoDir,
    dataDir: join(repoDir, "data"),
    stdoutIsTerminal: isTTY === true,
    out,
    err,
  });
}

// No process.exit: the process ends when nothing is left to do, so all output is written.
process.exitCode = await main();
