// T024 ingest: a pending key that is already taken as a record id gets a reuse suffix
// (src/ingest/SPEC.md § Keys "Record id (T024)", § Pending to booked steps 2.4 and 3.3, § Invariants;
// acceptance criteria D24, D25, D26, D27; examples E21 and E22).
// Shared setup from fixtures/ingest/shared-setup.json (account acc-001, no stable id, tolerance
// 5000 øre, window 2026-03-01..2026-03-20, asOf 2026-03-20, pendingComplete true). All data synthetic.
// fast-check runs with the fixed seed of tests/helpers/money.ts.
//
// D26's "a key whose plain id is free gets no suffix" for all earlier examples is covered by the
// unchanged T019 example tests (src/ingest/dedup.examples.test.ts), which expect plain ids.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC,
  apply,
  batch,
  booked,
  emptyPlan,
  fingerprint,
  mar,
  pending,
  pendingKey,
  pendingRecord,
  plan,
  RULES,
  STABLE_RULES,
  transitioned,
} from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type {
  FetchBatch,
  FetchedTransaction,
  ImportPlan,
  IngestRecord,
  IngestRules,
} from "./index.js";
import { applyPlan } from "./index.js";

// ---- Reference for § Keys "Record id (T024)" ----

/** Canonical JSON of `[...key, "r", n]`. */
function reuseId(key: string, n: number): string {
  return JSON.stringify([...(JSON.parse(key) as unknown[]), "r", n]);
}

/** The id a new record with `key` gets when `taken` holds the ids already in use. */
function expectedId(key: string, taken: ReadonlySet<string>): string {
  if (!taken.has(key)) return key;
  let n = 1;
  while (taken.has(reuseId(key, n))) n += 1;
  return reuseId(key, n);
}

/**
 * The stored record after step 3.2 moved it from item `first` to item `next`: amount, description,
 * fields, pendingKey, rawRef and lastSeen from `next`; id, dates and the rest kept.
 */
function rekeyed(first: FetchedTransaction, next: FetchedTransaction): IngestRecord {
  return {
    ...pendingRecord(first),
    amount: next.amount,
    description: next.description,
    fields: next.fields,
    pendingKey: pendingKey(next),
    rawRef: next.rawRef,
    lastSeen: fingerprint(next),
  };
}

/** applyPlan must accept the plan; on plan-mismatch the test shows the error. */
function expectAccepted(stored: readonly IngestRecord[], p: ImportPlan): IngestRecord[] {
  const r = applyPlan(stored, p);
  expect(r.ok ? null : r.error).toBeNull();
  return r.ok ? r.value : [];
}

// ---- E21 and E22 data ----

/** Pending 03-10 −10000 "SHOP 9": pending key K1. */
const first = pending(mar(10), -10000, "SHOP 9");
/** Pending 03-10 −10300 "SHOP 9": pending key K2. */
const next = pending(mar(10), -10300, "SHOP 9");
const K1 = JSON.stringify(["p", "acc-001", "2026-03-10", -10000, "SHOP 9", 0]);
const K2 = JSON.stringify(["p", "acc-001", "2026-03-10", -10300, "SHOP 9", 0]);
const K1_R1 = JSON.stringify(["p", "acc-001", "2026-03-10", -10000, "SHOP 9", 0, "r", 1]);
const K1_R2 = JSON.stringify(["p", "acc-001", "2026-03-10", -10000, "SHOP 9", 0, "r", 2]);

/** The record E21 stores: id K1, pendingKey K2, amount −10300 (re-keyed earlier). */
const storedE21 = rekeyed(first, next);

/** The new record for `first` under id `id`: pendingKey K1, status pending, amount −10000. */
const freshFirst = (id: string): IngestRecord => ({ ...pendingRecord(first), id });

describe("Synthetic data for E21 and E22 matches the SPEC's keys", () => {
  it("K1, K2 and the suffixed ids are the canonical JSON the SPEC names", () => {
    expect(pendingKey(first)).toBe(K1);
    expect(pendingKey(next)).toBe(K2);
    expect(reuseId(K1, 1)).toBe(K1_R1);
    expect(reuseId(K1, 2)).toBe(K1_R2);
    expect(storedE21).toMatchObject({ id: K1, pendingKey: K2, amount: -10300, status: "pending" });
  });

  it("in code-unit order the suffixed id sorts before the plain id, so applyPlan's result lists it first", () => {
    // § Keys "String order": "," (0x2C) comes before "]" (0x5D).
    expect(K1_R1 < K1).toBe(true);
  });
});

describe("D24 E21 reused pending key: a re-keyed pending record still holds id K1", () => {
  const b = batch([next, first]);

  it("gives exactly one insert with id [...K1, 'r', 1], pendingKey K1, status pending; no updates, no events", () => {
    expect(plan([storedE21], b)).toEqual({
      accountId: ACC,
      inserts: [freshFirst(K1_R1)],
      updates: [],
      events: [],
    });
  });

  it("the inserted record has amount −10000 and the stored record is unchanged by applyPlan", () => {
    const after = expectAccepted([storedE21], plan([storedE21], b));
    expect(after).toEqual([freshFirst(K1_R1), storedE21]);
    expect(after.find((r) => r.id === K1_R1)?.amount).toBe(-10000);
  });

  it("planning the same batch against the result gives an empty plan", () => {
    const after = expectAccepted([storedE21], plan([storedE21], b));
    expect(plan(after, b)).toEqual(emptyPlan());
  });

  it("the plan does not depend on the order of batch.transactions", () => {
    expect(plan([storedE21], batch([first, next]))).toEqual(plan([storedE21], b));
  });

  it("reached through planImport: insert K1, re-key it to K2, then deliver K2 and K1 together", () => {
    const s1 = apply([], plan([], batch([first])));
    const s2 = apply(s1, plan(s1, batch([next])));
    expect(s2).toEqual([storedE21]);
    const p3 = plan(s2, b);
    expect(p3.inserts).toEqual([freshFirst(K1_R1)]);
    const s3 = expectAccepted(s2, p3);
    expect(plan(s3, b)).toEqual(emptyPlan());
  });
});

describe("D25 E22 freed key of a booked record", () => {
  /** E22: as E21, but booked 03-12 −10300 "SHOP 9" (bookedKey set); id K1, pendingKey K2. */
  const bookedE22 = transitioned(storedE21, booked(mar(12), -10300, "SHOP 9"));
  const b = batch([first]);

  it("the booked record has id K1, pendingKey K2 and a bookedKey", () => {
    expect(bookedE22).toMatchObject({ id: K1, pendingKey: K2, status: "booked" });
    expect(bookedE22.bookedKey).not.toBeNull();
  });

  it("a pending item with key K1 is inserted with id [...K1, 'r', 1] and pendingKey K1; booked record unchanged; no events", () => {
    expect(plan([bookedE22], b)).toEqual({
      accountId: ACC,
      inserts: [freshFirst(K1_R1)],
      updates: [],
      events: [],
    });
  });

  it("applyPlan succeeds and keeps the booked record as it was", () => {
    const after = expectAccepted([bookedE22], plan([bookedE22], b));
    expect(after).toEqual([freshFirst(K1_R1), bookedE22]);
  });

  it("reached through planImport: insert K1, re-key to K2, book it, then deliver K1 again", () => {
    const s1 = apply([], plan([], batch([first])));
    const s2 = apply(s1, plan(s1, batch([next])));
    const s3 = apply(s2, plan(s2, batch([booked(mar(12), -10300, "SHOP 9")])));
    expect(s3).toEqual([bookedE22]);
    const p4 = plan(s3, b);
    expect(p4).toEqual({ accountId: ACC, inserts: [freshFirst(K1_R1)], updates: [], events: [] });
    expect(expectAccepted(s3, p4)).toEqual([freshFirst(K1_R1), bookedE22]);
  });
});

describe("D26 the suffix takes the smallest free n", () => {
  const bookedE22 = transitioned(storedE21, booked(mar(12), -10300, "SHOP 9"));
  /** A booked record that holds id [...K1, "r", 1]; its pendingKey is K3 (−10500), not K1. */
  const third = pending(mar(10), -10500, "SHOP 9");
  const holdsR1 = {
    ...transitioned(pendingRecord(third), booked(mar(13), -10500, "SHOP 9")),
    id: K1_R1,
  };
  /** A booked record that holds id [...K1, "r", 2]; its pendingKey is K4 (−10700), not K1. */
  const fourth = pending(mar(10), -10700, "SHOP 9");
  const holdsR2 = {
    ...transitioned(pendingRecord(fourth), booked(mar(14), -10700, "SHOP 9")),
    id: K1_R2,
  };
  const b = batch([first]);

  it("ids K1 and [...K1, 'r', 1] taken: the new item with key K1 gets id [...K1, 'r', 2]", () => {
    const stored = [bookedE22, holdsR1];
    expect(plan(stored, b)).toEqual({
      accountId: ACC,
      inserts: [freshFirst(K1_R2)],
      updates: [],
      events: [],
    });
    expectAccepted(stored, plan(stored, b));
  });

  it("ids K1 and [...K1, 'r', 2] taken but [...K1, 'r', 1] free: the new item gets [...K1, 'r', 1]", () => {
    const stored = [bookedE22, holdsR2];
    expect(plan(stored, b).inserts).toEqual([freshFirst(K1_R1)]);
    expectAccepted(stored, plan(stored, b));
  });

  it("id K1 free, [...K1, 'r', 1] taken: the new item gets the plain id K1 (no suffix)", () => {
    const stored = [holdsR1];
    expect(plan(stored, b).inserts).toEqual([freshFirst(K1)]);
    expectAccepted(stored, plan(stored, b));
  });
});

// ---- D27: generated histories, built by applying earlier generated plans ----

const amountArb = fc.constantFrom(-10000, -10300, -9800, -5000, 2000);
const descriptionArb = fc.constantFrom("SHOP 9", "SHOP 10");

const pendingItemArb: fc.Arbitrary<FetchedTransaction> = fc
  .record({ day: fc.integer({ min: 8, max: 11 }), amount: amountArb, description: descriptionArb })
  .map(({ day, amount, description }) => pending(mar(day), amount, description));

const bookedItemArb: fc.Arbitrary<FetchedTransaction> = fc
  .record({
    day: fc.integer({ min: 8, max: 11 }),
    after: fc.integer({ min: 0, max: 3 }),
    amount: amountArb,
    description: descriptionArb,
  })
  .map(({ day, after, amount, description }) =>
    booked(mar(day + after), amount, description, { transactionDate: mar(day) }),
  );

/** Any batch: pending items may share dates, amounts and descriptions (look-alikes included). */
const batchArb: fc.Arbitrary<FetchBatch> = fc
  .record({
    bookedItems: fc.array(bookedItemArb, { maxLength: 3 }),
    pendingItems: fc.array(pendingItemArb, { maxLength: 5 }),
    pendingComplete: fc.boolean(),
  })
  .map(({ bookedItems, pendingItems, pendingComplete }) =>
    batch([...bookedItems, ...pendingItems], { pendingComplete }),
  );

/**
 * Batches for the stable-id rules: each item may carry an entry_reference SYN-1..SYN-3. Within one
 * batch a reference is used by at most one pending item (a later repeat gets null); two pending
 * items with one stable id in a batch are outside the SPEC (T019 Progress, SPEC-QUESTION).
 */
const stableBatchArb: fc.Arbitrary<FetchBatch> = fc
  .record({
    bookedItems: fc.array(
      fc.tuple(bookedItemArb, fc.option(fc.integer({ min: 1, max: 3 }), { nil: null })),
      { maxLength: 3 },
    ),
    pendingItems: fc.array(
      fc.tuple(pendingItemArb, fc.option(fc.integer({ min: 1, max: 3 }), { nil: null })),
      { maxLength: 4 },
    ),
    pendingComplete: fc.boolean(),
  })
  .map(({ bookedItems, pendingItems, pendingComplete }) => {
    const used = new Set<number>();
    const withRef = (n: number | null) => (n === null ? null : `SYN-${String(n)}`);
    const bookedWithRef = bookedItems.map(([t, n]) =>
      booked(t.bookingDate ?? mar(8), t.amount, t.description, {
        transactionDate: t.transactionDate,
        entryReference: withRef(n),
      }),
    );
    const pendingWithRef = pendingItems.map(([t, n]) => {
      const ref = n === null || used.has(n) ? null : n;
      if (ref !== null) used.add(ref);
      return pending(t.transactionDate, t.amount, t.description, { entryReference: withRef(ref) });
    });
    return batch([...bookedWithRef, ...pendingWithRef], { pendingComplete });
  });

/** E21 and E22 as histories, so the properties always include a reused key. */
const E21_HISTORY: FetchBatch[] = [batch([first]), batch([next]), batch([next, first])];
const E22_HISTORY: FetchBatch[] = [
  batch([first]),
  batch([next]),
  batch([booked(mar(12), -10300, "SHOP 9")]),
  batch([first]),
];

const ids = (rs: readonly { id: string }[]) => rs.map((r) => r.id);

/** Checks D27 and § Keys "Record id" for one plan against the stored set it was planned for. */
function checkStep(stored: readonly IngestRecord[], p: ImportPlan): IngestRecord[] {
  const taken = new Set(ids(stored));
  for (const r of p.inserts) {
    const key = r.status === "booked" ? r.bookedKey : r.pendingKey;
    expect(key, r.id).not.toBeNull();
    if (key !== null) expect(r.id).toBe(expectedId(key, taken));
  }
  const after = expectAccepted(stored, p);
  expect(new Set(ids(after)).size, "record ids distinct").toBe(after.length);
  const keys = after.map((r) => r.pendingKey).filter((k): k is string => k !== null);
  expect(new Set(keys).size, "non-null pendingKeys distinct").toBe(keys.length);
  return after;
}

/** Plans and applies each batch in turn, checking every step. */
function runHistory(history: readonly FetchBatch[], rules: IngestRules): IngestRecord[] {
  let stored: IngestRecord[] = [];
  for (const b of history) {
    const p = plan(stored, b, rules);
    stored = checkStep(stored, p);
  }
  return stored;
}

describe("D27 a plan from planImport is always accepted by applyPlan (generated histories)", () => {
  it("shared rules: every step is accepted, ids and non-null pendingKeys stay distinct, new ids follow § Keys", () => {
    fc.assert(
      fc.property(fc.array(batchArb, { minLength: 1, maxLength: 4 }), (history) => {
        runHistory(history, RULES);
      }),
      { examples: [[E21_HISTORY], [E22_HISTORY]] },
    );
  });

  it("stable-id rules (entry_reference): the same holds", () => {
    fc.assert(
      fc.property(fc.array(stableBatchArb, { minLength: 1, maxLength: 4 }), (history) => {
        runHistory(history, STABLE_RULES);
      }),
    );
  });

  it("idempotence after a reused key: the last batch again gives an empty plan", () => {
    fc.assert(
      fc.property(fc.array(batchArb, { minLength: 1, maxLength: 4 }), (history) => {
        const stored = runHistory(history, RULES);
        const last = history[history.length - 1];
        if (last !== undefined) expect(plan(stored, last)).toEqual(emptyPlan());
      }),
      { examples: [[E21_HISTORY], [E22_HISTORY]] },
    );
  });

  it("D26: the suffix n does not depend on the order of batch.transactions", () => {
    const withShuffledLast = fc
      .tuple(fc.array(batchArb, { maxLength: 3 }), batchArb)
      .chain(([earlier, last]) =>
        fc.tuple(
          fc.constant(earlier),
          fc.constant(last),
          fc.shuffledSubarray([...last.transactions], {
            minLength: last.transactions.length,
            maxLength: last.transactions.length,
          }),
        ),
      );
    fc.assert(
      fc.property(withShuffledLast, ([earlier, last, shuffled]) => {
        const stored = runHistory(earlier, RULES);
        const p = plan(stored, last);
        expect(plan(stored, { ...last, transactions: shuffled })).toEqual(p);
        checkStep(stored, p);
      }),
      {
        examples: [
          [[E21_HISTORY.slice(0, 2), batch([next, first]), [first, next]]],
          [[E22_HISTORY.slice(0, 3), batch([first, next]), [next, first]]],
        ],
      },
    );
  });
});
