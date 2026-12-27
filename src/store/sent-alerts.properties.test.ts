// T109 sent alerts: property tests (src/store/SPEC.md § Invariants › Sent alerts (property tests, T109)). A
// model test against an in-memory revision and list, also with the store closed and reopened; revisions grow by 1
// and never come back; a list that is not strictly ascending is refused; and a stored blob opens only with its
// own key and revision. Deterministic: the fixed seed of tests/helpers/scenarios.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectError,
  expectRejects,
  freshStore,
  installGuards,
  keyK,
  keyK2,
  okOf,
  openOk,
  optionsFor,
  removeTempDirs,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { alertRow, openAlerts } from "../../tests/helpers/sent-alerts.js";
import type { SentAlerts, Store } from "./index.js";

installGuards();

/** Property runs open real SQLite files; they get an explicit time limit (as in T059). */
const SLOW = 120_000;

/** Any string: forms like those of alerts, any text, and any code units, so lone surrogates too. */
const key = fc.oneof(
  fc.constantFrom("", "consent-ended:c1", "consent-ending:14:c1", "consent-ending:3:c1", "other:x"),
  fc.string({ maxLength: 12 }),
  fc
    .array(fc.integer({ min: 0, max: 0xffff }), { maxLength: 4 })
    .map((units) => String.fromCharCode(...units)),
);

const byCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Any valid list, the empty one included. */
const validList = fc
  .uniqueArray(key, { maxLength: 8 })
  .map((keys): readonly string[] => [...keys].sort(byCodeUnits));

const isAscending = (keys: readonly string[]): boolean =>
  keys.every((k, i) => i === 0 || (keys[i - 1] ?? "") < k);

/** Any array of strings that is not strictly ascending: two swapped, one repeated, or any order. */
const badList = fc
  .oneof(
    fc.array(key, { minLength: 2, maxLength: 8 }),
    validList.map((keys) => [...keys].reverse()),
    validList.map((keys) => [...keys, ...keys.slice(-1)]),
  )
  .filter((keys) => !isAscending(keys));

/** `off` is added to the stored revision: 0 (the usual case) fits, anything else is a conflict. */
type Op =
  | { readonly op: "save"; readonly off: number; readonly keys: readonly string[] }
  | { readonly op: "get" }
  | { readonly op: "reopen" };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      op: fc.constant("save" as const),
      off: fc.oneof(
        { weight: 3, arbitrary: fc.constant(0) },
        { weight: 2, arbitrary: fc.constantFrom(-2, -1, 1, 2, Number.MAX_SAFE_INTEGER) },
      ),
      keys: validList,
    }),
  },
  { weight: 2, arbitrary: fc.constant({ op: "get" as const }) },
  { weight: 1, arbitrary: fc.constant({ op: "reopen" as const }) },
);

/** Runs `f` with a fresh store and removes its directory, also when a property run fails. */
async function withStore(f: (s: { dir: string; path: string; store: Store }) => Promise<void>) {
  try {
    const fresh = await freshStore();
    await f(fresh);
    fresh.store.close();
  } finally {
    removeTempDirs();
  }
}

describe("Invariant: model test of get and save against an in-memory revision and list, with reopening", () => {
  it(
    "every result equals the model's, and a failed save changes no row",
    async () => {
      const seen = { saved: 0, conflict: 0, get: 0, reopen: 0 };
      await fc.assert(
        fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 20 }), async (ops) => {
          await withStore(async ({ dir, path, store: first }) => {
            let store = first;
            let model: SentAlerts = { revision: 0, keys: [] };
            for (const o of ops) {
              if (o.op === "reopen") {
                store.close();
                store = await openOk(optionsFor(dir));
                seen.reopen += 1;
              } else if (o.op === "get") {
                expect(await store.sentAlerts.get()).toStrictEqual({ ok: true, value: model });
                seen.get += 1;
              } else {
                const revision = Math.min(
                  Number.MAX_SAFE_INTEGER,
                  Math.max(0, model.revision + o.off),
                );
                const before = dumpStore(path);
                const result = await store.sentAlerts.save(revision, o.keys);
                if (revision === model.revision) {
                  model = { revision: revision + 1, keys: o.keys };
                  expect(result).toStrictEqual({ ok: true, value: model.revision });
                  seen.saved += 1;
                } else {
                  expectError(result, { kind: "revision-conflict" });
                  expect(dumpStore(path)).toEqual(before);
                  seen.conflict += 1;
                }
              }
            }
            expect(await store.sentAlerts.get()).toStrictEqual({ ok: true, value: model });
            store.close();
          });
        }),
        { numRuns: 40 },
      );
      for (const [what, n] of Object.entries(seen)) expect(n, what).toBeGreaterThan(0);
    },
    SLOW,
  );
});

describe("Invariant: the revision grows by exactly 1 per save, and a replaced revision is never accepted again", () => {
  it(
    "after any number of saves, also of an empty or an equal list, every earlier revision gives revision-conflict",
    async () => {
      const seen = { empty: 0, equal: 0 };
      const lists = fc.array(fc.oneof(validList, fc.constant([])), { minLength: 1, maxLength: 8 });
      await fc.assert(
        fc.asyncProperty(lists, async (all) => {
          await withStore(async ({ path, store }) => {
            const a = store.sentAlerts;
            for (const [i, keys] of all.entries()) {
              if (keys.length === 0) seen.empty += 1;
              if (i > 0 && JSON.stringify(all[i - 1]) === JSON.stringify(keys)) seen.equal += 1;
              expect(await a.save(i, keys)).toStrictEqual({ ok: true, value: i + 1 });
              const row = alertRow(path);
              for (let old = 0; old <= i; old += 1)
                expectError(await a.save(old, ["other:late"]), { kind: "revision-conflict" });
              expect(alertRow(path)).toEqual(row);
              expect(okOf(await a.get())).toStrictEqual({ revision: i + 1, keys });
            }
          });
        }),
        { numRuns: 25 },
      );
      for (const [what, n] of Object.entries(seen)) expect(n, what).toBeGreaterThan(0);
    },
    SLOW,
  );
});

describe("Invariant: an array of strings that is not strictly ascending is refused", () => {
  it(
    "save rejects with RangeError, without and with a stored list, and the stored row stays as it is",
    async () => {
      const seen = { repeated: 0, unsorted: 0 };
      await fc.assert(
        fc.asyncProperty(badList, validList, async (bad, good) => {
          if (new Set(bad).size < bad.length) seen.repeated += 1;
          else seen.unsorted += 1;
          await withStore(async ({ path, store }) => {
            const a = store.sentAlerts;
            const empty = dumpStore(path);
            await expectRejects(a.save(0, bad), RangeError);
            expect(dumpStore(path)).toEqual(empty);
            okOf(await a.save(0, good));
            const row = alertRow(path);
            await expectRejects(a.save(1, bad), RangeError);
            expect(alertRow(path)).toEqual(row);
          });
        }),
        { numRuns: 40 },
      );
      for (const [what, n] of Object.entries(seen)) expect(n, what).toBeGreaterThan(0);
    },
    SLOW,
  );
});

describe("Invariant: a stored blob opens only with its own key and revision", () => {
  /** The shortest JSON text that the blob is searched for: a shorter one can occur in it by chance. */
  const SEARCHED_BYTES = 16;

  it(
    "for any list: another key or revision does not open it, and it does not contain a JSON text of 16 bytes or more",
    async () => {
      const seen = { searched: 0, short: 0 };
      await fc.assert(
        fc.asyncProperty(validList, fc.integer({ min: 1, max: 3 }), async (keys, saves) => {
          await withStore(async ({ path, store }) => {
            for (let i = 0; i < saves; i += 1) okOf(await store.sentAlerts.save(i, keys));
            const { revision, blob } = alertRow(path);
            expect(revision).toBe(saves);
            const json = Buffer.from(JSON.stringify(keys), "utf8");
            expect(openAlerts(keyK(), revision, blob)).toBe(json.toString("utf8"));
            expect(openAlerts(keyK2(), revision, blob)).toBeNull();
            for (const other of [revision - 1, revision + 1, revision * 10])
              expect(openAlerts(keyK(), other, blob), String(other)).toBeNull();
            if (json.length >= SEARCHED_BYTES) {
              expect(blob.includes(json)).toBe(false);
              seen.searched += 1;
            } else seen.short += 1;
          });
        }),
        { numRuns: 40 },
      );
      for (const [what, n] of Object.entries(seen)) expect(n, what).toBeGreaterThan(0);
    },
    SLOW,
  );
});
