// Shared helpers for the Actual push tests (src/actual-sync/push.*.test.ts, T048): the synthetic
// examples of src/actual-sync/SPEC.md, builders for records and entries, and `carryOut`, which applies a
// plan to a list of entries as SPEC § Invariants describes. Test code only; all data is synthetic.
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import type {
  ActualAccount,
  ActualBalance,
  ActualEntry,
  PushAccountConfig,
  PushAccountIssue,
  PushError,
  PushPlan,
  PushRecord,
  PushTarget,
} from "../../src/actual-sync/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import { planPush } from "../../src/actual-sync/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate, Money } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { ore } from "../../src/core/index.js";
import { readJson } from "./json.js";

// ---- The SPEC's synthetic examples ----

type PlanExample = {
  readonly id: string;
  readonly title: string;
  /** Fields that differ from the shared record r1. */
  readonly record: Partial<PushRecord>;
  /** For each entry, the fields that differ from the shared entry e1. */
  readonly entries: readonly Partial<ActualEntry>[];
  readonly pushed: readonly string[];
  readonly expected: Omit<PushPlan, "target">;
};

type Examples = {
  readonly _synthetic: boolean;
  readonly shared: {
    readonly target: PushTarget;
    readonly record: PushRecord;
    readonly entry: ActualEntry;
  };
  readonly plans: readonly PlanExample[];
  readonly error: { readonly record: Partial<PushRecord>; readonly expected: PushError };
  readonly accounts: {
    readonly configured: readonly PushAccountConfig[];
    readonly actual: readonly ActualAccount[];
    readonly expected: {
      readonly targets: readonly PushTarget[];
      readonly issues: readonly PushAccountIssue[];
    };
  };
  readonly balance: {
    readonly entries: readonly Partial<ActualEntry>[];
    readonly expected: ActualBalance;
  };
};

export const EXAMPLES = readJson("fixtures/actual-sync/push-examples.json") as unknown as Examples;

/** The shared target: acc-001 → act-001, start date 2026-03-01. */
export const TARGET: PushTarget = EXAMPLES.shared.target;

// ---- Builders ----

/** Money from a whole number of øre (synthetic amounts). */
export const m = (n: number): Money => ore(n);

/** The shared record r1 (pending, 2026-03-10, −12000, "GROCERY 1") with other fields where given. */
export function record(o: Partial<PushRecord> = {}): PushRecord {
  return { ...EXAMPLES.shared.record, ...o };
}

/** r1 when booked: booking date 2026-03-12. */
export function booked(o: Partial<PushRecord> = {}): PushRecord {
  return record({ status: "booked", bookingDate: "2026-03-12", ...o });
}

/** r1 after the bank dropped the pending item. */
export function vanished(o: Partial<PushRecord> = {}): PushRecord {
  return record({ status: "vanished", ...o });
}

/** The shared entry e1: what Actual holds after r1 was pushed as pending. */
export function entry(o: Partial<ActualEntry> = {}): ActualEntry {
  return { ...EXAMPLES.shared.entry, ...o };
}

/** e1 after r1 was pushed as booked: 2026-03-12, cleared. */
export function bookedEntry(o: Partial<ActualEntry> = {}): ActualEntry {
  return entry({ date: "2026-03-12", cleared: true, ...o });
}

// ---- Running the API ----

/** The plan for the shared target; fails the test with the error kind if there is none. */
export function plan(
  records: readonly PushRecord[],
  entries: readonly ActualEntry[] = [],
  pushed: readonly string[] = [],
): PushPlan {
  const r = planPush(TARGET, records, entries, pushed);
  if (!r.ok) expect.fail(`expected a plan, got error ${r.error.kind}`);
  return r.value;
}

/** A complete plan for the shared target: lists that are not given are empty. */
export function planOf(o: Partial<PushPlan> = {}): PushPlan {
  return {
    target: TARGET,
    creates: [],
    updates: [],
    deletes: [],
    kept: [],
    pushedAfter: [],
    ...o,
  };
}

/** The date push gives an entry: the booking date when booked, else the transaction date. */
export function dateOf(r: PushRecord): IsoDate {
  return r.status === "booked" && r.bookingDate !== null ? r.bookingDate : r.transactionDate;
}

// ---- Carrying out a plan (SPEC § Invariants) ----

type Operations = Pick<PushPlan, "creates" | "updates" | "deletes">;

/**
 * The entries after the operations. Each create gets a new `actualId` and is not reconciled, split or a
 * transfer. Fails the test when an update or delete names an entry that does not exist.
 */
export function carryOut(entries: readonly ActualEntry[], ops: Operations): ActualEntry[] {
  const result = new Map(entries.map((e) => [e.actualId, e]));
  for (const u of ops.updates) {
    const before = result.get(u.actualId);
    if (before === undefined) expect.fail("an update names an entry that does not exist");
    result.set(u.actualId, { ...before, ...u.changes });
  }
  for (const d of ops.deletes)
    if (!result.delete(d.actualId)) expect.fail("a delete names an entry that does not exist");
  let n = 0;
  for (const c of ops.creates) {
    while (result.has(`new-${String(n)}`)) n += 1;
    const actualId = `new-${String(n)}`;
    result.set(actualId, {
      actualId,
      importedId: c.importedId,
      amount: c.amount,
      date: c.date,
      cleared: c.cleared,
      reconciled: false,
      split: false,
      transfer: false,
    });
  }
  return [...result.values()];
}

// ---- Order and change checks ----

/** Sorted by UTF-16 code unit (the `<` operator), never by locale (SPEC § Values, Order). */
export function sorted(ids: readonly string[]): string[] {
  return [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Freezes a value and everything in it, so that any later change throws. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}
