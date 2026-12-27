// T052 Work folder: the invariants of src/actual-sync/SPEC.md § Invariants, "Property tests for the work
// folder". fast-check runs with the fixed seed of tests/helpers/money.ts and fewer runs, because each one
// works on a real directory.
import { existsSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { basename, join } from "node:path";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed (fc.configureGlobal)
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  installCleanup,
  LOCK,
  makePlace,
  openAt,
  openElsewhere,
  optionsOf,
  type OtherProcess,
  PATIENCE_MS,
  put,
  RUN_NAME,
  startProcess,
  tree,
  without,
} from "../../tests/helpers/work-folder.js";
import { openWorkFolder, type WorkFolder } from "./index.js";

installCleanup();

/** What stands at one name in the work directory. */
type Item = { readonly kind: "file" | "link" | "directory"; readonly nested: readonly string[] };

const itemName = fc.oneof(
  { weight: 3, arbitrary: fc.stringMatching(/^actual-run-[0-9a-f]{32}$/) },
  { weight: 2, arbitrary: fc.stringMatching(/^actual-run-[0-9a-f]{30,34}$/) },
  { weight: 1, arbitrary: fc.stringMatching(/^actual-run-[0-9A-F]{32}$/) },
  { weight: 1, arbitrary: fc.stringMatching(/^[a-z]{1,8}-run-[0-9a-f]{32}$/) },
  { weight: 1, arbitrary: fc.stringMatching(/^[a-z][a-z0-9.-]{0,11}$/) },
);

const item: fc.Arbitrary<Item> = fc.record({
  kind: fc.oneof(
    { weight: 3, arbitrary: fc.constant("directory" as const) },
    { weight: 1, arbitrary: fc.constantFrom("file" as const, "link" as const) },
  ),
  // Directories and files have different names, so that they never collide.
  nested: fc.uniqueArray(fc.stringMatching(/^(d[0-3]\/){0,3}(f[0-3]|e[0-3]\/)$/), { maxLength: 6 }),
});

const contents = fc.uniqueArray(fc.tuple(itemName, item), {
  maxLength: 7,
  selector: ([name]) => name,
});

describe("invariant: after a successful open, the new folder is the only run folder, and the rest is unchanged", () => {
  it("for any content of the work directory", () => {
    fc.assert(
      fc.property(contents, (items) => {
        const place = makePlace();
        const outside = join(place.root, "outside");
        put(outside, { "data.txt": "invented, keep" });
        for (const [name, { kind, nested }] of items) {
          const path = join(place.workDir, name);
          if (kind === "link") symlinkSync(outside, path);
          else if (kind === "file") put(place.workDir, { [name]: "invented" });
          else {
            put(path, Object.fromEntries(nested.map((n) => [n, `invented ${n}`])));
            symlinkSync(outside, join(path, "to-outside"));
          }
        }
        const before = tree(place.root);
        const folder = openAt(place);
        const run = basename(folder.path);
        const leftovers = items
          .filter(([name, { kind }]) => kind === "directory" && RUN_NAME.test(name))
          .map(([name]) => `work/${name}`);
        expect(run).toMatch(RUN_NAME);
        expect(readdirSync(folder.path)).toEqual([]);
        const unchanged = without(before, ...leftovers);
        expect(without(tree(place.root), `work/${LOCK}`, `work/${run}`)).toEqual(unchanged);
        expect(folder.remove()).toStrictEqual({ ok: true, value: null });
        expect(without(tree(place.root), `work/${LOCK}`)).toEqual(unchanged);
        rmSync(place.root, { recursive: true });
      }),
      { numRuns: 80 },
    );
  });
});

type Step =
  | { readonly do: "open"; readonly by: "this" | "other" }
  /** Calls `remove` of a folder opened earlier, also one that was removed before. */
  | { readonly do: "remove"; readonly pick: number }
  /** Ends the other process without `remove`. */
  | { readonly do: "end other" };

const steps: fc.Arbitrary<Step[]> = fc.array(
  fc.oneof(
    {
      weight: 8,
      arbitrary: fc.record({
        do: fc.constant("open" as const),
        by: fc.constantFrom("this" as const, "other" as const),
      }),
    },
    { weight: 6, arbitrary: fc.record({ do: fc.constant("remove" as const), pick: fc.nat(20) }) },
    { weight: 1, arbitrary: fc.constant({ do: "end other" as const }) },
  ),
  { minLength: 2, maxLength: 14 },
);

/** A folder that was opened; `remove` is null once its process has ended. */
type Opened = { readonly path: string; readonly by: "this" | "other"; remove: Remove | null };
type Remove = () => Promise<object>;

describe("invariant: at most one folder is open at a time", { timeout: 4 * PATIENCE_MS }, () => {
  it("for any sequence of opening, removing and leaving folders open, in two processes", async () => {
    let other: OtherProcess = await startProcess();

    async function open(by: "this" | "other", place: ReturnType<typeof makePlace>) {
      if (by === "this") {
        const result = openWorkFolder(optionsOf(place));
        if (!result.ok) return result;
        const folder: WorkFolder = result.value;
        return { ok: true, path: folder.path, remove: () => Promise.resolve(folder.remove()) };
      }
      const reply = await other.ask({ do: "open", options: optionsOf(place) });
      if (!("ok" in reply) || !reply.ok || reply.path === undefined) return reply;
      const { path } = reply;
      return { ok: true, path, remove: () => other.ask({ do: "remove", path }) };
    }

    await fc.assert(
      fc.asyncProperty(steps, async (list) => {
        const place = makePlace();
        const folders: Opened[] = [];
        let current: Opened | null = null;
        for (const step of list) {
          if (step.do === "open") {
            const result = await open(step.by, place);
            if (current) expect(result).toEqual({ ok: false, error: "busy" });
            else {
              if (!("path" in result) || !("remove" in result))
                throw new Error(`expected an open work folder, got ${JSON.stringify(result)}`);
              current = { path: result.path, by: step.by, remove: result.remove };
              folders.push(current);
              put(current.path, { "data.txt": "invented" });
            }
          } else if (step.do === "remove") {
            const callable = folders.filter(({ remove }) => remove !== null);
            const folder = callable[step.pick % Math.max(callable.length, 1)];
            if (!folder?.remove) continue;
            expect(await folder.remove()).toMatchObject({ ok: true });
            expect(existsSync(folder.path)).toBe(false);
            if (folder === current) current = null;
          } else {
            await other.exit();
            other = await startProcess();
            for (const folder of folders) if (folder.by === "other") folder.remove = null;
            if (current?.by === "other") current = null;
          }
          if (current) {
            const runs = readdirSync(place.workDir).filter((name) => RUN_NAME.test(name));
            expect(runs).toEqual([basename(current.path)]);
            expect(readdirSync(current.path)).toEqual(["data.txt"]);
          }
        }
        if (current) expect(await openElsewhere(place)).toBe("busy");
      }),
      { numRuns: 30 },
    );
  });
});
