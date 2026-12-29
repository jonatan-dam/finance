// T137 investment entries: property tests (src/store/SPEC.md § Invariants › Investment entries (property tests, T137)).
// A model test against an in-memory list, also with the store closed and reopened; rows are only added, with numbers
// without gaps; a call that fails or rejects changes nothing, whatever the position of the document that caused it;
// and a stored blob opens only with its own key and number. Deterministic: the fixed seed of tests/helpers/scenarios.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  investmentRow,
  investmentRows,
  openInvestment,
} from "../../tests/helpers/investment-entries.js";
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
  rawDb,
  removeTempDirs,
  withRaw,
} from "../../tests/helpers/scenarios.js";
import type { Store } from "./index.js";

installGuards();

/** Property runs open real SQLite files; they get an explicit time limit (as in T059). */
const SLOW = 120_000;

/** Any document that `JSON.stringify` writes, also one whose JSON drops or replaces a value. */
const document = fc.oneof(
  { weight: 4, arbitrary: fc.jsonValue() },
  {
    weight: 1,
    arbitrary: fc.record({
      a: fc.constantFrom(undefined, Number.NaN, -0),
      b: fc.string({ unit: "binary", maxLength: 8 }),
    }),
  },
);

const viaJson = (d: unknown): unknown => JSON.parse(JSON.stringify(d)) as unknown;

/** The documents of one call, and the position of the one that makes the call fail. */
const callWithPosition = fc
  .array(document, { minLength: 1, maxLength: 5 })
  .chain((documents) =>
    fc.record({ documents: fc.constant(documents), at: fc.nat(documents.length - 1) }),
  );

type Op =
  | { readonly op: "add"; readonly documents: readonly unknown[] }
  | { readonly op: "list" }
  | { readonly op: "reopen" }
  /** An `add` while another connection holds the write lock. */
  | { readonly op: "locked"; readonly documents: readonly unknown[] }
  /** An `add` while a trigger refuses the row of the document at `at`. */
  | { readonly op: "refused"; readonly documents: readonly unknown[]; readonly at: number }
  /** An `add` with `undefined` in place of the document at `at`. */
  | { readonly op: "bad"; readonly documents: readonly unknown[]; readonly at: number };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      op: fc.constant("add" as const),
      documents: fc.array(document, { maxLength: 5 }),
    }),
  },
  { weight: 3, arbitrary: fc.constant({ op: "list" as const }) },
  { weight: 1, arbitrary: fc.constant({ op: "reopen" as const }) },
  {
    weight: 1,
    arbitrary: fc.record({
      op: fc.constant("locked" as const),
      documents: fc.array(document, { maxLength: 5 }),
    }),
  },
  { weight: 1, arbitrary: callWithPosition.map((call) => ({ op: "refused" as const, ...call })) },
  { weight: 1, arbitrary: callWithPosition.map((call) => ({ op: "bad" as const, ...call })) },
);

/** Runs `f` with a fresh store and removes its directory, also when a property run fails. */
async function withStore(f: (s: { dir: string; path: string; store: Store }) => Promise<void>) {
  try {
    const fresh = await freshStore({ busyTimeoutMs: 0 });
    await f(fresh);
    fresh.store.close();
  } finally {
    removeTempDirs();
  }
}

describe("Invariant: model test of list and add against an in-memory list, with reopening", () => {
  it(
    "every result equals the model's; an add adds as many rows as documents, with the next numbers, and changes no other; every other call changes no row",
    async () => {
      const seen = { add: 0, list: 0, reopen: 0, locked: 0, refused: 0, bad: 0 };
      const sizes = new Set<number>();
      await fc.assert(
        fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 20 }), async (ops) => {
          await withStore(async ({ dir, path, store: first }) => {
            let store = first;
            const model: unknown[] = [];
            for (const o of ops) {
              seen[o.op] += 1;
              const before = dumpStore(path);
              if (o.op === "add") {
                sizes.add(o.documents.length);
                const rows = investmentRows(path);
                expect(await store.investmentEntries.add(o.documents)).toStrictEqual({
                  ok: true,
                  value: null,
                });
                model.push(...o.documents.map(viaJson));
                const after = investmentRows(path);
                expect(after.slice(0, rows.length)).toEqual(rows);
                expect(after.map((r) => r.number)).toEqual(model.map((_, i) => i + 1));
                continue;
              }
              if (o.op === "list")
                expect(await store.investmentEntries.list()).toStrictEqual({
                  ok: true,
                  value: model,
                });
              else if (o.op === "reopen") {
                store.close();
                store = await openOk(optionsFor(dir, { busyTimeoutMs: 0 }));
              } else if (o.op === "locked") {
                const other = rawDb(path);
                other.exec("BEGIN IMMEDIATE");
                const result = await store.investmentEntries.add(o.documents);
                other.exec("ROLLBACK");
                other.close();
                expectError(result, { kind: "storage" });
              } else if (o.op === "refused") {
                const number = model.length + 1 + o.at;
                withRaw(path, (db) => {
                  db.exec(
                    `CREATE TRIGGER refuse_one BEFORE INSERT ON investment_entries
                     WHEN NEW.number = ${String(number)}
                     BEGIN SELECT RAISE(ABORT, 'synthetic refusal'); END`,
                  );
                });
                const result = await store.investmentEntries.add(o.documents);
                withRaw(path, (db) => {
                  db.exec("DROP TRIGGER refuse_one");
                });
                expectError(result, { kind: "storage" });
              } else {
                const documents = o.documents.map((d, i) => (i === o.at ? undefined : d));
                await expectRejects(store.investmentEntries.add(documents), TypeError);
              }
              expect(dumpStore(path)).toEqual(before);
            }
            expect(okOf(await store.investmentEntries.list())).toStrictEqual(model);
            store.close();
          });
        }),
        { numRuns: 40 },
      );
      for (const [what, n] of Object.entries(seen)) expect(n, what).toBeGreaterThan(0);
      expect([...sizes].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    },
    SLOW,
  );
});

describe("Invariant: a stored blob opens only with its own key and number", () => {
  it(
    "for any document: it opens with them and holds the JSON text; another key or number does not open it",
    async () => {
      await fc.assert(
        fc.asyncProperty(document, fc.integer({ min: 1, max: 12 }), async (d, n) => {
          await withStore(async ({ path, store }) => {
            okOf(await store.investmentEntries.add(Array.from({ length: n }, () => d)));
            const { blob } = investmentRow(path, n);
            expect(openInvestment(keyK(), n, blob)).toBe(JSON.stringify(d));
            expect(openInvestment(keyK2(), n, blob)).toBeNull();
            for (const other of [n - 1, n + 1, n * 10])
              expect(openInvestment(keyK(), other, blob), String(other)).toBeNull();
          });
        }),
        { numRuns: 30 },
      );
    },
    SLOW,
  );
});
