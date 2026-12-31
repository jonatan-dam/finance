// Entry for `finance:import`: `node --disable-sigusr1 src/import-command/main.ts` (SPEC § Entry file, T081). Runs on
// Node's native type stripping without a build step. Only Node's own modules are imported statically: the rest of
// the app is loaded after the start checks, the signal handlers and the resolve hook are in place.

import { randomBytes } from "node:crypto";
import { registerHooks } from "node:module";
import { join } from "node:path";

const NEEDED_FLAG = "--disable-sigusr1";
const UNSAFE_VARIABLES = ["NODE_TLS_REJECT_UNAUTHORIZED", "NODE_DEBUG"] as const;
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
  err(`finance import: ${text}`);
};

/** Retries a failed relative `.js` specifier with `.ts`, as src/push-command/main.ts does. */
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

/** Loads the command and the HTTP client; null when a file or package cannot be loaded. */
async function load() {
  try {
    const { runImportCommand } = await import("./index.js");
    const { createHttpClient } = await import("../adapters/enable-banking/index.js");
    return { runImportCommand, createHttpClient };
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
  // The first can turn off the check of certificates, the second can print the paths of requests (T082). Any value
  // is refused, also an empty text. The line never tells which one is set, nor its value.
  if (UNSAFE_VARIABLES.some((name) => process.env[name] !== undefined)) {
    problem(`unset ${UNSAFE_VARIABLES.join(" and ")}`);
    return 1;
  }

  // Without a listener, a closed output ends the process in the middle of the run.
  const ignore = (): void => undefined;
  process.stdout.on("error", ignore);
  process.stderr.on("error", ignore);

  // The handlers are never removed: the account that has started is always finished.
  let stopRequested = false;
  const stop = (): void => {
    stopRequested = true;
  };
  for (const signal of STOP_SIGNALS) process.on(signal, stop);

  resolveTypeScript();
  const loaded = await load();
  if (loaded === null) {
    problem("unexpected error");
    return 1;
  }

  const repoDir = join(import.meta.dirname, "..", "..");
  return loaded.runImportCommand({
    args: process.argv.slice(2),
    env: process.env,
    repoDir,
    factsPath: join(repoDir, "data", "facts.json"),
    out,
    err,
    stopped: () => stopRequested,
    now: () => new Date(),
    sleep: (ms) =>
      new Promise((resolve) => {
        setTimeout(resolve, ms);
      }),
    http: loaded.createHttpClient(globalThis.fetch),
    randomBytes: (count) => randomBytes(count),
  });
}

const code = await main();
// process.exit, because a timed-out request can keep the process alive for long. It drops output that still waits,
// so both outputs are written first.
await Promise.all([written(process.stdout), written(process.stderr)]);
process.exit(code);
