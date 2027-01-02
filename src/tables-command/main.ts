// Entry for `finance:tables`: `node --disable-sigusr1 src/tables-command/main.ts` (SPEC § Entry file, T208). Runs on
// Node's native type stripping without a build step. Only Node's own modules are imported statically: the rest of
// the app is loaded after the start checks, the output listeners and the resolve hook are in place.

import { registerHooks } from "node:module";
import { join } from "node:path";

const NEEDED_FLAG = "--disable-sigusr1";
const UNSAFE_VARIABLES = ["NODE_TLS_REJECT_UNAUTHORIZED", "NODE_DEBUG"] as const;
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
  err(`finance tables: ${text}`);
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
  // The first can turn off the check of certificates, the second can print addresses. Any value is refused, also an
  // empty text. The line never tells which one is set, nor its value.
  if (UNSAFE_VARIABLES.some((name) => process.env[name] !== undefined)) {
    problem(`unset ${UNSAFE_VARIABLES.join(" and ")}`);
    return 1;
  }

  // Without a listener, a closed output ends the process with exit code 1, also after a download that was stored.
  const ignore = (): void => undefined;
  process.stdout.on("error", ignore);
  process.stderr.on("error", ignore);

  // No signal handler: a signal ends the process at once, and leaves at most a temporary file, never an incomplete
  // file under the final name (SPEC § Stop signal and longest time).

  resolveTypeScript();
  const loaded = await load();
  if (loaded === null) {
    problem("unexpected error");
    return 1;
  }

  // From the location of this file, never from the working directory.
  const repoDir = join(import.meta.dirname, "..", "..");
  return loaded.runTablesCommand({
    args: process.argv.slice(2),
    env: process.env,
    repoDir,
    factsPath: join(repoDir, "data", "facts.json"),
    // The function itself, never a wrapper: nothing here may change an option of the connection.
    fetch: globalThis.fetch,
    out,
    err,
  });
}

const code = await main();
// process.exit, because a connection that the server keeps open can keep the process alive. It drops output that
// still waits, so both outputs are written first.
await Promise.all([written(process.stdout), written(process.stderr)]);
process.exit(code);
