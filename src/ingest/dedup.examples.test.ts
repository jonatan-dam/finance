// T019 ingest dedup and pending to booked: the synthetic examples E1–E20 of src/ingest/SPEC.md
// (§ Synthetic examples; acceptance criterion D19). Shared setup from fixtures/ingest/shared-setup.json:
// account acc-001, no stable id, window 5 days, tolerance 5000 øre, stale after 10 days, window
// 2026-03-01..2026-03-20, asOf 2026-03-20, pendingComplete true. Amounts in øre; all data synthetic.
import { readdirSync, readFileSync } from "node:fs";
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
  m,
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
import { repoPath } from "../../tests/helpers/json.js";
import type { IngestEvent, IngestRecord } from "./index.js";
import { planImport } from "./index.js";

const byId = (a: { id: string }, b: { id: string }) => byCodeUnits(a.id, b.id);

describe("D19 E1 look-alikes: two identical booked items on one day", () => {
  const coffee = booked(mar(2), -4500, "COFFEE 1");

  it("both are inserted, with ordinals 0 and 1", () => {
    expect(plan([], batch([coffee, coffee]))).toEqual({
      accountId: ACC,
      inserts: [bookedRecord(coffee, { ordinal: 0 }), bookedRecord(coffee, { ordinal: 1 })],
      updates: [],
      events: [],
    });
  });

  it("the same batch again gives an empty plan", () => {
    const after = apply([], plan([], batch([coffee, coffee])));
    expect(plan(after, batch([coffee, coffee]))).toEqual(emptyPlan());
  });
});

describe("D19 E2 overlap: a wider window delivers E1's items again", () => {
  it("inserts only the new item on 03-06", () => {
    const coffee = booked(mar(2), -4500, "COFFEE 1");
    const books = booked(mar(6), -9900, "BOOKS 1");
    const e1Window = { from: mar(1), to: mar(5) };
    const stored = apply([], plan([], batch([coffee, coffee], { window: e1Window })));
    const wider = batch([coffee, coffee, books], { window: { from: mar(1), to: mar(7) } });
    expect(plan(stored, wider)).toEqual({
      accountId: ACC,
      inserts: [bookedRecord(books)],
      updates: [],
      events: [],
    });
  });
});

describe("D19 E3 exact: a booked item with the pending item's amount", () => {
  it("transitions the pending record to booked, amountDiff 0, id unchanged", () => {
    const record = pendingRecord(pending(mar(10), -12000, "GROCERY 1"));
    const item = booked(mar(12), -12000, "GROCERY 1");
    const p = plan([record], batch([item]));
    expect(p).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [transitioned(record, item)],
      events: [{ kind: "booked", id: record.id, from: "pending", amountDiff: 0 }],
    });
    expect(p.updates[0]?.id).toBe(record.id);
  });
});

describe("D19 E4 tolerance: booked amount differs by less than the tolerance", () => {
  it("transitions with amountDiff +1450 (booked minus pending)", () => {
    const record = pendingRecord(pending(mar(10), -20000, "FUEL 1"));
    const item = booked(mar(11), -18550, "FUEL 1");
    expect(plan([record], batch([item]))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [transitioned(record, item)],
      events: [{ kind: "booked", id: record.id, from: "pending", amountDiff: 1450 }],
    });
  });
});

describe("D19 E5 over tolerance: booked amount differs by 6000 øre", () => {
  it("inserts the booked item and the pending record vanishes", () => {
    const record = pendingRecord(pending(mar(10), -10000, "SHOP 1"));
    const item = booked(mar(11), -16000, "SHOP 1");
    expect(plan([record], batch([item]))).toEqual({
      accountId: ACC,
      inserts: [bookedRecord(item)],
      updates: [{ ...record, status: "vanished" }],
      events: [{ kind: "pending-vanished", id: record.id }],
    });
  });
});

describe("D19 E6 window: booking 6 days after the pending date", () => {
  it("inserts the booked item and the pending record vanishes", () => {
    const record = pendingRecord(pending(mar(1), -7000, "SHOP 2"));
    const item = booked(mar(7), -7000, "SHOP 2");
    expect(plan([record], batch([item]))).toEqual({
      accountId: ACC,
      inserts: [bookedRecord(item)],
      updates: [{ ...record, status: "vanished" }],
      events: [{ kind: "pending-vanished", id: record.id }],
    });
  });
});

describe("D19 E7 candidates: two pending records match one booked item", () => {
  it("the closer amount (A) is booked; B vanishes", () => {
    const a = pendingRecord(pending(mar(10), -10000, "MARKET 1"));
    const b = pendingRecord(pending(mar(10), -10300, "MARKET 1"));
    const item = booked(mar(11), -10000, "MARKET 1");
    const events: IngestEvent[] = [
      { kind: "booked", id: a.id, from: "pending", amountDiff: m(0) },
      { kind: "pending-vanished", id: b.id },
    ];
    expect(plan([a, b], batch([item]))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [transitioned(a, item), { ...b, status: "vanished" }].sort(byId),
      events: events.sort(byId),
    });
  });
});

describe("D19 E8 partial fetch: pendingComplete false and no items", () => {
  it("gives an empty plan; the pending record stays pending", () => {
    const record = pendingRecord(pending(mar(10), -5000, "SHOP 3"));
    expect(plan([record], batch([], { pendingComplete: false }))).toEqual(emptyPlan());
  });
});

describe("D19 E9 revive: a vanished record is delivered again as pending", () => {
  it("returns to pending with pending-revived", () => {
    const item = pending(mar(10), -5000, "SHOP 3");
    const record = pendingRecord(item, { status: "vanished" });
    expect(plan([record], batch([item]))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [{ ...record, status: "pending" }],
      events: [{ kind: "pending-revived", id: record.id }],
    });
  });
});

describe("D19 E10 late booking: a vanished record is matched by a booked item", () => {
  it("becomes booked with event booked from vanished", () => {
    const record = pendingRecord(pending(mar(10), -5000, "SHOP 3"), { status: "vanished" });
    const item = booked(mar(13), -5000, "SHOP 3");
    expect(plan([record], batch([item]))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [transitioned(record, item)],
      events: [{ kind: "booked", id: record.id, from: "vanished", amountDiff: 0 }],
    });
  });
});

describe("D19 E11 changed booked: same key, new description", () => {
  const original = booked(mar(5), -3000, "SHOP 4");
  const record = bookedRecord(original);
  const changed = booked(mar(5), -3000, "SHOP 4 REF 9");

  it("emits booked-changed with both snapshots and updates only lastSeen", () => {
    expect(plan([record], batch([changed]))).toEqual({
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
            amount: -3000,
            bookingDate: mar(5),
            transactionDate: mar(5),
            description: "SHOP 4 REF 9",
          },
        },
      ],
    });
  });

  it("the stored description stays SHOP 4, and the same batch again gives an empty plan", () => {
    const after = apply([record], plan([record], batch([changed])));
    expect(after.find((r) => r.id === record.id)?.description).toBe("SHOP 4");
    expect(plan(after, batch([changed]))).toEqual(emptyPlan());
  });
});

describe("D19 E12 stable id: entry_reference SYN-1 from pending to booked", () => {
  it("transitions with amountDiff -200", () => {
    const record = pendingRecord(pending(mar(10), -5000, "CARD 1", { entryReference: "SYN-1" }), {
      rules: STABLE_RULES,
    });
    const item = booked(mar(12), -5200, "CARD 1", { entryReference: "SYN-1" });
    expect(record.id).toBe(JSON.stringify(["s", ACC, "SYN-1"]));
    expect(plan([record], batch([item]), STABLE_RULES)).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [transitioned(record, item, STABLE_RULES)],
      events: [{ kind: "booked", id: record.id, from: "pending", amountDiff: -200 }],
    });
  });
});

describe("D19 E13 stale: a pending item 11 days old on asOf", () => {
  const item = pending(mar(9), -8000, "HOLD 1");
  const record = pendingRecord(item);

  it("emits pending-stale once (ageDays 11) and sets staleFlagged", () => {
    expect(plan([record], batch([item]))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [{ ...record, staleFlagged: true }],
      events: [{ kind: "pending-stale", id: record.id, ageDays: 11 }],
    });
  });

  it("the next batch gives an empty plan", () => {
    const after = apply([record], plan([record], batch([item])));
    expect(plan(after, batch([item]))).toEqual(emptyPlan());
  });
});

describe("D19 E14 pending changed: the amount of a pending item changes without a stable id", () => {
  it("updates the stored record with pending-changed (before -30000, after -32000); no insert", () => {
    const record = pendingRecord(pending(mar(15), -30000, "HOTEL 1"));
    const item = pending(mar(15), -32000, "HOTEL 1");
    const updated: IngestRecord = {
      ...record,
      amount: item.amount,
      description: item.description,
      fields: item.fields,
      pendingKey: pendingKey(item),
      rawRef: item.rawRef,
      lastSeen: fingerprint(item),
    };
    expect(plan([record], batch([item]))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [updated],
      events: [{ kind: "pending-changed", id: record.id, before: -30000, after: -32000 }],
    });
  });
});

describe("D19 E15 error: a booked item without booking date", () => {
  it("returns missing-booking-date, index 0, and no plan", () => {
    const item = {
      ...booked(mar(5), -1000, "SHOP 0"),
      bookingDate: null,
      fields: { entry_reference: null, booking_date: null, amount: "-1000" },
    };
    expect(planImport([], batch([item]), RULES, mar(20))).toStrictEqual({
      ok: false,
      error: { kind: "missing-booking-date", index: 0 },
    });
  });
});

describe("D19 E16 outside window (T019): booked items dated 02-28 and 03-21", () => {
  it("gives an empty plan", () => {
    const items = [booked("2026-02-28", -4000, "SHOP 5"), booked(mar(21), -4000, "SHOP 6")];
    expect(plan([], batch(items))).toEqual(emptyPlan());
  });
});

describe("D19 E17 invalid date (T019)", () => {
  it("(a) a booked item with bookingDate 2026-02-30: invalid-date, source transaction, index 0", () => {
    const item = booked("2026-02-30", -1000, "SHOP 0");
    expect(planImport([], batch([item]), RULES, mar(20))).toStrictEqual({
      ok: false,
      error: { kind: "invalid-date", source: "transaction", index: 0 },
    });
  });

  it("(b) a valid batch with asOf 2026-3-20: invalid-date, source asOf, index null", () => {
    const item = booked(mar(5), -1000, "SHOP 0");
    expect(planImport([], batch([item]), RULES, "2026-3-20")).toStrictEqual({
      ok: false,
      error: { kind: "invalid-date", source: "asOf", index: null },
    });
  });
});

describe("D19 E18 month end (T019): February 2026 has 28 days", () => {
  const window = { from: "2026-02-20", to: mar(20) };
  const record = pendingRecord(pending("2026-02-26", -6000, "SHOP 7"));

  it("booked 03-03 is 5 days after 02-26: booked, amountDiff 0", () => {
    const item = booked(mar(3), -6000, "SHOP 7");
    expect(plan([record], batch([item], { window }))).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [transitioned(record, item)],
      events: [{ kind: "booked", id: record.id, from: "pending", amountDiff: 0 }],
    });
  });

  it("booked 03-04 is 6 days after: insert booked, pending vanishes", () => {
    const item = booked(mar(4), -6000, "SHOP 7");
    expect(plan([record], batch([item], { window }))).toEqual({
      accountId: ACC,
      inserts: [bookedRecord(item)],
      updates: [{ ...record, status: "vanished" }],
      events: [{ kind: "pending-vanished", id: record.id }],
    });
  });
});

describe("D19 E19 leap day (T019): 29 February 2028 counts", () => {
  const window = { from: "2028-02-20", to: "2028-03-10" };
  const asOf = "2028-03-10";
  const record = pendingRecord(pending("2028-02-26", -6000, "SHOP 8"));

  it("booked 2028-03-03 is 6 days after 2028-02-26: insert booked, pending vanishes", () => {
    const item = booked("2028-03-03", -6000, "SHOP 8");
    expect(plan([record], batch([item], { window }), RULES, asOf)).toEqual({
      accountId: ACC,
      inserts: [bookedRecord(item)],
      updates: [{ ...record, status: "vanished" }],
      events: [{ kind: "pending-vanished", id: record.id }],
    });
  });

  it("booked 2028-03-02 is 5 days after: booked", () => {
    const item = booked("2028-03-02", -6000, "SHOP 8");
    expect(plan([record], batch([item], { window }), RULES, asOf)).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [transitioned(record, item)],
      events: [{ kind: "booked", id: record.id, from: "pending", amountDiff: 0 }],
    });
  });
});

describe("D19 E20 year end (T019): age counts across 31 December", () => {
  const window = { from: "2026-12-20", to: "2027-01-05" };
  const item = pending("2026-12-25", -8000, "HOLD 2");
  const record = pendingRecord(item);

  it("asOf 2027-01-05 is 11 days after: pending-stale once", () => {
    const p = plan([record], batch([item], { window }), RULES, "2027-01-05");
    expect(p).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [{ ...record, staleFlagged: true }],
      events: [{ kind: "pending-stale", id: record.id, ageDays: 11 }],
    });
    const after = apply([record], p);
    expect(plan(after, batch([item], { window }), RULES, "2027-01-05")).toEqual(emptyPlan());
  });

  it("asOf 2027-01-04 is 10 days after: empty plan", () => {
    expect(plan([record], batch([item], { window }), RULES, "2027-01-04")).toEqual(emptyPlan());
  });
});

describe('D19 every ingest fixture carries "_synthetic": true', () => {
  it("fixtures/ingest/*.json", () => {
    const dir = repoPath("fixtures/ingest");
    const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const doc = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as { _synthetic?: unknown };
      expect(doc._synthetic, f).toBe(true);
    }
  });
});
