// T019 ingest dedup and pending to booked: booked items (src/ingest/SPEC.md § Keys, § Pending to
// booked steps 1a and 2; acceptance criteria D3, D4, D6–D11, D16, D20). Shared synthetic setup:
// window 5 days, tolerance 5000 øre, window 2026-03-01..2026-03-20, asOf 2026-03-20.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC,
  apply,
  batch,
  booked,
  bookedRecord,
  byCodeUnits,
  emptyPlan,
  fingerprint,
  mar,
  pending,
  pendingRecord,
  plan,
  RULES,
  STABLE_RULES,
  transitioned,
} from "../../tests/helpers/ingest.js";
import type { ImportPlan, IngestRecord, IngestRules } from "./index.js";

/** Ids of the records that got a `booked` event (were transitioned). */
function bookedIds(p: ImportPlan): string[] {
  return p.events.filter((e) => e.kind === "booked").map((e) => e.id);
}

describe("D3 look-alike booked items in one batch are all inserted, numbered by fingerprint", () => {
  it("two items with identical key fields but different text: ordinals 0 and 1 by fingerprint order", () => {
    const a = booked(mar(4), -2500, "KIOSK A");
    const b = booked(mar(4), -2500, "KIOSK B");
    const [first, second] = [a, b].sort((x, y) => byCodeUnits(fingerprint(x), fingerprint(y)));
    if (first === undefined || second === undefined) throw new Error("test setup");
    expect(plan([], batch([b, a])).inserts).toEqual([
      bookedRecord(first, { ordinal: 0 }),
      bookedRecord(second, { ordinal: 1 }),
    ]);
  });

  it("three identical items get ordinals 0, 1 and 2", () => {
    const item = booked(mar(4), -2500, "KIOSK A");
    expect(plan([], batch([item, item, item])).inserts).toEqual(
      [0, 1, 2].map((ordinal) => bookedRecord(item, { ordinal })),
    );
  });

  it("the same item on two different days gets ordinal 0 on each day", () => {
    const d4 = booked(mar(4), -2500, "KIOSK A");
    const d5 = booked(mar(5), -2500, "KIOSK A");
    expect(plan([], batch([d4, d5])).inserts).toEqual([bookedRecord(d4), bookedRecord(d5)]);
  });
});

describe("D4 overlapping whole-day windows insert each booked item once", () => {
  it("the second batch inserts only the item outside the first window", () => {
    const i2 = booked(mar(2), -1000, "SHOP A");
    const i5 = booked(mar(5), -2000, "SHOP B");
    const i9 = booked(mar(9), -3000, "SHOP C");
    const i12 = booked(mar(12), -4000, "SHOP D");
    const first = batch([i2, i5, i9], { window: { from: mar(1), to: mar(10) } });
    const second = batch([i5, i9, i12], { window: { from: mar(5), to: mar(15) } });
    const stored = apply([], plan([], first));
    const p = plan(stored, second);
    expect(p).toEqual({ accountId: ACC, inserts: [bookedRecord(i12)], updates: [], events: [] });
    expect(apply(stored, p)).toHaveLength(4);
  });
});

describe("D6 a stored booked key with a different fingerprint emits booked-changed", () => {
  // Key on entry_reference only, so amount and dates can change under the same key.
  const rules: IngestRules = { ...RULES, dedupFields: ["entry_reference"] };
  const original = booked(mar(5), -3000, "SHOP 4", { entryReference: "SYN-7" });
  const record = bookedRecord(original, { rules });
  const changed = booked(mar(5), -3500, "SHOP 4 NEW", {
    entryReference: "SYN-7",
    transactionDate: mar(3),
  });

  it("one booked-changed with both snapshots; stored amount, dates and text unchanged", () => {
    expect(plan([record], batch([changed]), rules)).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [{ ...record, lastSeen: fingerprint(changed) }],
      events: [
        {
          kind: "booked-changed",
          id: record.id,
          stored: {
            amount: -3000,
            bookingDate: mar(5),
            transactionDate: mar(5),
            description: "SHOP 4",
          },
          delivered: {
            amount: -3500,
            bookingDate: mar(5),
            transactionDate: mar(3),
            description: "SHOP 4 NEW",
          },
        },
      ],
    });
  });

  it("repeating the batch emits nothing", () => {
    const after = apply([record], plan([record], batch([changed]), rules));
    expect(plan(after, batch([changed]), rules)).toEqual(emptyPlan());
  });

  it("the same fingerprint as lastSeen emits nothing", () => {
    expect(plan([record], batch([original]), rules)).toEqual(emptyPlan());
  });
});

describe("D7 with a stable id, the open record with the same stableId is transitioned regardless of amount or dates", () => {
  const item = pending(mar(10), -5000, "CARD 1", { entryReference: "SYN-1" });
  const record = pendingRecord(item, { rules: STABLE_RULES });

  it("booking 9 days later with a difference far over the tolerance: booked, amountDiff booked − pending", () => {
    const b = booked(mar(19), -90000, "CARD 1 FINAL", { entryReference: "SYN-1" });
    const p = plan([record], batch([b]), STABLE_RULES);
    expect(p).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [transitioned(record, b, STABLE_RULES)],
      events: [{ kind: "booked", id: record.id, from: "pending", amountDiff: -85000 }],
    });
    expect(p.updates[0]?.id).toBe(record.id);
  });

  it("booking dated before the pending date: still booked", () => {
    const b = booked(mar(8), -5000, "CARD 1", { entryReference: "SYN-1" });
    expect(bookedIds(plan([record], batch([b]), STABLE_RULES))).toEqual([record.id]);
  });

  it("a vanished record with the same stableId: booked from vanished", () => {
    const vanished = pendingRecord(item, { rules: STABLE_RULES, status: "vanished" });
    const b = booked(mar(12), -5100, "CARD 1", { entryReference: "SYN-1" });
    expect(plan([vanished], batch([b]), STABLE_RULES).events).toEqual([
      { kind: "booked", id: vanished.id, from: "vanished", amountDiff: -100 },
    ]);
  });
});

describe("D8 without a stable id, matching needs same sign, difference ≤ tolerance and booking in [date, date + window]", () => {
  /** Plans one stored pending record (03-10 unless given) against one booked item. */
  function outcome(pendingAmount: number, bookedAmount: number, bookingDay: number) {
    const record = pendingRecord(pending(mar(10), pendingAmount, "SHOP X"));
    const item = booked(mar(bookingDay), bookedAmount, "SHOP X");
    const p = plan([record], batch([item], { pendingComplete: false }));
    return { record, item, p };
  }

  it("a difference of exactly the tolerance (5000) matches, below and above the pending amount", () => {
    for (const bookedAmount of [-15000, -5000]) {
      const { record, item, p } = outcome(-10000, bookedAmount, 11);
      expect(p.updates, String(bookedAmount)).toEqual([transitioned(record, item)]);
      expect(p.inserts, String(bookedAmount)).toEqual([]);
    }
  });

  it("one øre over the tolerance does not match: the booked item is inserted as new", () => {
    for (const bookedAmount of [-15001, -4999]) {
      const { item, p } = outcome(-10000, bookedAmount, 11);
      expect(p, String(bookedAmount)).toEqual({
        accountId: ACC,
        inserts: [bookedRecord(item)],
        updates: [],
        events: [],
      });
    }
  });

  it("booking exactly matchWindowDays (5) after matches; on the pending date matches", () => {
    for (const day of [15, 10]) {
      const { record, p } = outcome(-10000, -10000, day);
      expect(bookedIds(p), `03-${String(day)}`).toEqual([record.id]);
    }
  });

  it("booking one day more than the window (6 days), or one day before the pending date, does not match", () => {
    for (const day of [16, 9]) {
      const { item, p } = outcome(-10000, -10000, day);
      expect(p.inserts, `03-${String(day)}`).toEqual([bookedRecord(item)]);
      expect(bookedIds(p), `03-${String(day)}`).toEqual([]);
    }
  });

  it("different signs never match, even within the tolerance (negative, zero, positive)", () => {
    for (const [pendingAmount, bookedAmount] of [
      [-3000, 1000],
      [-2000, 0],
      [0, 2000],
      [3000, -1000],
    ] as const) {
      const { p } = outcome(pendingAmount, bookedAmount, 11);
      expect(bookedIds(p), `${String(pendingAmount)} → ${String(bookedAmount)}`).toEqual([]);
      expect(p.inserts, `${String(pendingAmount)} → ${String(bookedAmount)}`).toHaveLength(1);
    }
  });

  it("the same sign matches: zero with zero, positive with positive", () => {
    for (const [pendingAmount, bookedAmount] of [
      [0, 0],
      [2000, 3000],
    ] as const) {
      const { record, p } = outcome(pendingAmount, bookedAmount, 11);
      expect(bookedIds(p), `${String(pendingAmount)} → ${String(bookedAmount)}`).toEqual([
        record.id,
      ]);
    }
  });
});

describe("D9 with several candidates: smallest amount difference, then earliest transactionDate, then smallest id", () => {
  const item = booked(mar(11), -10000, "SHOP Y");
  const run = (records: IngestRecord[]) =>
    bookedIds(plan(records, batch([item], { pendingComplete: false })));

  it("the smallest amount difference wins", () => {
    const far = pendingRecord(pending(mar(10), -10300, "SHOP Y"));
    const near = pendingRecord(pending(mar(10), -10100, "SHOP Y"));
    expect(run([far, near])).toEqual([near.id]);
  });

  it("with equal differences, the earliest transactionDate wins", () => {
    const earlier = pendingRecord(pending(mar(9), -10200, "SHOP Y"));
    const later = pendingRecord(pending(mar(10), -9800, "SHOP Y"));
    expect(run([later, earlier])).toEqual([earlier.id]);
  });

  it("with equal differences and dates, the smallest id (code-unit order) wins", () => {
    const a = pendingRecord(pending(mar(10), -10200, "SHOP Y"));
    const b = pendingRecord(pending(mar(10), -9800, "SHOP Y"));
    const smallest = [a.id, b.id].sort(byCodeUnits)[0];
    expect(run([b, a])).toEqual([smallest]);
  });
});

describe("D10 with pendingHasStableId true, no tolerance-based matching happens", () => {
  it("a pending record without stable id and an exactly matching booked item without stable id: inserted as new", () => {
    const record = pendingRecord(pending(mar(10), -5000, "CARD 2"), { rules: STABLE_RULES });
    const item = booked(mar(11), -5000, "CARD 2");
    expect(plan([record], batch([item]), STABLE_RULES)).toEqual({
      accountId: ACC,
      inserts: [bookedRecord(item, { rules: STABLE_RULES })],
      updates: [{ ...record, status: "vanished" }],
      events: [{ kind: "pending-vanished", id: record.id }],
    });
  });

  it("a booked item whose stable id differs from the open record's: inserted as new", () => {
    const record = pendingRecord(pending(mar(10), -5000, "CARD 3", { entryReference: "SYN-4" }), {
      rules: STABLE_RULES,
    });
    const item = booked(mar(11), -5000, "CARD 3", { entryReference: "SYN-5" });
    const p = plan([record], batch([item], { pendingComplete: false }), STABLE_RULES);
    expect(p).toEqual({
      accountId: ACC,
      inserts: [bookedRecord(item, { rules: STABLE_RULES })],
      updates: [],
      events: [],
    });
  });
});

describe("D11 each record is transitioned at most once; a late pending copy of a booked record is ignored", () => {
  const item = pending(mar(10), -10000, "SHOP Z");
  const record = pendingRecord(item);

  it("two booked items that both match one record: the earlier booking transitions it, the other is inserted", () => {
    const b11 = booked(mar(11), -10000, "SHOP Z");
    const b12 = booked(mar(12), -10000, "SHOP Z");
    expect(plan([record], batch([b12, b11]))).toEqual({
      accountId: ACC,
      inserts: [bookedRecord(b12)],
      updates: [transitioned(record, b11)],
      events: [{ kind: "booked", id: record.id, from: "pending", amountDiff: 0 }],
    });
  });

  it("a pending item whose pendingKey belongs to a stored booked record is ignored", () => {
    const wasBooked = transitioned(record, booked(mar(11), -10000, "SHOP Z"));
    expect(plan([wasBooked], batch([item]))).toEqual(emptyPlan());
  });

  it("a booked item and the pending copy in one batch: one transition, no revive and no insert", () => {
    const b11 = booked(mar(11), -10000, "SHOP Z");
    expect(plan([record], batch([item, b11]))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [transitioned(record, b11)],
      events: [{ kind: "booked", id: record.id, from: "pending", amountDiff: 0 }],
    });
  });
});

describe("D16 a booked record missing from a later batch whose window covers it is unchanged", () => {
  it("empty batch: empty plan", () => {
    const record = bookedRecord(booked(mar(5), -3000, "SHOP 4"));
    expect(plan([record], batch([]))).toEqual(emptyPlan());
  });

  it("batch with other items: only those are planned", () => {
    const record = bookedRecord(booked(mar(5), -3000, "SHOP 4"));
    const other = booked(mar(6), -1000, "SHOP 9");
    expect(plan([record], batch([other]))).toEqual({
      accountId: ACC,
      inserts: [bookedRecord(other)],
      updates: [],
      events: [],
    });
  });
});

describe("D20 booked items dated outside the batch window are left out (T019)", () => {
  it("items on exactly window.from and window.to are planned as usual", () => {
    const first = booked(mar(1), -4000, "SHOP 5");
    const last = booked(mar(20), -4000, "SHOP 5");
    expect(plan([], batch([last, first])).inserts).toEqual([
      bookedRecord(first),
      bookedRecord(last),
    ]);
  });

  it("adding items one day before and one day after the window does not change the plan or ordinals", () => {
    const look = booked(mar(1), -4000, "SHOP 5");
    const dayBefore = booked("2026-02-28", -4000, "SHOP 5");
    const dayAfter = booked(mar(21), -4000, "SHOP 5");
    const expected = {
      accountId: ACC,
      inserts: [bookedRecord(look, { ordinal: 0 }), bookedRecord(look, { ordinal: 1 })],
      updates: [],
      events: [],
    };
    expect(plan([], batch([look, look]))).toEqual(expected);
    expect(plan([], batch([dayBefore, look, dayAfter, look]))).toEqual(expected);
  });

  it("an outside item never transitions an open record", () => {
    // Pending 02-26 (before window.from, so it is not marked vanished; already stale-flagged).
    const record = pendingRecord(pending("2026-02-26", -4000, "SHOP 5"), { staleFlagged: true });
    const item = booked("2026-02-28", -4000, "SHOP 5");
    expect(plan([record], batch([item]))).toEqual(emptyPlan());
  });

  it("an outside item after window.to does not save a pending record from vanishing", () => {
    const record = pendingRecord(pending(mar(18), -4000, "SHOP 6"));
    const item = booked(mar(21), -4000, "SHOP 6");
    expect(plan([record], batch([item]))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [{ ...record, status: "vanished" }],
      events: [{ kind: "pending-vanished", id: record.id }],
    });
  });

  it("an outside item with a stored booked key and a new fingerprint emits no booked-changed", () => {
    const record = bookedRecord(booked("2026-02-25", -4000, "SHOP 5"));
    const changed = booked("2026-02-25", -4000, "SHOP 5 CHANGED");
    expect(plan([record], batch([changed]))).toEqual(emptyPlan());
  });

  it("pending items are never left out: a pending item dated before window.from is inserted", () => {
    const item = pending("2026-02-27", -4000, "SHOP 7");
    expect(plan([], batch([item]), RULES, mar(5))).toEqual({
      accountId: ACC,
      inserts: [pendingRecord(item)],
      updates: [],
      events: [],
    });
  });
});
