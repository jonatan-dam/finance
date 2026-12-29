// T128 loan balances: property tests (src/store/SPEC.md § Invariants › Loan balances (property tests, T128)). A
// model test against an in-memory map, also with the store closed and reopened; rows are only added, with numbers
// without gaps; a call that fails or rejects changes nothing; and a stored blob opens only with its own key, loan
// id and number. Deterministic: the fixed seed of tests/helpers/scenarios.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { loanRow, loanRows, openEntry } from "../../tests/helpers/loan-balances.js";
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
} from "../../tests/helpers/scenarios.js";
import type { Store } from "./index.js";

installGuards();

/** Property runs open real SQLite files; they get an explicit time limit (as in T059). */
const SLOW = 120_000;

const LOAN_IDS = ["loan-a", "loan-b", "0"] as const;
const loanId = fc.constantFrom(...LOAN_IDS);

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

type Op =
  | { readonly op: "add"; readonly loanId: string; readonly document: unknown }
  | { readonly op: "list"; readonly loanId: string }
  | { readonly op: "reopen" }
  /** An `add` while another connection holds the write lock. */
  | { readonly op: "locked"; readonly loanId: string; readonly document: unknown }
  | { readonly op: "badId"; readonly loanId: string; readonly document: unknown }
  | { readonly op: "badDocument"; readonly loanId: string };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 6, arbitrary: fc.record({ op: fc.constant("add" as const), loanId, document }) },
  { weight: 3, arbitrary: fc.record({ op: fc.constant("list" as const), loanId }) },
  { weight: 1, arbitrary: fc.constant({ op: "reopen" as const }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant("locked" as const), loanId, document }) },
  {
    weight: 1,
    arbitrary: fc.record({
      op: fc.constant("badId" as const),
      loanId: fc.constantFrom("", "Loan-A", "-a"),
      document,
    }),
  },
  { weight: 1, arbitrary: fc.record({ op: fc.constant("badDocument" as const), loanId }) },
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

describe("Invariant: model test of list and add against an in-memory map, with reopening", () => {
  it(
    "every result equals the model's; an add adds exactly one row with the next number and changes no other; every other call changes no row",
    async () => {
      const seen = { add: 0, list: 0, reopen: 0, locked: 0, badId: 0, badDocument: 0 };
      await fc.assert(
        fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 20 }), async (ops) => {
          await withStore(async ({ dir, path, store: first }) => {
            let store = first;
            const model = new Map<string, unknown[]>();
            const modelOf = (id: string) => model.get(id) ?? [];
            for (const o of ops) {
              seen[o.op] += 1;
              const before = dumpStore(path);
              if (o.op === "add") {
                const rows = loanRows(path);
                expect(await store.loanBalances.add(o.loanId, o.document)).toStrictEqual({
                  ok: true,
                  value: null,
                });
                model.set(o.loanId, [...modelOf(o.loanId), viaJson(o.document)]);
                const number = modelOf(o.loanId).length;
                const isNew = (r: (typeof rows)[number]) =>
                  r.loanId === o.loanId && r.number === number;
                const after = loanRows(path);
                expect(after).toHaveLength(rows.length + 1);
                expect(after.filter((r) => !isNew(r))).toEqual(rows);
                continue;
              }
              if (o.op === "list")
                expect(await store.loanBalances.list(o.loanId)).toStrictEqual({
                  ok: true,
                  value: modelOf(o.loanId),
                });
              else if (o.op === "reopen") {
                store.close();
                store = await openOk(optionsFor(dir, { busyTimeoutMs: 0 }));
              } else if (o.op === "locked") {
                const other = rawDb(path);
                other.exec("BEGIN IMMEDIATE");
                const result = await store.loanBalances.add(o.loanId, o.document);
                other.exec("ROLLBACK");
                other.close();
                expectError(result, { kind: "storage" });
              } else if (o.op === "badId")
                await expectRejects(store.loanBalances.add(o.loanId, o.document), RangeError);
              else await expectRejects(store.loanBalances.add(o.loanId, undefined), TypeError);
              expect(dumpStore(path)).toEqual(before);
            }
            for (const id of LOAN_IDS) {
              expect(okOf(await store.loanBalances.list(id))).toStrictEqual(modelOf(id));
              expect(loanRows(path, id).map((r) => r.number)).toEqual(
                modelOf(id).map((_, i) => i + 1),
              );
            }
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

describe("Invariant: a stored blob opens only with its own key, loan id and number", () => {
  it(
    "for any document: it opens with them and holds the JSON text; another key, loan id or number does not open it",
    async () => {
      await fc.assert(
        fc.asyncProperty(document, loanId, fc.integer({ min: 1, max: 12 }), async (d, id, n) => {
          await withStore(async ({ path, store }) => {
            for (let i = 0; i < n; i += 1) okOf(await store.loanBalances.add(id, d));
            const { blob } = loanRow(path, id, n);
            expect(openEntry(keyK(), id, n, blob)).toBe(JSON.stringify(d));
            expect(openEntry(keyK2(), id, n, blob)).toBeNull();
            for (const other of LOAN_IDS.filter((x) => x !== id))
              expect(openEntry(keyK(), other, n, blob), other).toBeNull();
            for (const other of [n - 1, n + 1, n * 10])
              expect(openEntry(keyK(), id, other, blob), String(other)).toBeNull();
          });
        }),
        { numRuns: 30 },
      );
    },
    SLOW,
  );
});
