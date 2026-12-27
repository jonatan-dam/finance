// T019 ingest dedup and pending to booked: invariants as properties (src/ingest/SPEC.md § Invariants;
// acceptance criteria D2, D5, D20 and D21's "a plan only when every date is valid" via the examples).
// Generated data is synthetic: account acc-001, days in the shared window 2026-03-01..2026-03-20,
// a few amounts close enough to hit the tolerance and the same sign rule, two descriptions.
// fast-check runs with the fixed seed of tests/helpers/money.ts.
//
// Generator limits (see Progress, SPEC-QUESTION lines): every item of a batch has the same rawRef,
// and the pending items of a batch have distinct transaction dates. The SPEC leaves open which of
// two items with equal fingerprints gets which rawRef, and how step 3.1 and 3.2 interact when two
// pending items of one batch share a date with one stored record.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC,
  apply,
  batch,
  booked,
  bookedRecord,
  byCodeUnits,
  EVENT_KIND_ORDER,
  emptyPlan,
  mar,
  pending,
  pendingRecord,
  plan,
  RULES,
  STABLE_RULES,
} from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { FetchBatch, FetchedTransaction, ImportPlan, IngestRecord } from "./index.js";

// ---- Generators ----

const amountArb = fc.constantFrom(-10000, -9800, -5000, -4000, 0, 2000);
const descriptionArb = fc.constantFrom("SHOP A", "SHOP B");

const bookedArb: fc.Arbitrary<FetchedTransaction> = fc
  .record({
    day: fc.integer({ min: 1, max: 20 }),
    back: fc.integer({ min: 0, max: 2 }),
    amount: amountArb,
    description: descriptionArb,
  })
  .map(({ day, back, amount, description }) =>
    booked(mar(day), amount, description, { transactionDate: mar(Math.max(1, day - back)) }),
  );

const pendingArb: fc.Arbitrary<FetchedTransaction> = fc
  .record({ day: fc.integer({ min: 1, max: 20 }), amount: amountArb, description: descriptionArb })
  .map(({ day, amount, description }) => pending(mar(day), amount, description));

/** Booked items dated just outside the shared window (February 2026, or 03-21..03-31). */
const outsideArb: fc.Arbitrary<FetchedTransaction> = fc
  .record({
    date: fc.oneof(
      fc.integer({ min: 1, max: 28 }).map((d) => `2026-02-${String(d).padStart(2, "0")}`),
      fc.integer({ min: 21, max: 31 }).map((d) => mar(d)),
    ),
    amount: amountArb,
    description: descriptionArb,
  })
  .map(({ date, amount, description }) => booked(date, amount, description));

const batchArb: fc.Arbitrary<FetchBatch> = fc
  .record({
    bookedItems: fc.array(bookedArb, { maxLength: 6 }),
    pendingItems: fc.uniqueArray(pendingArb, { maxLength: 4, selector: (t) => t.transactionDate }),
    pendingComplete: fc.boolean(),
  })
  .map(({ bookedItems, pendingItems, pendingComplete }) =>
    batch([...bookedItems, ...pendingItems], { pendingComplete }),
  );

/** Stored records with unique ids: pending or vanished (from pending items) and booked ones. */
const storedArb: fc.Arbitrary<IngestRecord[]> = fc.uniqueArray(
  fc.oneof(
    fc
      .record({
        item: pendingArb,
        status: fc.constantFrom("pending" as const, "vanished" as const),
        staleFlagged: fc.boolean(),
      })
      .map(({ item, status, staleFlagged }) => pendingRecord(item, { status, staleFlagged })),
    bookedArb.map((item) => bookedRecord(item)),
  ),
  { maxLength: 5, selector: (r) => r.id },
);

/** A permutation of `xs`. */
function permutationArb<T>(xs: readonly T[]): fc.Arbitrary<T[]> {
  return fc.shuffledSubarray([...xs], { minLength: xs.length, maxLength: xs.length });
}

const ids = (rs: readonly { id: string }[]) => rs.map((r) => r.id);

// ---- Invariants ----

describe("Invariant (D2): re-running an import never creates duplicates", () => {
  it("for any stored records and batch, the plan of the batch against the applied result is empty", () => {
    fc.assert(
      fc.property(storedArb, batchArb, (stored, b) => {
        const after = apply(stored, plan(stored, b));
        expect(plan(after, b)).toEqual(emptyPlan());
      }),
    );
  });

  it("D2: the same data with different rawRef values also gives an empty second plan", () => {
    fc.assert(
      fc.property(storedArb, batchArb, (stored, b) => {
        const after = apply(stored, plan(stored, b));
        const refetched = {
          ...b,
          transactions: b.transactions.map((t) => ({ ...t, rawRef: "raw-syn-002" })),
        };
        expect(plan(after, refetched)).toEqual(emptyPlan());
      }),
    );
  });
});

describe("Invariant (D5): the plan does not depend on the order of the inputs", () => {
  it("any permutation of batch.transactions and of the stored records gives a deep-equal plan", () => {
    fc.assert(
      fc.property(
        storedArb.chain((s) => fc.tuple(fc.constant(s), permutationArb(s))),
        batchArb.chain((b) => fc.tuple(fc.constant(b), permutationArb(b.transactions))),
        ([stored, storedShuffled], [b, shuffled]) => {
          expect(plan(storedShuffled, { ...b, transactions: shuffled })).toEqual(plan(stored, b));
        },
      ),
    );
  });
});

describe("Invariant (D20): adding booked items dated outside the window never changes the plan (T019)", () => {
  it("for any stored records, batch and outside items, at any positions", () => {
    fc.assert(
      fc.property(
        storedArb,
        batchArb,
        fc.array(outsideArb, { minLength: 1, maxLength: 4 }),
        (stored, b, outside) => {
          const mixed = { ...b, transactions: [...outside, ...b.transactions] };
          expect(plan(stored, mixed)).toEqual(plan(stored, b));
        },
      ),
    );
  });
});

describe("Invariant: applyPlan never removes a record; every event refers to a record after applyPlan", () => {
  it("input ids are a subset of output ids; output is sorted by id; event ids exist in the output", () => {
    fc.assert(
      fc.property(storedArb, batchArb, (stored, b) => {
        const p = plan(stored, b);
        const after = apply(stored, p);
        const out = new Set(ids(after));
        for (const id of ids(stored)) expect(out.has(id), id).toBe(true);
        expect(ids(after)).toEqual([...ids(after)].sort(byCodeUnits));
        expect(after).toHaveLength(stored.length + p.inserts.length);
        for (const e of p.events) expect(out.has(e.id), e.id).toBe(true);
      }),
    );
  });
});

describe("Invariant: a booked record never changes afterwards except for lastSeen", () => {
  it("an update of a stored booked record differs from it only in lastSeen", () => {
    fc.assert(
      fc.property(storedArb, batchArb, (stored, b) => {
        const p = plan(stored, b);
        for (const u of p.updates) {
          const before = stored.find((r) => r.id === u.id);
          if (before?.status === "booked")
            expect({ ...u, lastSeen: before.lastSeen }).toEqual(before);
        }
      }),
    );
  });
});

describe("Invariant: a pending transaction becomes booked exactly once", () => {
  it("at most one booked event per id, only for stored open records, and never again on the next run", () => {
    fc.assert(
      fc.property(storedArb, batchArb, (stored, b) => {
        const p = plan(stored, b);
        const bookedEvents = p.events.filter((e) => e.kind === "booked");
        expect(new Set(ids(bookedEvents)).size).toBe(bookedEvents.length);
        for (const e of bookedEvents) {
          const before = stored.find((r) => r.id === e.id);
          expect(before?.status === "pending" || before?.status === "vanished", e.id).toBe(true);
          expect(p.updates.find((u) => u.id === e.id)?.status).toBe("booked");
        }
        const next = plan(apply(stored, p), b);
        expect(next.events.filter((e) => e.kind === "booked")).toEqual([]);
      }),
    );
  });

  it("a vanished pending item is flagged with an event, not deleted", () => {
    fc.assert(
      fc.property(storedArb, batchArb, (stored, b) => {
        const p = plan(stored, b);
        for (const u of p.updates.filter((x) => x.status === "vanished")) {
          expect(stored.find((r) => r.id === u.id)?.status).toBe("pending");
          expect(p.events).toContainEqual({ kind: "pending-vanished", id: u.id });
        }
      }),
    );
  });
});

describe("Plan shape: sorted, unique, and consistent with the stored records", () => {
  function expectShape(stored: readonly IngestRecord[], p: ImportPlan): void {
    const storedIds = new Set(ids(stored));
    expect(p.accountId).toBe(ACC);
    expect(ids(p.inserts)).toEqual([...new Set(ids(p.inserts))].sort(byCodeUnits));
    expect(ids(p.updates)).toEqual([...new Set(ids(p.updates))].sort(byCodeUnits));
    for (const r of p.inserts) expect(storedIds.has(r.id), r.id).toBe(false);
    for (const r of p.updates) expect(storedIds.has(r.id), r.id).toBe(true);
    const order = p.events.map((e) => [e.id, EVENT_KIND_ORDER.indexOf(e.kind)] as const);
    const sorted = [...order].sort((a, b) => byCodeUnits(a[0], b[0]) || a[1] - b[1]);
    expect(order).toEqual(sorted);
  }

  it("inserts and updates are sorted by id without repeats; events by id, then kind in union order", () => {
    fc.assert(
      fc.property(storedArb, batchArb, (stored, b) => {
        expectShape(stored, plan(stored, b));
      }),
    );
  });
});

describe("Invariant: money is integer øre", () => {
  it("every amount in records and events is a safe integer", () => {
    fc.assert(
      fc.property(storedArb, batchArb, (stored, b) => {
        const p = plan(stored, b);
        for (const r of [...p.inserts, ...p.updates])
          expect(Number.isSafeInteger(r.amount)).toBe(true);
        for (const e of p.events) {
          if (e.kind === "booked") expect(Number.isSafeInteger(e.amountDiff)).toBe(true);
          if (e.kind === "pending-changed") {
            expect(Number.isSafeInteger(e.before)).toBe(true);
            expect(Number.isSafeInteger(e.after)).toBe(true);
          }
          if (e.kind === "pending-stale") expect(Number.isSafeInteger(e.ageDays)).toBe(true);
        }
      }),
    );
  });
});

// Stable-id rules: pending items carry a distinct entry_reference per item (or none), booked items
// one of the same references (or none). Two pending items with one stable id in a batch would get
// the same key; the SPEC does not cover that case (see Progress, SPEC-QUESTION lines).
const stableBatchArb: fc.Arbitrary<FetchBatch> = fc
  .record({
    bookedItems: fc.array(
      fc.tuple(bookedArb, fc.option(fc.integer({ min: 1, max: 20 }), { nil: null })),
      { maxLength: 6 },
    ),
    pendingItems: fc.uniqueArray(fc.tuple(pendingArb, fc.boolean()), {
      maxLength: 4,
      selector: ([t]) => t.transactionDate,
    }),
    pendingComplete: fc.boolean(),
  })
  .map(({ bookedItems, pendingItems, pendingComplete }) => {
    const ref = (n: number) => `SYN-${String(n)}`;
    const bookedWithRef = bookedItems.map(([t, n]) =>
      booked(t.bookingDate ?? mar(1), t.amount, t.description, {
        transactionDate: t.transactionDate,
        entryReference: n === null ? null : ref(n),
      }),
    );
    const pendingWithRef = pendingItems.map(([t, hasRef]) =>
      pending(t.transactionDate, t.amount, t.description, {
        entryReference: hasRef ? ref(Number(t.transactionDate.slice(8))) : null,
      }),
    );
    return batch([...bookedWithRef, ...pendingWithRef], { pendingComplete });
  });

describe("Invariants with stable-id rules (entry_reference)", () => {
  it("idempotence: two batches applied in turn, then the second batch again, gives an empty plan", () => {
    fc.assert(
      fc.property(stableBatchArb, stableBatchArb, (b1, b2) => {
        const s1 = apply([], plan([], b1, STABLE_RULES));
        const s2 = apply(s1, plan(s1, b2, STABLE_RULES));
        expect(plan(s2, b2, STABLE_RULES)).toEqual(emptyPlan());
      }),
    );
  });

  it("order independence: any permutation of the batch gives a deep-equal plan", () => {
    fc.assert(
      fc.property(
        stableBatchArb,
        stableBatchArb.chain((b) => fc.tuple(fc.constant(b), permutationArb(b.transactions))),
        (b1, [b2, shuffled]) => {
          const s1 = apply([], plan([], b1, STABLE_RULES));
          expect(plan(s1, { ...b2, transactions: shuffled }, STABLE_RULES)).toEqual(
            plan(s1, b2, STABLE_RULES),
          );
        },
      ),
    );
  });
});

describe("Invariant (D2) over two batches with the shared rules", () => {
  it("two batches applied in turn, then the second batch again, gives an empty plan", () => {
    fc.assert(
      fc.property(batchArb, batchArb, (b1, b2) => {
        const s1 = apply([], plan([], b1, RULES));
        const s2 = apply(s1, plan(s1, b2, RULES));
        expect(plan(s2, b2, RULES)).toEqual(emptyPlan());
      }),
    );
  });
});
