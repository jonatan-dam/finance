// T015 scenarios: property tests (src/store/SPEC.md § Invariants › Scenarios and baseline (property
// tests, T015), the scenario items; the baseline item is in baseline.test.ts). fast-check runs are
// deterministic (fixed seed in tests/helpers/scenarios.ts). Console is spied in every test (S38).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docA,
  freshStore,
  installGuards,
  keyK2,
  okOf,
  openOk,
  optionsFor,
  rawBlob,
  rawRows,
  removeTempDirs,
  utf8Length,
  withRaw,
} from "../../tests/helpers/scenarios.js";
import type { RepositoryError, ScenarioRecord, Store } from "./index.js";

installGuards();

const TIMEOUT = 120_000;
const IDS = ["scn-a", "scn-b", "scn-c"] as const;
const MAX_BYTES = 65_536;

type Op =
  | { op: "create"; id: string; document: unknown }
  | { op: "update"; id: string; revision: number; document: unknown }
  | { op: "remove"; id: string; revision: number }
  | { op: "get"; id: string }
  | { op: "list" };

const idArb = fc.constantFrom(...IDS);
const revisionArb = fc.integer({ min: 1, max: 5 });
const documentArb = fc.jsonValue({ maxDepth: 3 });

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ op: fc.constant("create" as const), id: idArb, document: documentArb }),
  fc.record({
    op: fc.constant("update" as const),
    id: idArb,
    revision: revisionArb,
    document: documentArb,
  }),
  fc.record({ op: fc.constant("remove" as const), id: idArb, revision: revisionArb }),
  fc.record({ op: fc.constant("get" as const), id: idArb }),
  fc.record({ op: fc.constant("list" as const) }),
);

type Result = { ok: true; value: unknown } | { ok: false; error: RepositoryError };

/** The in-memory reference of SPEC § Invariants: a map storing JSON.parse(JSON.stringify(document)). */
class Model {
  private readonly rows = new Map<string, { revision: number; document: unknown }>();

  apply(o: Op): Result {
    const err = (kind: RepositoryError["kind"]): Result => ({ ok: false, error: { kind } });
    switch (o.op) {
      case "list":
        return {
          ok: true,
          value: [...this.rows.keys()].sort().map((id) => this.record(id)),
        };
      case "get":
        return this.rows.has(o.id) ? { ok: true, value: this.record(o.id) } : err("not-found");
      case "create": {
        if (this.rows.has(o.id)) return err("already-exists");
        this.rows.set(o.id, { revision: 1, document: roundTrip(o.document) });
        return { ok: true, value: this.record(o.id) };
      }
      case "update": {
        const row = this.rows.get(o.id);
        if (row === undefined) return err("not-found");
        if (row.revision !== o.revision) return err("revision-conflict");
        this.rows.set(o.id, { revision: o.revision + 1, document: roundTrip(o.document) });
        return { ok: true, value: this.record(o.id) };
      }
      case "remove": {
        const row = this.rows.get(o.id);
        if (row === undefined) return err("not-found");
        if (row.revision !== o.revision) return err("revision-conflict");
        this.rows.delete(o.id);
        return { ok: true, value: null };
      }
    }
  }

  private record(id: string): ScenarioRecord {
    const row = this.rows.get(id);
    if (row === undefined) throw new Error("model: no row");
    return { id, revision: row.revision, document: row.document };
  }
}

function roundTrip(document: unknown): unknown {
  return JSON.parse(JSON.stringify(document)) as unknown;
}

async function run(store: Store, o: Op): Promise<Result> {
  const s = store.scenarios;
  switch (o.op) {
    case "list":
      return s.list();
    case "get":
      return s.get(o.id);
    case "create":
      return s.create(o.id, o.document);
    case "update":
      return s.update(o.id, o.revision, o.document);
    case "remove":
      return s.remove(o.id, o.revision);
  }
}

describe("Invariant: model test against an in-memory reference map", () => {
  it(
    "every result equals the reference; failed calls change no row; list ids strictly ascending",
    async () => {
      await fc.assert(
        fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 25 }), async (ops) => {
          try {
            const { path, store } = await freshStore({ maxScenarioBytes: MAX_BYTES });
            const model = new Model();
            for (const o of ops) {
              const before = rawRows(path);
              const expected = model.apply(o);
              const actual = await run(store, o);
              expect(actual).toEqual(expected);
              if (!actual.ok) expect(rawRows(path)).toEqual(before);
              if (actual.ok && o.op === "list") {
                const ids = (actual.value as ScenarioRecord[]).map((r) => r.id);
                for (let i = 1; i < ids.length; i += 1)
                  expect((ids[i - 1] ?? "") < (ids[i] ?? "")).toBe(true);
              }
            }
            store.close();
          } finally {
            removeTempDirs();
          }
        }),
        { numRuns: 30 },
      );
    },
    TIMEOUT,
  );

  it(
    "the same holds when the store is closed and reopened between any two calls",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(fc.tuple(opArb, fc.boolean()), { minLength: 1, maxLength: 20 }),
          async (steps) => {
            try {
              const { dir, store: first } = await freshStore({ maxScenarioBytes: MAX_BYTES });
              let store = first;
              const model = new Model();
              for (const [o, reopen] of steps) {
                if (reopen) {
                  store.close();
                  store = await openOk(optionsFor(dir, { maxScenarioBytes: MAX_BYTES }));
                }
                expect(await run(store, o)).toEqual(model.apply(o));
              }
              store.close();
            } finally {
              removeTempDirs();
            }
          },
        ),
        { numRuns: 20 },
      );
    },
    TIMEOUT,
  );
});

describe("Invariant: revisions start at 1 and grow by exactly 1 per successful update", () => {
  it(
    "for any number of updates with arbitrary documents",
    async () => {
      await fc.assert(
        fc.asyncProperty(fc.array(documentArb, { minLength: 1, maxLength: 8 }), async (docs) => {
          try {
            const { store } = await freshStore();
            const [firstDoc, ...rest] = docs;
            expect(okOf(await store.scenarios.create("scn-a", firstDoc)).revision).toBe(1);
            for (const [i, d] of rest.entries())
              expect(okOf(await store.scenarios.update("scn-a", i + 1, d)).revision).toBe(i + 2);
            expect(okOf(await store.scenarios.get("scn-a")).revision).toBe(docs.length);
            store.close();
          } finally {
            removeTempDirs();
          }
        }),
        { numRuns: 20 },
      );
    },
    TIMEOUT,
  );
});

describe("Invariant: a failed call never changes the stored rows", () => {
  const failingOp: fc.Arbitrary<{ name: string; call: (s: Store) => Promise<unknown> }> = fc.oneof(
    fc.record({
      name: fc.constant("create of an existing id"),
      call: fc.constant((s: Store) => s.scenarios.create("scn-a", docA())),
    }),
    revisionArb
      .filter((r) => r !== 2)
      .map((r) => ({
        name: `update with stale revision ${String(r)}`,
        call: (s: Store) => s.scenarios.update("scn-a", r, docA()),
      })),
    revisionArb
      .filter((r) => r !== 2)
      .map((r) => ({
        name: `remove with stale revision ${String(r)}`,
        call: (s: Store) => s.scenarios.remove("scn-a", r),
      })),
    fc.record({
      name: fc.constant("update of a missing id"),
      call: fc.constant((s: Store) => s.scenarios.update("scn-z", 1, docA())),
    }),
    fc.record({
      name: fc.constant("oversized create"),
      call: fc.constant((s: Store) =>
        s.scenarios.create("scn-big", { _synthetic: true, pad: "x".repeat(300) }),
      ),
    }),
    fc.record({
      name: fc.constant("invalid id (throws)"),
      call: fc.constant((s: Store) => s.scenarios.update("A", 2, docA())),
    }),
    fc.record({
      name: fc.constant("non-JSON document (throws)"),
      call: fc.constant((s: Store) => s.scenarios.update("scn-a", 2, 1n)),
    }),
  );

  it(
    "not-found, already-exists, revision-conflict, storage or a throw leaves every row as it was",
    async () => {
      await fc.assert(
        fc.asyncProperty(fc.array(failingOp, { minLength: 1, maxLength: 6 }), async (fails) => {
          try {
            const { path, store } = await freshStore({ maxScenarioBytes: 200 });
            okOf(await store.scenarios.create("scn-a", docA()));
            okOf(await store.scenarios.update("scn-a", 1, docA()));
            okOf(await store.scenarios.create("scn-b", docA()));
            const before = rawRows(path);
            for (const f of fails) {
              const outcome = await f.call(store).then(
                (r) => r as { ok: boolean },
                () => ({ ok: false }),
              );
              expect(outcome.ok, f.name).toBe(false);
              expect(rawRows(path), f.name).toEqual(before);
            }
            store.close();
          } finally {
            removeTempDirs();
          }
        }),
        { numRuns: 20 },
      );
    },
    TIMEOUT,
  );
});

describe("Invariant: the blob hides the JSON text and opens only for its key, id and revision", () => {
  // A JSON text of a few bytes ("1", "null") occurs in random bytes by chance, so this property is
  // checked for texts of at least 8 UTF-8 bytes (chance of a false failure below 2^-50 per run).
  const longDocArb = documentArb.filter((d) => utf8Length(JSON.stringify(d)) >= 8);

  it(
    "for any JSON document of at least 8 bytes",
    async () => {
      await fc.assert(
        fc.asyncProperty(longDocArb, async (doc) => {
          try {
            const text = JSON.stringify(doc);
            const a = await freshStore();
            okOf(await a.store.scenarios.create("scn-a", doc));
            okOf(await a.store.scenarios.create("scn-b", docA()));
            const blob = rawBlob(a.path, "scn-a");
            expect(Buffer.from(blob).includes(Buffer.from(text, "utf8"))).toBe(false);
            a.store.close();

            // Another id: the blob copied over scn-b's row.
            withRaw(a.path, (db) => {
              db.prepare("UPDATE scenarios SET document = ? WHERE id = 'scn-b'").run(blob);
            });
            const reopened = await openOk(optionsFor(a.dir));
            expect(await reopened.scenarios.get("scn-b")).toStrictEqual({
              ok: false,
              error: { kind: "storage" },
            });
            expect(okOf(await reopened.scenarios.get("scn-a")).document).toEqual(roundTrip(doc));
            reopened.close();

            // Another revision: scn-a's own row, its revision changed without re-sealing.
            withRaw(a.path, (db) => {
              db.exec("UPDATE scenarios SET revision = 2 WHERE id = 'scn-a'");
            });
            const third = await openOk(optionsFor(a.dir));
            expect(await third.scenarios.get("scn-a")).toStrictEqual({
              ok: false,
              error: { kind: "storage" },
            });
            third.close();

            // Another key: the blob placed in a store with key K2 under the same id and revision.
            const b = await freshStore({ key: keyK2() });
            okOf(await b.store.scenarios.create("scn-a", docA()));
            b.store.close();
            withRaw(b.path, (db) => {
              db.prepare("UPDATE scenarios SET document = ? WHERE id = 'scn-a'").run(blob);
            });
            const other = await openOk(optionsFor(b.dir, { key: keyK2() }));
            expect(await other.scenarios.get("scn-a")).toStrictEqual({
              ok: false,
              error: { kind: "storage" },
            });
            other.close();
          } finally {
            removeTempDirs();
          }
        }),
        { numRuns: 15 },
      );
    },
    TIMEOUT,
  );
});
