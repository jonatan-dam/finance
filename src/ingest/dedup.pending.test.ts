// T019 ingest dedup and pending to booked: pending items, vanished and stale records, and calendar
// days (src/ingest/SPEC.md § Pending to booked steps 3–5, § Dates; acceptance criteria D12–D15, D22).
// Shared synthetic setup: window 5 days, tolerance 5000 øre, stale after 10 days, window
// 2026-03-01..2026-03-20, asOf 2026-03-20. fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC,
  addDays,
  batch,
  booked,
  bookedRecord,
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
import type { IngestRecord } from "./index.js";

describe("D12 on a complete pending list, an unmatched pending record from window.from on vanishes", () => {
  const record = pendingRecord(pending(mar(10), -5000, "SHOP 3"));

  it("pendingComplete true: becomes vanished with one pending-vanished event", () => {
    expect(plan([record], batch([]))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [{ ...record, status: "vanished" }],
      events: [{ kind: "pending-vanished", id: record.id }],
    });
  });

  it("transactionDate exactly window.from: vanishes", () => {
    const window = { from: mar(10), to: mar(20) };
    expect(plan([record], batch([], { window })).events).toEqual([
      { kind: "pending-vanished", id: record.id },
    ]);
  });

  it("pendingComplete false: stays pending, empty plan", () => {
    expect(plan([record], batch([], { pendingComplete: false }))).toEqual(emptyPlan());
  });

  it("transactionDate one day before window.from: stays pending, empty plan", () => {
    const window = { from: mar(11), to: mar(20) };
    expect(plan([record], batch([], { window }))).toEqual(emptyPlan());
  });

  it("a pending record delivered again in the batch does not vanish", () => {
    const item = pending(mar(10), -5000, "SHOP 3");
    expect(plan([pendingRecord(item)], batch([item]))).toEqual(emptyPlan());
  });

  it("a vanished or booked record is never marked vanished again", () => {
    const vanished = pendingRecord(pending(mar(11), -5000, "SHOP 3"), { status: "vanished" });
    const bookedOne = bookedRecord(booked(mar(12), -5000, "SHOP 3"));
    expect(plan([vanished, bookedOne], batch([]))).toEqual(emptyPlan());
  });
});

describe("D13 a vanished record comes back as pending or is booked", () => {
  const item = pending(mar(10), -5000, "SHOP 3");
  const vanished = pendingRecord(item, { status: "vanished" });

  it("delivered again as pending: back to pending with pending-revived", () => {
    expect(plan([vanished], batch([item]))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [{ ...vanished, status: "pending" }],
      events: [{ kind: "pending-revived", id: vanished.id }],
    });
  });

  it("matched by a booked item: booked with from vanished", () => {
    const b = booked(mar(12), -5500, "SHOP 3");
    expect(plan([vanished], batch([b]))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [transitioned(vanished, b)],
      events: [{ kind: "booked", id: vanished.id, from: "vanished", amountDiff: -500 }],
    });
  });
});

describe("D14 without a stable id, a pending item with a changed amount updates the absent stored record", () => {
  const record = pendingRecord(pending(mar(15), -30000, "HOTEL 1"));

  /** The stored record after the update from `item` (SPEC step 3.2). */
  function updatedBy(r: IngestRecord, item: ReturnType<typeof pending>): IngestRecord {
    return {
      ...r,
      amount: item.amount,
      description: item.description,
      fields: item.fields,
      pendingKey: pendingKey(item),
      rawRef: item.rawRef,
      lastSeen: fingerprint(item),
    };
  }

  it("a difference of exactly the tolerance: updated with pending-changed (before, after), no insert", () => {
    const item = pending(mar(15), -35000, "HOTEL 1 FINAL");
    expect(plan([record], batch([item]))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [updatedBy(record, item)],
      events: [{ kind: "pending-changed", id: record.id, before: -30000, after: -35000 }],
    });
  });

  it("one øre over the tolerance: the item is inserted as new and the stored record vanishes", () => {
    const item = pending(mar(15), -35001, "HOTEL 1");
    expect(plan([record], batch([item]))).toEqual({
      accountId: ACC,
      inserts: [pendingRecord(item)],
      updates: [{ ...record, status: "vanished" }],
      events: [{ kind: "pending-vanished", id: record.id }],
    });
  });

  it("another transactionDate or another sign: inserted as new, no pending-changed", () => {
    for (const item of [pending(mar(14), -30000, "HOTEL 2"), pending(mar(15), 1000, "HOTEL 1")]) {
      const p = plan([record], batch([item], { pendingComplete: false }));
      expect(p, item.description).toEqual({
        accountId: ACC,
        inserts: [pendingRecord(item)],
        updates: [],
        events: [],
      });
    }
  });

  it("a stored record that is itself delivered in the batch is not taken by another item", () => {
    const same = pending(mar(15), -30000, "HOTEL 1");
    const other = pending(mar(15), -32000, "HOTEL 1");
    expect(plan([record], batch([other, same]))).toEqual({
      accountId: ACC,
      inserts: [pendingRecord(other)],
      updates: [],
      events: [],
    });
  });

  it("with a stable id, a changed amount under the same stable id emits pending-changed (step 3.1)", () => {
    const stable = pendingRecord(pending(mar(15), -30000, "HOTEL 3", { entryReference: "SYN-3" }), {
      rules: STABLE_RULES,
    });
    const item = pending(mar(15), -31000, "HOTEL 3", { entryReference: "SYN-3" });
    const p = plan([stable], batch([item]), STABLE_RULES);
    expect(p.inserts).toEqual([]);
    expect(p.updates).toHaveLength(1);
    expect(p.updates[0]).toMatchObject({ id: stable.id, status: "pending", amount: -31000 });
    expect(p.events).toEqual([
      { kind: "pending-changed", id: stable.id, before: -30000, after: -31000 },
    ]);
  });

  it("with a stable id, a changed description alone is ignored until booking", () => {
    const stable = pendingRecord(pending(mar(15), -30000, "HOTEL 3", { entryReference: "SYN-3" }), {
      rules: STABLE_RULES,
    });
    const item = pending(mar(15), -30000, "HOTEL 3 NEW", { entryReference: "SYN-3" });
    expect(plan([stable], batch([item]), STABLE_RULES)).toEqual(emptyPlan());
  });
});

describe("D15 a pending record older than staleAfterDays on asOf emits pending-stale once", () => {
  it("exactly staleAfterDays (10) old: nothing", () => {
    const record = pendingRecord(pending(mar(10), -8000, "HOLD 1"));
    expect(plan([record], batch([], { pendingComplete: false }))).toEqual(emptyPlan());
  });

  it("staleAfterDays + 1 (11) old: pending-stale with ageDays 11, staleFlagged set, status stays pending", () => {
    const record = pendingRecord(pending(mar(9), -8000, "HOLD 1"));
    expect(plan([record], batch([], { pendingComplete: false }))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [{ ...record, status: "pending", staleFlagged: true }],
      events: [{ kind: "pending-stale", id: record.id, ageDays: 11 }],
    });
  });

  it("already stale-flagged: nothing", () => {
    const record = pendingRecord(pending(mar(1), -8000, "HOLD 1"), { staleFlagged: true });
    expect(plan([record], batch([], { pendingComplete: false }))).toEqual(emptyPlan());
  });

  it("a record that vanishes in this batch is not flagged stale", () => {
    const record = pendingRecord(pending(mar(2), -8000, "HOLD 1"));
    expect(plan([record], batch([])).events).toEqual([{ kind: "pending-vanished", id: record.id }]);
  });

  it("property: for any age, pending-stale is emitted exactly when age > staleAfterDays, with that age", () => {
    fc.assert(
      fc.property(fc.integer({ min: -3, max: 40 }), (age) => {
        const record = pendingRecord(pending(addDays(mar(20), -age), -8000, "HOLD 1"));
        const p = plan([record], batch([], { pendingComplete: false }));
        const expected =
          age > RULES.staleAfterDays
            ? [{ kind: "pending-stale", id: record.id, ageDays: age }]
            : [];
        expect(p.events).toEqual(expected);
      }),
    );
  });
});

describe("D22 match windows and stale age count calendar days (month end, year end, 29 February)", () => {
  // With pendingComplete false the unmatched record stays pending, so step 5 flags it stale: its age
  // on asOf also counts calendar days across the month end (E18) and 29 February (E19).
  it("E18: 2026-02-26 + 5 days is 2026-03-03 (booked), + 6 is 2026-03-04 (not; record 22 days old is stale)", () => {
    const window = { from: "2026-02-20", to: mar(20) };
    const record = pendingRecord(pending("2026-02-26", -6000, "SHOP 7"));
    const run = (day: string) =>
      plan([record], batch([booked(day, -6000, "SHOP 7")], { window, pendingComplete: false }));
    expect(run("2026-03-03").events).toEqual([
      { kind: "booked", id: record.id, from: "pending", amountDiff: 0 },
    ]);
    expect(run("2026-03-04")).toEqual({
      accountId: ACC,
      inserts: [bookedRecord(booked("2026-03-04", -6000, "SHOP 7"))],
      updates: [{ ...record, staleFlagged: true }],
      events: [{ kind: "pending-stale", id: record.id, ageDays: 22 }],
    });
  });

  it("E19: 2028-02-26 + 5 days is 2028-03-02 (booked), 2028-03-03 is 6 days (not; record 13 days old is stale)", () => {
    const window = { from: "2028-02-20", to: "2028-03-10" };
    const record = pendingRecord(pending("2028-02-26", -6000, "SHOP 8"));
    const run = (day: string) =>
      plan(
        [record],
        batch([booked(day, -6000, "SHOP 8")], { window, pendingComplete: false }),
        RULES,
        "2028-03-10",
      );
    expect(run("2028-03-02").events).toEqual([
      { kind: "booked", id: record.id, from: "pending", amountDiff: 0 },
    ]);
    expect(run("2028-03-03")).toEqual({
      accountId: ACC,
      inserts: [bookedRecord(booked("2028-03-03", -6000, "SHOP 8"))],
      updates: [{ ...record, staleFlagged: true }],
      events: [{ kind: "pending-stale", id: record.id, ageDays: 13 }],
    });
  });

  it("E20: 2026-12-25 is 11 days before 2027-01-05 (stale) and 10 before 2027-01-04 (not)", () => {
    const window = { from: "2026-12-20", to: "2027-01-05" };
    const record = pendingRecord(pending("2026-12-25", -8000, "HOLD 2"));
    const run = (asOf: string) =>
      plan([record], batch([], { window, pendingComplete: false }), RULES, asOf);
    expect(run("2027-01-05").events).toEqual([
      { kind: "pending-stale", id: record.id, ageDays: 11 },
    ]);
    expect(run("2027-01-04").events).toEqual([]);
  });

  it("property: a booking k calendar days after the pending date matches exactly when 0 ≤ k ≤ matchWindowDays", () => {
    // Pending dates from 2026 to 2029: every month end, two year ends and 29 February 2028.
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4 * 365 }),
        fc.integer({ min: -2, max: 8 }),
        (offset, k) => {
          const pendingDate = addDays("2026-01-01", offset);
          const bookingDate = addDays(pendingDate, k);
          const window = { from: addDays(pendingDate, -3), to: addDays(pendingDate, 10) };
          const record = pendingRecord(pending(pendingDate, -6000, "SHOP 9"));
          const p = plan(
            [record],
            batch([booked(bookingDate, -6000, "SHOP 9")], { window, pendingComplete: false }),
            RULES,
            pendingDate,
          );
          const matches = k >= 0 && k <= RULES.matchWindowDays;
          expect(p.events.some((e) => e.kind === "booked" && e.id === record.id)).toBe(matches);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("property: stale age counts calendar days across any month or year end", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4 * 365 }),
        fc.integer({ min: 0, max: 20 }),
        (offset, age) => {
          const asOf = addDays("2026-01-01", offset);
          const pendingDate = addDays(asOf, -age);
          const window = { from: pendingDate, to: asOf };
          const record = pendingRecord(pending(pendingDate, -8000, "HOLD 3"));
          const p = plan([record], batch([], { window, pendingComplete: false }), RULES, asOf);
          const expected =
            age > RULES.staleAfterDays
              ? [{ kind: "pending-stale", id: record.id, ageDays: age }]
              : [];
          expect(p.events).toEqual(expected);
        },
      ),
      { numRuns: 100 },
    );
  });
});
