// T178 consent command: the property tests of § Invariants of this section (src/consent-command/SPEC.md § Login on the SB1
// route) with the command `give` in the sequences, when a `give` is stopped or meets an exception at any point, or a
// process ends after any one request or save. What holds is checked by `play` (tests/helpers/consent-sb1-sequences.ts).
// Deterministic: a fixed seed.
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  newCounts,
  planWith,
  play,
  type StoreHooks,
  storeWith,
} from "../../tests/helpers/consent-sb1-sequences.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
import type * as StoreModule from "../store/index.js";

const hooks = vi.hoisted((): StoreHooks => ({ wrap: null, opened: [] }));
vi.mock("../store/index.js", async (original) => {
  const real = await original<typeof StoreModule>();
  // Looked up at each call: the helper itself loads this module.
  const openStore: typeof real.openStore = (o) => storeWith(hooks, real.openStore)(o);
  return { ...real, openStore };
});

afterEach(() => {
  hooks.wrap = null;
  removeTempDirs();
});

const SLOW = 180_000;

describe("Invariants of the stored access with give, in sequences of two processes", () => {
  it(
    "hold after a stop or an exception at any point of give, and after a process that ends at any one request or save",
    async () => {
      const seen = newCounts();
      const plan = planWith("stop", "stop", "throw", "crash-request", "crash-save");
      await fc.assert(
        fc.asyncProperty(plan, async (p) => {
          await play(p, seen, hooks);
        }),
        { seed: 178_002, numRuns: 600 },
      );
      for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
    },
    SLOW,
  );
});
