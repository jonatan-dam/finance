// T048 Actual push: the invariants as properties (src/actual-sync/SPEC.md § Invariants; they also cover
// acceptance criteria P2 to P10 and P15 for mixed input). "Carrying out" a plan is `carryOut` in
// tests/helpers/actual-sync.ts. fast-check runs with the fixed seed of tests/helpers/money.ts.
//
// Generated data is synthetic: up to seven record ids, each with or without a record, with zero to three
// entries in Actual that match the record or not, around the start date 2026-03-01.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  carryOut,
  dateOf,
  deepFreeze,
  entry,
  m,
  plan,
  record,
  sorted,
} from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { ActualEntry, PushPlan, PushRecord } from "./index.js";

/** Everything planPush reads for the shared target. */
type World = {
  readonly records: readonly PushRecord[];
  readonly entries: readonly ActualEntry[];
  readonly pushed: readonly string[];
};

// ---- Generators ----

const IDS = ["r1", "r10", "r2", "Z", "a", "å", "constructor"];
const dateArb = fc.constantFrom("2026-02-27", "2026-02-28", "2026-03-01", "2026-03-10");
const amountArb = fc.constantFrom(-12000, -12550, 0, 5000).map(m);
/** True one time in four. */
const seldom = fc.integer({ min: 0, max: 3 }).map((n) => n === 0);

const recordArb = (id: string): fc.Arbitrary<PushRecord> =>
  fc
    .record({
      status: fc.constantFrom("pending" as const, "booked" as const, "vanished" as const),
      amount: amountArb,
      transactionDate: dateArb,
      booking: dateArb,
      description: fc.constantFrom("GROCERY 1", ""),
    })
    .map(({ booking, ...r }) =>
      record({ ...r, id, bookingDate: r.status === "booked" ? booking : null }),
    );

/** Entries with the record's id; each field equals the record's value unless it was changed. */
const entriesArb = (r: PushRecord): fc.Arbitrary<Omit<ActualEntry, "actualId">[]> =>
  fc.array(
    fc
      .record({
        otherDate: fc.option(dateArb, { nil: null, freq: 2 }),
        otherAmount: fc.option(amountArb, { nil: null, freq: 2 }),
        otherCleared: seldom,
        reconciled: seldom,
        split: seldom,
        transfer: seldom,
      })
      .map((e) => ({
        importedId: r.id,
        date: e.otherDate ?? dateOf(r),
        amount: e.otherAmount ?? r.amount,
        cleared: (r.status === "booked") !== e.otherCleared,
        reconciled: e.reconciled,
        split: e.split,
        transfer: e.transfer,
      })),
    { maxLength: 3 },
  );

/** One id: its record, whether the record is given to planPush, and its entries. */
const itemArb = (id: string) =>
  recordArb(id).chain((r) =>
    fc.record({ record: fc.constant(r), given: seldom.map((x) => !x), entries: entriesArb(r) }),
  );

/** Entries that the user typed in: no imported id. */
const handTypedArb = fc.array(
  fc.record({
    importedId: fc.constant(null),
    date: dateArb,
    amount: amountArb,
    cleared: fc.boolean(),
    reconciled: seldom,
    split: seldom,
    transfer: seldom,
  }),
  { maxLength: 2 },
);

const worldArb: fc.Arbitrary<World> = fc
  .record({
    items: fc.subarray(IDS).chain((ids) => fc.tuple(...ids.map(itemArb))),
    handTyped: handTypedArb,
    pushed: fc.subarray([...IDS, "old-1"]),
  })
  .map(({ items, handTyped, pushed }) => ({
    records: items.filter((i) => i.given).map((i) => i.record),
    entries: [...items.flatMap((i) => i.entries), ...handTyped].map((e, n) =>
      entry({ ...e, actualId: `e${String(n)}` }),
    ),
    pushed,
  }));

/** A permutation of `xs`. */
const shuffled = <T>(xs: readonly T[]): fc.Arbitrary<T[]> =>
  fc.shuffledSubarray([...xs], { minLength: xs.length, maxLength: xs.length });

// ---- Helpers ----

const planWorld = (w: World): PushPlan => plan(w.records, w.entries, w.pushed);
const importedIds = (xs: readonly { readonly importedId: string }[]) => xs.map((x) => x.importedId);
const operations = (p: PushPlan) => [...p.creates, ...p.updates, ...p.deletes];

/** The entries without `actualId`, as a sorted list of texts, so that two states can be compared. */
const contents = (entries: readonly ActualEntry[]): string[] =>
  sorted(
    entries.map((e) =>
      JSON.stringify([
        e.importedId,
        e.date,
        e.amount,
        e.cleared,
        e.reconciled,
        e.split,
        e.transfer,
      ]),
    ),
  );

const entryCount = (entries: readonly ActualEntry[], id: string) =>
  entries.filter((e) => e.importedId === id).length;

// ---- Invariants ----

describe("Invariant: idempotent", () => {
  it("after carrying out a plan, the next plan has no operations and the same kept and pushedAfter", () => {
    fc.assert(
      fc.property(worldArb, (w) => {
        const first = planWorld(w);
        const entries = carryOut(w.entries, first);
        expect(plan(w.records, entries, first.pushedAfter)).toStrictEqual({
          ...first,
          creates: [],
          updates: [],
          deletes: [],
        });
      }),
    );
  });
});

describe("Invariant: interrupted", () => {
  it("after any subset of the operations, the next push gives the same entries as one full push, and no new duplicates", () => {
    const interruptedArb = worldArb.chain((w) => {
      const p = planWorld(w);
      return fc.record({
        world: fc.constant(w),
        full: fc.constant(p),
        done: fc.record({
          creates: fc.subarray([...p.creates]),
          updates: fc.subarray([...p.updates]),
          deletes: fc.subarray([...p.deletes]),
        }),
      });
    });
    fc.assert(
      fc.property(interruptedArb, ({ world, full, done }) => {
        const halfway = carryOut(world.entries, done);
        const next = plan(world.records, halfway, world.pushed); // the old list: nothing was saved
        const after = carryOut(halfway, next);
        expect(contents(after)).toEqual(contents(carryOut(world.entries, full)));
        for (const r of world.records)
          expect(entryCount(after, r.id)).toBeLessThanOrEqual(
            Math.max(1, entryCount(world.entries, r.id)),
          );
      }),
    );
  });
});

describe("Invariant: order", () => {
  it("the plan does not depend on the order of records, entries or pushed", () => {
    const pairArb = worldArb.chain((w) =>
      fc.record({
        world: fc.constant(w),
        other: fc.record({
          records: shuffled(w.records),
          entries: shuffled(w.entries),
          pushed: shuffled(w.pushed),
        }),
      }),
    );
    fc.assert(
      fc.property(pairArb, ({ world, other }) => {
        expect(planWorld(other)).toStrictEqual(planWorld(world));
      }),
    );
  });

  it("every list is sorted by importedId by code unit, and pushedAfter has no repeats", () => {
    fc.assert(
      fc.property(worldArb, (w) => {
        const p = planWorld(w);
        for (const list of [p.creates, p.updates, p.deletes, p.kept])
          expect(importedIds(list)).toEqual(sorted(importedIds(list)));
        expect(p.pushedAfter).toEqual(sorted([...new Set(p.pushedAfter)]));
      }),
    );
  });
});

describe("Invariant: each record has at most one outcome", () => {
  it("each id is in at most one of creates, updates, deletes and kept, once, and is a given record's", () => {
    fc.assert(
      fc.property(worldArb, (w) => {
        const p = planWorld(w);
        const ids = [...importedIds(operations(p)), ...importedIds(p.kept)];
        expect(new Set(ids).size).toBe(ids.length);
        const given = new Set(w.records.map((r) => r.id));
        for (const id of ids) expect(given.has(id)).toBe(true);
      }),
    );
  });
});

describe("Invariant: what belongs to the user is not touched", () => {
  it("no update or delete names an entry that is reconciled, split or not the app's own", () => {
    fc.assert(
      fc.property(worldArb, (w) => {
        const p = planWorld(w);
        const given = new Set(w.records.map((r) => r.id));
        for (const op of [...p.updates, ...p.deletes]) {
          const named = w.entries.find((e) => e.actualId === op.actualId);
          expect(named).toMatchObject({
            importedId: op.importedId,
            reconciled: false,
            split: false,
          });
          expect(given.has(op.importedId)).toBe(true);
        }
      }),
    );
  });

  it("no delete and no update with an amount names a transfer", () => {
    fc.assert(
      fc.property(worldArb, (w) => {
        const p = planWorld(w);
        const transfers = new Set(w.entries.filter((e) => e.transfer).map((e) => e.actualId));
        for (const op of [...p.deletes, ...p.updates.filter((u) => "amount" in u.changes)])
          expect(transfers.has(op.actualId)).toBe(false);
      }),
    );
  });

  it("a record that is missing from records never causes a delete or any other operation", () => {
    const missingArb = worldArb
      .filter((w) => w.records.length > 0)
      .chain((w) => fc.record({ world: fc.constant(w), missing: fc.constantFrom(...w.records) }));
    fc.assert(
      fc.property(missingArb, ({ world, missing }) => {
        const records = world.records.filter((r) => r.id !== missing.id);
        const p = planWorld({ ...world, records });
        expect(importedIds(p.deletes)).not.toContain(missing.id);
        expect(importedIds(operations(p))).not.toContain(missing.id);
        // The other records are planned as before.
        const others = importedIds(operations(planWorld(world))).filter((id) => id !== missing.id);
        expect(importedIds(operations(p))).toEqual(others);
      }),
    );
  });
});

describe("Invariant: every difference is corrected or kept", () => {
  it("after a push, each entry of a given record that is not kept has the record's date, amount and cleared", () => {
    fc.assert(
      fc.property(worldArb, (w) => {
        const p = planWorld(w);
        const kept = new Set(importedIds(p.kept));
        const after = carryOut(w.entries, p);
        for (const r of w.records.filter((x) => !kept.has(x.id))) {
          const own = after.filter((e) => e.importedId === r.id);
          if (r.status === "vanished") expect(own).toEqual([]);
          for (const e of own)
            expect(e).toMatchObject({
              date: dateOf(r),
              amount: r.amount,
              cleared: r.status === "booked",
            });
        }
      }),
    );
  });

  it("an update holds at least one field, and only fields whose value differs from the entry", () => {
    fc.assert(
      fc.property(worldArb, (w) => {
        for (const u of planWorld(w).updates) {
          const before = w.entries.find((e) => e.actualId === u.actualId);
          const changes = Object.entries(u.changes);
          expect(changes.length).toBeGreaterThan(0);
          for (const [field, value] of changes) {
            expect(["date", "amount", "cleared"]).toContain(field);
            expect(value).not.toBe(before?.[field as "date" | "amount" | "cleared"]);
          }
        }
      }),
    );
  });
});

describe("§ Planning rules 3: the next pushed list", () => {
  it("is pushed, plus ids with an entry and created ids, minus vanished records that are deleted or have no entry", () => {
    fc.assert(
      fc.property(worldArb, (w) => {
        const p = planWorld(w);
        const has = (id: string) => entryCount(w.entries, id) > 0;
        const expected = new Set([
          ...w.pushed,
          ...w.records.map((r) => r.id).filter(has),
          ...importedIds(p.creates),
        ]);
        for (const id of importedIds(p.deletes)) expected.delete(id);
        for (const r of w.records) if (r.status === "vanished" && !has(r.id)) expected.delete(r.id);
        expect(p.pushedAfter).toEqual(sorted([...expected]));
      }),
    );
  });
});

describe("Invariant: money is integer øre, taken unchanged from the record", () => {
  it("every amount in a create or update is the record's own integer", () => {
    fc.assert(
      fc.property(worldArb, fc.maxSafeInteger(), (w, n) => {
        const records = w.records.map((r, i) => (i === 0 ? { ...r, amount: m(n) } : r));
        const p = planWorld({ ...w, records });
        const amountOf = new Map(records.map((r) => [r.id, r.amount]));
        for (const c of p.creates) expect(c.amount).toBe(amountOf.get(c.importedId));
        for (const u of p.updates)
          if ("amount" in u.changes) expect(u.changes.amount).toBe(amountOf.get(u.importedId));
      }),
    );
  });
});

describe("P13 planPush does not change its inputs", () => {
  it("works on deeply frozen input, and gives the same plan when called again", () => {
    fc.assert(
      fc.property(worldArb, (w) => {
        const frozen = deepFreeze(structuredClone(w));
        expect(planWorld(frozen)).toStrictEqual(planWorld(w));
        expect(frozen).toStrictEqual(w);
      }),
    );
  });
});
