// Entry for `finance:demo`: `node --disable-sigusr1 src/planner-web/demo-main.ts` (SPEC § Startup, plan D12). It
// repeats the start check, the resolve hook and the signal handling of main.ts, because a shared file could not be
// imported before the hook is in place. It passes no environment on: the demo never sees the instance's paths.

import { randomBytes } from "node:crypto";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve as absolute } from "node:path";

const NEEDED_FLAG = "--disable-sigusr1";
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const JS = ".js";
const TS = ".ts";

async function main(): Promise<0 | 1> {
  // First of all: without the flag, SIGUSR1 opens the inspector (ADR 0017). NODE_OPTIONS does not count.
  if (!process.execArgv.includes(NEEDED_FLAG)) {
    process.stderr.write(`finance: start Node.js with ${NEEDED_FLAG}\n`);
    return 1;
  }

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

  /** Resolves at the first stop signal. The handlers are then gone, so a second one ends the process. */
  const stopped = new Promise<void>((resolve) => {
    const stop = (): void => {
      for (const signal of STOP_SIGNALS) process.off(signal, stop);
      resolve();
    };
    for (const signal of STOP_SIGNALS) process.on(signal, stop);
  });

  const { runDemo } = await import("./demo.js");

  const repoDir = join(import.meta.dirname, "..", "..");

  return runDemo({
    dataDir: join(repoDir, "data"),
    repoDir,
    tempRoot: absolute(tmpdir()),
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
    stopped,
    now: () => Date.now(),
    randomBytes: (n) => randomBytes(n),
  });
}

process.exitCode = await main();
