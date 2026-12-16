// Entry for `finance:web`: `node src/planner-web/main.ts` (SPEC § Startup, plan D12). Runs on Node's native
// type stripping without a build step. Imports in src use `.js` specifiers, so a resolve hook retries a
// failed relative `.js` specifier with `.ts`. Only Node's own modules are imported statically, so the hook
// is in place before the module graph loads; demo-main.ts repeats it for the same reason.

import { randomBytes } from "node:crypto";
import { registerHooks } from "node:module";
import { join } from "node:path";

const JS = ".js";
const TS = ".ts";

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

const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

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

process.exitCode = await runPlannerWeb({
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
