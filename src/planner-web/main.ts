// Entry for `finance:web`: `node --disable-sigusr1 src/planner-web/main.ts` (SPEC § Startup, plan D12). Runs on
// Node's native type stripping without a build step. Imports in src use `.js` specifiers, so a resolve hook
// retries a failed relative `.js` specifier with `.ts`. Only Node's own modules are imported statically, so the
// start check comes first and the hook is in place before the module graph loads; demo-main.ts repeats both for
// the same reason.

import { randomBytes } from "node:crypto";
import { registerHooks } from "node:module";
import { join } from "node:path";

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

  const { runPlannerWeb } = await import("./run.js");

  const repoDir = join(import.meta.dirname, "..", "..");

  return runPlannerWeb({
    env: process.env,
    dataDir: join(repoDir, "data"),
    repoDir,
    stdoutIsTerminal: process.stdout.isTTY,
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
    stopped,
    now: () => Date.now(),
    randomBytes: (n) => randomBytes(n),
  });
}

process.exitCode = await main();
