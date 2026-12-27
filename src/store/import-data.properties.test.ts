// T065 import data: property tests (src/store/SPEC.md § Invariants › Import data (property tests, T064)). A
// model test against in-memory maps, also with the store closed and reopened; a commit applies everything or
// nothing; event numbers have no gaps; and different record ids never share a row. Deterministic: the fixed
// seed of tests/helpers/scenarios.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore, importRows } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  freshStore,
  installGuards,
  okOf,
  openOk,
  optionsFor,
  removeTempDirs,
} from "../../tests/helpers/scenarios.js";
import type { ImportChanges, ImportRepository, RepositoryError, Store } from "./index.js";

installGuards();

/** Property runs open real SQLite files; they get an explicit time limit (as in T059). */
const SLOW = 120_000;

const ACCOUNTS = ["acc-001", "acc-002"] as const;
const IDS = ["r1", "r2", "R1", "ø"] as const;
const NUMBERS = [1, 2, 3] as const;
const DAYS = ["2025-12-31", "2026-01-01", "2026-03-10"] as const;

const document = fc.jsonValue({ maxDepth: 2 });
const account = fc.constantFrom(...ACCOUNTS);

/** Records with different ids, split into inserts and updates. */
const recordChanges = fc
  .uniqueArray(fc.record({ id: fc.constantFrom(...IDS), document, insert: fc.boolean() }), {
    maxLength: 3,
    selector: (r) => r.id,
  })
  .map((all) => {
    const pick = (insert: boolean) =>
      all.filter((r) => r.insert === insert).map((r) => ({ id: r.id, document: r.document }));
    return { insertRecords: pick(true), updateRecords: pick(false) };
  });

const changesArb: fc.Arbitrary<ImportChanges> = fc
  .tuple(
    fc.record(
      {
        state: document,
        deleteRaws: fc.array(fc.constantFrom(...NUMBERS), { maxLength: 2 }),
        putRaw: fc.record({ number: fc.constantFrom(...NUMBERS), document }),
        appendEvents: fc.array(document, { maxLength: 3 }),
        putBalance: fc.record({ day: fc.constantFrom(...DAYS), document }),
      },
      { requiredKeys: ["state"] },
    ),
    recordChanges,
  )
  .map(([rest, records]) => ({ ...rest, ...records }));

/** `off` is added to the stored revision: 0 (the usual case) fits, anything else is a conflict. */
type Op =
  | {
      readonly op: "commit";
      readonly account: string;
      readonly off: number;
      readonly changes: ImportChanges;
    }
  | { readonly op: "state" | "records" | "balances"; readonly account: string }
  | { readonly op: "raw" | "events"; readonly account: string; readonly number: number }
  | { readonly op: "reopen" };

const commitArb = fc.record({
  op: fc.constant("commit" as const),
  account,
  off: fc.oneof(
    { weight: 5, arbitrary: fc.constant(0) },
    { weight: 1, arbitrary: fc.integer({ min: 1, max: 2 }) },
  ),
  changes: changesArb,
});

const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 5, arbitrary: commitArb },
  {
    weight: 2,
    arbitrary: fc.record({
      op: fc.constantFrom("state" as const, "records" as const, "balances" as const),
      account,
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      op: fc.constantFrom("raw" as const, "events" as const),
      account,
      number: fc.constantFrom(...NUMBERS),
    }),
  },
  { weight: 1, arbitrary: fc.constant({ op: "reopen" as const }) },
);

type Result = { ok: true; value: unknown } | { ok: false; error: RepositoryError };

const err = (kind: RepositoryError["kind"]): Result => ({ ok: false, error: { kind } });
const stored = (value: unknown): unknown => JSON.parse(JSON.stringify(value)) as unknown;
const byKey = <T>(map: ReadonlyMap<string, T>): [string, T][] =>
  [...map].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** The in-memory reference for one account: § Import data › Commit and Reads, on plain maps. */
class AccountModel {
  revision = 0;
  private stateValue: unknown = null;
  private records = new Map<string, unknown>();
  private raws = new Map<number, unknown>();
  private events: unknown[] = [];
  private balances = new Map<string, unknown>();

  commit(revision: number, c: ImportChanges): Result {
    if (revision !== this.revision) return err("revision-conflict");
    const raws = new Map(this.raws);
    for (const n of c.deleteRaws ?? []) raws.delete(n);
    if (c.putRaw !== undefined) {
      if (raws.has(c.putRaw.number)) return err("already-exists");
      raws.set(c.putRaw.number, stored(c.putRaw.document));
    }
    const records = new Map(this.records);
    // Step 4 of the SPEC names both errors: inserts are checked before updates.
    for (const r of c.insertRecords ?? []) {
      if (records.has(r.id)) return err("already-exists");
      records.set(r.id, stored(r.document));
    }
    for (const r of c.updateRecords ?? []) {
      if (!records.has(r.id)) return err("not-found");
      records.set(r.id, stored(r.document));
    }
    this.raws = raws;
    this.records = records;
    this.events = [...this.events, ...(c.appendEvents ?? []).map(stored)];
    if (c.putBalance !== undefined)
      this.balances.set(c.putBalance.day, stored(c.putBalance.document));
    this.stateValue = stored(c.state);
    this.revision += 1;
    return { ok: true, value: this.revision };
  }

  read(op: "state" | "records" | "balances" | "raw" | "events", number = 0): Result {
    switch (op) {
      case "state":
        return { ok: true, value: { revision: this.revision, state: this.stateValue } };
      case "records": {
        const records = byKey(this.records).map(([id, doc]) => ({ id, document: doc }));
        return { ok: true, value: { revision: this.revision, records } };
      }
      case "balances":
        return {
          ok: true,
          value: byKey(this.balances).map(([day, doc]) => ({ day, document: doc })),
        };
      case "raw":
        return this.raws.has(number)
          ? { ok: true, value: this.raws.get(number) }
          : err("not-found");
      case "events":
        return {
          ok: true,
          value: this.events
            .map((doc, i) => ({ number: i + 1, document: doc }))
            .filter((e) => e.number > number),
        };
    }
  }
}

const READS = ["state", "records", "balances", "raw", "events"] as const;

function read(
  m: ImportRepository,
  op: (typeof READS)[number],
  accountId: string,
  number = 0,
): Promise<Result> {
  if (op === "raw" || op === "events") return m[op](accountId, number);
  return m[op](accountId);
}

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

describe("Invariant: model test of commit and the reads against an in-memory model, with reopening", () => {
  it(
    "every result equals the model's, and so do all reads of both accounts at the end",
    async () => {
      await fc.assert(
        fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 15 }), async (ops) => {
          await withStore(async ({ dir, store: first }) => {
            let store = first;
            const models = new Map(ACCOUNTS.map((a) => [a as string, new AccountModel()]));
            const modelOf = (a: string): AccountModel => {
              const model = models.get(a);
              if (model === undefined) throw new Error("model: no account");
              return model;
            };
            for (const o of ops) {
              if (o.op === "reopen") {
                store.close();
                store = await openOk(optionsFor(dir));
              } else if (o.op === "commit") {
                const model = modelOf(o.account);
                const revision = model.revision + o.off;
                const actual = await store.imports.commit(o.account, revision, o.changes);
                expect(actual).toEqual(model.commit(revision, o.changes));
              } else {
                const number = "number" in o ? o.number : undefined;
                expect(await read(store.imports, o.op, o.account, number)).toEqual(
                  modelOf(o.account).read(o.op, number),
                );
              }
            }
            for (const a of ACCOUNTS)
              for (const op of READS)
                for (const n of op === "raw" ? NUMBERS : [0])
                  expect(await read(store.imports, op, a, n), `${op} of ${a}`).toEqual(
                    modelOf(a).read(op, n),
                  );
            store.close();
          });
        }),
        { numRuns: 30 },
      );
    },
    SLOW,
  );
});

/** Changes that the store must refuse as arguments, made from valid ones. */
const spoilArb = fc.constantFrom<((c: ImportChanges) => ImportChanges)[]>(
  (c) => ({ ...c, putBalance: { day: "2026-02-30", document: {} } }),
  (c) => ({ ...c, deleteRaws: [0] }),
  (c) => ({ ...c, insertRecords: [{ id: "\ud800", document: {} }] }),
  (c) => ({ ...c, appendEvents: [undefined] }),
);

describe("Invariant: a commit applies all its changes and raises the revision by 1, or changes nothing", () => {
  it(
    "after ok the revision is one higher and earlier records, events and balances are still there; after an error or a rejection every row is as before",
    async () => {
      const step = fc.record({
        commit: commitArb,
        spoil: fc.option(spoilArb, { freq: 5 }),
      });
      await fc.assert(
        fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 10 }), async (steps) => {
          await withStore(async ({ path, store }) => {
            const m = store.imports;
            const places = () =>
              (["import_records", "import_events", "balances"] as const).map((t) =>
                importRows(path, t).map((r) => `${r.accountId} ${placeText(r.place)}`),
              );
            for (const { commit, spoil } of steps) {
              const a = commit.account;
              const { revision } = okOf(await m.state(a));
              const eventsBefore = okOf(await m.events(a, 0));
              const placesBefore = places();
              const rowsBefore = dumpStore(path);
              const changes = spoil === null ? commit.changes : spoil(commit.changes);
              const call = m.commit(a, revision + commit.off, changes);
              if (spoil !== null) {
                await expect(call).rejects.toThrow();
                expect(dumpStore(path)).toEqual(rowsBefore);
                continue;
              }
              const result = await call;
              if (!result.ok) {
                expect(dumpStore(path)).toEqual(rowsBefore);
                continue;
              }
              expect(result.value).toBe(revision + 1);
              expect(okOf(await m.state(a)).revision).toBe(revision + 1);
              // No record, event or balance is gone.
              for (const [i, now] of places().entries())
                expect(now).toEqual(expect.arrayContaining(placesBefore[i] ?? []));
              // Saved events are unchanged, and the numbers are 1, 2, 3, … without gaps.
              const events = okOf(await m.events(a, 0));
              expect(events.slice(0, eventsBefore.length)).toEqual(eventsBefore);
              expect(events.map((e) => e.number)).toEqual(events.map((_, i) => i + 1));
              expect(events).toHaveLength(
                eventsBefore.length + (commit.changes.appendEvents?.length ?? 0),
              );
            }
          });
        }),
        { numRuns: 25 },
      );
    },
    SLOW,
  );
});

const placeText = (place: string | number | Uint8Array): string =>
  place instanceof Uint8Array ? Buffer.from(place).toString("hex") : String(place);

/** Well-formed ids: any characters, and look-alikes that differ in case, Unicode form or a NUL. */
const idArb = fc.oneof(
  fc.string({ minLength: 1, maxLength: 8, unit: "binary" }).filter((id) => id.isWellFormed()),
  fc.constantFrom("a", "A", "a\0", "\0a", "a ", "\u00e9", "e\u0301", "\ufffd", "\u{1F600}"),
);

describe("Invariant: different record ids never share a row, and records returns each id exactly as given", () => {
  it(
    "for any set of well-formed ids: one row each, read back in code-unit order, and none can be inserted twice",
    async () => {
      await fc.assert(
        fc.asyncProperty(fc.uniqueArray(idArb, { minLength: 1, maxLength: 12 }), async (ids) => {
          await withStore(async ({ path, store }) => {
            const m = store.imports;
            const insertRecords = ids.map((id, i) => ({ id, document: { i } }));
            okOf(await m.commit("acc-001", 0, { state: {}, insertRecords }));
            expect(importRows(path, "import_records")).toHaveLength(ids.length);
            const records = okOf(await m.records("acc-001")).records;
            const sorted = [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
            expect(records).toStrictEqual(
              sorted.map((id) => ({ id, document: { i: ids.indexOf(id) } })),
            );
            for (const record of insertRecords)
              expect(
                await m.commit("acc-001", 1, { state: {}, insertRecords: [record] }),
              ).toStrictEqual(err("already-exists"));
          });
        }),
        { numRuns: 30 },
      );
    },
    SLOW,
  );
});
