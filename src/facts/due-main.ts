// Entry for `facts:due`: `node src/facts/due-main.ts` (plan D5). Runs on Node's native type stripping
// without a build step. Imports in src use `.js` specifiers, so a resolve hook retries a failed
// relative `.js` specifier with `.ts`. Only node:module is imported statically, so the hook is in place
// before the module graph loads.

import { registerHooks } from "node:module";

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

const { runFactsDue } = await import("./index.js");

process.exitCode = runFactsDue({
  dataDir: "data",
  env: process.env,
  now: () => new Date(),
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
});
