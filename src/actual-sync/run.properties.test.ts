// T050 Actual connection: the invariants as properties (src/actual-sync/SPEC.md § Invariants, Connection;
// they also cover C4, C5, C8 to C10 and C14 for mixed input). Every run uses the in-memory fake of
// tests/helpers/actual-run.ts. fast-check runs with the fixed seed of tests/helpers/money.ts.
//
// Generated data is synthetic: one to four accounts that are mapped, unmapped, closed or unknown in Actual.
// Each has up to four record ids, with or without a record, and zero to two entries per id.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Fault,
  fakeActual,
  type FakeOptions,
  isWriteOrSync,
  mapped,
  PREVIEW,
  PUSH,
  run,
} from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dateOf, entry, m, record, sorted } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { ActualEntry, PushRecord, PushRun, PushRunAccount } from "./index.js";

type Entries = Readonly<Record<string, readonly ActualEntry[]>>;

/** The accounts given to the run, and the budget in Actual. */
type World = {
  readonly accounts: readonly PushRunAccount[];
  readonly entries: Entries;
  readonly closed: readonly string[];
};

// ---- Generators ----

const IDS = ["r1", "r10", "r2", "Z"];
const dateArb = fc.constantFrom("2026-02-27", "2026-03-01", "2026-03-10");
const amountArb = fc.constantFrom(-12000, -12550, 0, 5000).map(m);
/** True one time in four. */
const seldom = fc.integer({ min: 0, max: 3 }).map((n) => n === 0);

const recordArb = (id: string, accountId: string): fc.Arbitrary<PushRecord> =>
  fc
    .record({
      status: fc.constantFrom("pending" as const, "booked" as const, "vanished" as const),
      amount: amountArb,
      transactionDate: dateArb,
      booking: dateArb,
    })
    .map(({ booking, ...r }) =>
      record({ ...r, id, accountId, bookingDate: r.status === "booked" ? booking : null }),
    );

/** One id in one account: its record, whether the run gets the record, and its entries in Actual. */
const itemArb = (id: string, accountId: string) =>
  recordArb(id, accountId).chain((r) =>
    fc.record({
      record: fc.constant(r),
      given: seldom.map((x) => !x),
      entries: fc.array(
        fc
          .record({
            date: fc.option(dateArb, { nil: undefined }),
            amount: fc.option(amountArb, { nil: undefined }),
            otherCleared: seldom,
            reconciled: seldom,
            split: seldom,
            transfer: seldom,
          })
          .map(({ date, amount, otherCleared, ...flags }) => ({
            ...flags,
            importedId: r.id,
            date: date ?? dateOf(r),
            amount: amount ?? r.amount,
            cleared: (r.status === "booked") !== otherCleared,
          })),
        { maxLength: 2 },
      ),
    }),
  );

type Place = "open" | "closed" | "not-found" | "unmapped";

/** Account n: its place in Actual, its stored data, and the entries with their ids. */
const accountArb = (n: number, place: Place) => {
  const { id, actual } = mapped(n);
  return fc
    .record({
      items: fc.subarray(IDS).chain((ids) => fc.tuple(...ids.map((x) => itemArb(x, id)))),
      typed: fc.array(fc.record({ amount: amountArb, reconciled: seldom }), { maxLength: 1 }),
      pushed: fc.subarray([...IDS, "old-1"]),
    })
    .map(({ items, typed, pushed }) => ({
      place,
      input: {
        config: place === "unmapped" || actual === undefined ? { id } : { id, actual },
        records: items.filter((i) => i.given).map((i) => i.record),
        pushed,
      },
      entries: [
        ...items.flatMap((i) => i.entries),
        ...typed.map((t) => ({ ...t, importedId: null })),
      ].map((e, i) => entry({ ...e, actualId: `e${String(n)}-${String(i)}` })),
    }));
};

const worldWith = (places: fc.Arbitrary<Place>): fc.Arbitrary<World> =>
  fc
    .array(places, { minLength: 1, maxLength: 4 })
    .chain((list) => fc.tuple(...list.map((place, i) => accountArb(i + 1, place))))
    .map((accounts) => {
      const actualId = (i: number) => `act-00${String(i + 1)}`;
      return {
        accounts: accounts.map((a) => a.input),
        entries: Object.fromEntries(
          accounts.flatMap((a, i) => (a.place === "not-found" ? [] : [[actualId(i), a.entries]])),
        ),
        closed: accounts.flatMap((a, i) => (a.place === "closed" ? [actualId(i)] : [])),
      };
    });

const worldArb = worldWith(
  fc.constantFrom<Place>("open", "open", "open", "closed", "not-found", "unmapped"),
);
const openWorldArb = worldWith(fc.constant("open"));

const sendsArb = fc.constantFrom("on-sync" as const, "at-once" as const);
const faultArb: fc.Arbitrary<Fault> = fc.record({
  how: fc.constantFrom<Fault["how"]>("timeout", "unreachable", "throw", "reject"),
  when: fc.constantFrom("before" as const, "after" as const),
});
/** A world, one fault, and the call that gets it: a number that is mapped onto the calls of the run. */
const disturbedArb = fc.record({
  world: worldArb,
  fault: faultArb,
  at: fc.nat({ max: 10_000 }),
  sends: sendsArb,
});
const optionsArb = fc.record({
  mode: fc.constantFrom("push" as const, "push" as const, "preview" as const),
  maxDeletes: fc.constantFrom(0, 1, 10),
});

// ---- Helpers ----

const fakeOf = (w: World, o: FakeOptions = {}) =>
  fakeActual({ entries: w.entries, closed: w.closed, ...o });

/** The number of calls that an undisturbed run of the world makes. */
async function callCount(w: World, options = PUSH): Promise<number> {
  const fake = fakeOf(w);
  await run(fake, w.accounts, options);
  return fake.calls.length;
}

/** The accounts for the next run: `pushed` is saved for done accounts only. */
const saved = (w: World, result: PushRun): PushRunAccount[] =>
  w.accounts.map((a) => {
    const o = result.accounts.find((x) => x.accountId === a.config.id);
    return o?.status === "done" ? { ...a, pushed: o.pushed } : a;
  });

/** The entries of each Actual account without `actualId`, so that two budgets can be compared. */
const contents = (entries: Entries) =>
  Object.fromEntries(
    Object.entries(entries).map(([id, es]) => [
      id,
      sorted(es.map((e) => JSON.stringify({ ...e, actualId: "" }))),
    ]),
  );

const countOf = (entries: Entries, actual: string | undefined, id: string) =>
  (entries[actual ?? ""] ?? []).filter((e) => e.importedId === id).length;

// ---- Invariants ----

describe("Invariant: interrupted", () => {
  it("after one failed call anywhere, the next run gives the entries of one undisturbed run, and no new duplicates", async () => {
    await fc.assert(
      fc.asyncProperty(disturbedArb, async ({ world, fault, at, sends }) => {
        const undisturbed = fakeOf(world);
        await run(undisturbed, world.accounts);

        const n = undisturbed.calls.length;
        const first = fakeOf(world, {
          sends,
          fault: (_, i) => (i === at % Math.max(n, 1) ? fault : undefined),
        });
        const { result } = await run(first, world.accounts);
        const second = fakeOf({ ...world, entries: first.snapshot() }, { sends });
        const { result: next } = await run(second, saved(world, result));

        expect(next.stopped).toBeNull();
        const after = second.snapshot();
        expect(contents(after)).toEqual(contents(undisturbed.snapshot()));
        for (const { config, records } of world.accounts)
          for (const { id } of records) {
            const actual = config.actual?.account_id;
            expect(countOf(after, actual, id)).toBeLessThanOrEqual(
              Math.max(1, countOf(world.entries, actual, id)),
            );
          }
      }),
    );
  });
});

describe("Invariant: idempotent", () => {
  it("the same run with the returned pushed lists makes no write or sync call and gives the same balances", async () => {
    await fc.assert(
      fc.asyncProperty(openWorldArb, async (world) => {
        const first = fakeOf(world);
        const { result } = await run(first, world.accounts);
        const second = fakeOf({ ...world, entries: first.snapshot() });
        const { result: next } = await run(second, saved(world, result));
        expect(second.trace().filter(isWriteOrSync)).toEqual([]);
        for (const [i, o] of result.accounts.entries()) {
          if (o.status !== "done") expect.fail(`expected done, got ${o.status}`);
          expect(o.differences).toBe(0);
          const noChanges = { creates: 0, updates: 0, deletes: 0 };
          expect(next.accounts[i]).toStrictEqual({ ...o, counts: noChanges });
        }
      }),
    );
  });
});

describe("Invariant: preview", () => {
  it("never changes the entries, and has the counts, kept and other outcomes of a push right after it", async () => {
    const arb = fc.record({ world: worldArb, options: optionsArb, sends: sendsArb });
    await fc.assert(
      fc.asyncProperty(arb, async ({ world, options, sends }) => {
        const { maxDeletes } = options;
        const fake = fakeOf(world, { sends });
        const { result: preview } = await run(fake, world.accounts, { ...PREVIEW, maxDeletes });
        expect(fake.snapshot()).toStrictEqual(world.entries);
        expect(fake.trace().filter(isWriteOrSync)).toEqual([]);

        const { result: push } = await run(fakeOf(world), world.accounts, { ...PUSH, maxDeletes });
        expect(preview.issues).toStrictEqual(push.issues);
        expect(preview.accounts).toStrictEqual(
          push.accounts.map((o) =>
            o.status === "done"
              ? { accountId: o.accountId, status: "planned", counts: o.counts, kept: o.kept }
              : o,
          ),
        );
      }),
    );
  });
});

describe("Invariant: one call at a time, and close is the last one", () => {
  it("also when a call fails: one close after every open, and one log line per call", async () => {
    const arb = fc.record({ disturbed: disturbedArb, options: optionsArb });
    await fc.assert(
      fc.asyncProperty(arb, async ({ disturbed: { world, fault, at }, options }) => {
        const n = await callCount(world, options);
        // One time in (n + 1) no call fails.
        const fake = fakeOf(world, {
          fault: (_, i) => (i === at % (n + 1) ? fault : undefined),
        });
        const { log } = await run(fake, world.accounts, options);
        const trace = fake.trace();
        expect(fake.peak()).toBeLessThanOrEqual(1);
        expect(fake.active()).toBe(0);
        expect(trace.filter((t) => t === "open")).toHaveLength(n === 0 ? 0 : 1);
        expect(trace.filter((t) => t === "close")).toHaveLength(n === 0 ? 0 : 1);
        expect(trace.at(-1)).toBe(n === 0 ? undefined : "close");
        expect(log).toHaveLength(trace.length);
      }),
    );
  });
});

describe("Invariant: what belongs to the user is not touched", () => {
  it("entries that are reconciled, split or not the app's own are the same before and after any run", async () => {
    const arb = fc.record({ disturbed: disturbedArb, options: optionsArb });
    await fc.assert(
      fc.asyncProperty(arb, async ({ disturbed: { world, fault, at, sends }, options }) => {
        const n = await callCount(world, options);
        const fake = fakeOf(world, {
          sends,
          fault: (_, i) => (i === at % (n + 1) ? fault : undefined),
        });
        await run(fake, world.accounts, options);
        const after = fake.snapshot();
        for (const [actual, entries] of Object.entries(world.entries)) {
          const owner = world.accounts.find((a) => a.config.actual?.account_id === actual);
          const own = new Set(owner?.records.map((r) => r.id));
          for (const e of entries)
            if (e.reconciled || e.split || e.importedId === null || !own.has(e.importedId))
              expect(after[actual]).toContainEqual(e);
        }
      }),
    );
  });
});

describe("C4, C8 every account has exactly one place in the result", () => {
  it("in issues or in accounts, each in input order, also when a call fails", async () => {
    const arb = fc.record({ disturbed: disturbedArb, options: optionsArb });
    await fc.assert(
      fc.asyncProperty(arb, async ({ disturbed: { world, fault, at }, options }) => {
        const n = await callCount(world, options);
        const index = at % (n + 1);
        const fake = fakeOf(world, { fault: (_, i) => (i === index ? fault : undefined) });
        const { result } = await run(fake, world.accounts, options);
        const ids = world.accounts.map((a) => a.config.id);
        const left = result.issues.map((i) => i.accountId);
        const handled = result.accounts.map((a) => a.accountId);
        expect(left).toEqual(ids.filter((id) => !handled.includes(id)));
        expect(handled).toEqual(ids.filter((id) => !left.includes(id)));
        expect(result.stopped === null).toBe(index >= n - 1);
        expect(result.closeError === null).toBe(n === 0 || index !== n - 1);
        if (result.stopped === null)
          expect(result.accounts.filter((a) => a.status === "not-done")).toEqual([]);
      }),
    );
  });
});
