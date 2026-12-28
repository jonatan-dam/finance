// Entry for `finance:restore`: `node --disable-sigusr1 src/backup-command/restore-main.ts <name of the backup>` (SPEC
// § Entry file of the restore, T122). Runs on Node's native type stripping without a build step. Only Node's own modules
// are imported statically: the rest of the app is loaded after the start checks and the resolve hook are in place.
// A program of its own, never a mode of main.ts, so a scheduler that starts the backup can never start a restore.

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
  err(`finance restore: ${text}`);
};

/** Retries a failed relative `.js` specifier with `.ts`, as main.ts does. */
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

  // No signal handler: a signal ends the process at once. A file under the name of the store is always complete, but the
  // signal can come after it exists and before a line says so. At most a temporary file stays in the directory of the
  // store; it holds what the store holds, and it does not stop a next restore.

  resolveTypeScript();
  const loaded = await load();
  if (loaded === null) {
    problem("unexpected error");
    return 1;
  }

  return loaded.runRestoreCommand({
    args: process.argv.slice(2),
    env: process.env,
    // From the location of this file, never from the working directory.
    repoDir: join(import.meta.dirname, "..", ".."),
    out,
    err,
  });
}

// No process.exit: the process ends when nothing is left to do, so all output is written.
process.exitCode = await main();
