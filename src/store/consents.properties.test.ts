// T071 consents: property tests (src/store/SPEC.md § Invariants › Consents (property test, T070)). A model test
// against an in-memory map, also with the store closed and reopened; revisions grow by 1 and never come back;
// and a stored blob opens only with its own key, bank id and revision. Deterministic: the fixed seed of
// tests/helpers/scenarios.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { consentRow, consentRows, openConsent } from "../../tests/helpers/consents.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  freshStore,
  installGuards,
  keyK,
  keyK2,
  okOf,
  openOk,
  optionsFor,
  removeTempDirs,
} from "../../tests/helpers/scenarios.js";
import type { ConsentRecord, Store } from "./index.js";

installGuards();

/** Property runs open real SQLite files; they get an explicit time limit (as in T059). */
const SLOW = 120_000;

const BANKS = ["bank-a", "bank-b", "bankb"] as const;
const bank = fc.constantFrom(...BANKS);
const document = fc.jsonValue({ maxDepth: 2 });

/** `off` is added to the stored revision: 0 (the usual case) fits, anything else is a conflict. */
type Op =
  | {
      readonly op: "save";
      readonly bank: string;
      readonly off: number;
      readonly document: unknown;
    }
  | { readonly op: "get"; readonly bank: string }
  | { readonly op: "bankIds" }
  | { readonly op: "reopen" };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      op: fc.constant("save" as const),
      bank,
      off: fc.oneof(
        { weight: 3, arbitrary: fc.constant(0) },
        { weight: 1, arbitrary: fc.integer({ min: -2, max: 2 }) },
      ),
      document,
    }),
  },
  { weight: 2, arbitrary: fc.record({ op: fc.constant("get" as const), bank }) },
  { weight: 1, arbitrary: fc.constant({ op: "bankIds" as const }) },
  { weight: 1, arbitrary: fc.constant({ op: "reopen" as const }) },
);

const NOTHING: ConsentRecord = { revision: 0, document: null };
const stored = (value: unknown): unknown => JSON.parse(JSON.stringify(value)) as unknown;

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

describe("Invariant: model test of get, save and bankIds against an in-memory map, with reopening", () => {
  it(
    "every result equals the model's; a failed save changes no row, and a save changes no other bank's row",
    async () => {
      await fc.assert(
        fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 20 }), async (ops) => {
          await withStore(async ({ dir, path, store: first }) => {
            let store = first;
            const model = new Map<string, ConsentRecord>();
            const modelIds = () => [...model.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
            for (const o of ops) {
              if (o.op === "reopen") {
                store.close();
                store = await openOk(optionsFor(dir));
              } else if (o.op === "bankIds") {
                expect(await store.consents.bankIds()).toEqual({ ok: true, value: modelIds() });
              } else if (o.op === "get") {
                expect(await store.consents.get(o.bank)).toEqual({
                  ok: true,
                  value: model.get(o.bank) ?? NOTHING,
                });
              } else {
                const current = (model.get(o.bank) ?? NOTHING).revision;
                const revision = Math.max(0, current + o.off);
                const before = consentRows(path);
                const result = await store.consents.save(o.bank, revision, o.document);
                if (revision === current) {
                  expect(result).toEqual({ ok: true, value: current + 1 });
                  model.set(o.bank, { revision: current + 1, document: stored(o.document) });
                  const others = (rows: typeof before) => rows.filter((r) => r.bankId !== o.bank);
                  expect(others(consentRows(path))).toEqual(others(before));
                } else {
                  expect(result).toEqual({ ok: false, error: { kind: "revision-conflict" } });
                  expect(consentRows(path)).toEqual(before);
                }
              }
            }
            expect(await store.consents.bankIds()).toEqual({ ok: true, value: modelIds() });
            for (const b of BANKS)
              expect(await store.consents.get(b), b).toEqual({
                ok: true,
                value: model.get(b) ?? NOTHING,
              });
            store.close();
          });
        }),
        { numRuns: 40 },
      );
    },
    SLOW,
  );
});

describe("Invariant: a revision grows by exactly 1 per save, and a replaced revision is never accepted again", () => {
  it(
    "after any number of saves, also of null, every earlier revision gives revision-conflict",
    async () => {
      const documents = fc.array(fc.oneof(document, fc.constant(null)), {
        minLength: 1,
        maxLength: 8,
      });
      await fc.assert(
        fc.asyncProperty(documents, async (docs) => {
          await withStore(async ({ store }) => {
            const c = store.consents;
            for (const [i, doc] of docs.entries()) {
              expect(await c.save("bank-b", i, doc)).toEqual({ ok: true, value: i + 1 });
              for (let old = 0; old <= i; old += 1)
                expect(await c.save("bank-b", old, { late: true })).toEqual({
                  ok: false,
                  error: { kind: "revision-conflict" },
                });
              expect(okOf(await c.get("bank-b"))).toEqual({
                revision: i + 1,
                document: stored(doc),
              });
            }
          });
        }),
        { numRuns: 25 },
      );
    },
    SLOW,
  );
});

describe("Invariant: a stored blob opens only with its own key, bank id and revision", () => {
  it(
    "for any document: it holds the JSON text, and another key, bank id or revision does not open it",
    async () => {
      await fc.assert(
        fc.asyncProperty(document, bank, fc.integer({ min: 1, max: 3 }), async (doc, id, saves) => {
          await withStore(async ({ path, store }) => {
            for (let i = 0; i < saves; i += 1) okOf(await store.consents.save(id, i, doc));
            const { revision, blob } = consentRow(path, id);
            expect(revision).toBe(saves);
            expect(openConsent(keyK(), id, revision, blob)).toBe(JSON.stringify(doc));
            expect(openConsent(keyK2(), id, revision, blob)).toBeNull();
            for (const other of [...BANKS, `${id}-`].filter((b) => b !== id))
              expect(openConsent(keyK(), other, revision, blob), other).toBeNull();
            for (const other of [revision - 1, revision + 1, revision * 10])
              expect(openConsent(keyK(), id, other, blob), String(other)).toBeNull();
          });
        }),
        { numRuns: 30 },
      );
    },
    SLOW,
  );
});
