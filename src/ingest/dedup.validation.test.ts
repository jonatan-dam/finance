// T019 ingest dedup and pending to booked: errors (src/ingest/SPEC.md § Public API IngestError,
// § Dates, § Pending to booked step 1; acceptance criteria D17, D21). Each case has a single fault;
// which error wins when several apply is not specified. An error yields no plan (no `value`).
// fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  AS_OF,
  batch,
  booked,
  bookedRecord,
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
import type { FetchBatch, ImportPlan, IngestError, IngestRecord, IngestRules } from "./index.js";
import { applyPlan, planImport } from "./index.js";

/** planImport must fail with exactly this error and carry no plan. */
function expectError(
  stored: readonly IngestRecord[],
  b: FetchBatch,
  error: IngestError,
  rules: IngestRules = RULES,
  asOf: string = AS_OF,
): void {
  expect(planImport(stored, b, rules, asOf)).toStrictEqual({ ok: false, error });
}

const valid = booked(mar(5), -1000, "SHOP 0");

describe("D17 account-mismatch: a transaction or stored record of another account", () => {
  it("a transaction of another account at index 1", () => {
    const other = booked(mar(6), -1000, "SHOP 1", { accountId: "acc-999" });
    expectError([], batch([valid, other]), { kind: "account-mismatch", index: 1 });
  });

  it("a stored record of another account at index 1", () => {
    const mine = pendingRecord(pending(mar(10), -1000, "SHOP 2"));
    const theirs = pendingRecord(pending(mar(10), -1000, "SHOP 3", { accountId: "acc-999" }));
    expectError([mine, theirs], batch([]), { kind: "account-mismatch", index: 1 });
  });
});

describe("D17 missing-booking-date: a booked item with bookingDate null", () => {
  it("at index 1", () => {
    const item = { ...booked(mar(6), -1000, "SHOP 1"), bookingDate: null };
    expectError([], batch([valid, item]), { kind: "missing-booking-date", index: 1 });
  });
});

describe("D17 missing-field: a rule field that is not a key of `fields`", () => {
  it("a dedup field absent from a booked item's fields", () => {
    const item = booked(mar(6), -1000, "SHOP 1", {
      fields: { booking_date: mar(6), amount: "-1000" },
    });
    expectError([], batch([valid, item]), {
      kind: "missing-field",
      index: 1,
      field: "entry_reference",
    });
  });

  it("the stable-id field absent from a pending item's fields", () => {
    const rules: IngestRules = { ...STABLE_RULES, dedupFields: ["booking_date", "amount"] };
    const item = pending(mar(6), -1000, "SHOP 1", {
      fields: { booking_date: null, amount: "-1000" },
    });
    expectError(
      [],
      batch([valid, item]),
      { kind: "missing-field", index: 1, field: "entry_reference" },
      rules,
    );
  });

  it("a field present with value null is not missing", () => {
    expect(plan([], batch([valid])).inserts).toEqual([bookedRecord(valid)]);
  });

  it("validation covers booked items dated outside the window (step 1)", () => {
    const outside = booked("2026-02-20", -1000, "SHOP 1", {
      fields: { booking_date: "2026-02-20", amount: "-1000" },
    });
    expectError([], batch([outside]), {
      kind: "missing-field",
      index: 0,
      field: "entry_reference",
    });
  });
});

describe("D17 invalid-window: window.from after window.to", () => {
  it("from 03-20, to 03-01", () => {
    expectError([], batch([], { window: { from: mar(20), to: mar(1) } }), {
      kind: "invalid-window",
    });
  });

  it("a one-day window (from equal to to) is valid", () => {
    expect(plan([], batch([valid], { window: { from: mar(5), to: mar(5) } })).inserts).toEqual([
      bookedRecord(valid),
    ]);
  });
});

describe("D17 plan-mismatch in applyPlan", () => {
  const original = bookedRecord(valid);
  const stored = [original];

  it("an update of an unknown id", () => {
    const unknown = bookedRecord(booked(mar(7), -2000, "SHOP 7"));
    const p: ImportPlan = { ...emptyPlan(), updates: [unknown] };
    expect(applyPlan(stored, p)).toStrictEqual({
      ok: false,
      error: { kind: "plan-mismatch", id: unknown.id },
    });
  });

  it("an insert of an existing id", () => {
    const again = bookedRecord(valid);
    const p: ImportPlan = { ...emptyPlan(), inserts: [again] };
    expect(applyPlan(stored, p)).toStrictEqual({
      ok: false,
      error: { kind: "plan-mismatch", id: again.id },
    });
  });

  it("a valid plan: replaces updated ids, appends inserts, result sorted by id", () => {
    const changed = { ...original, lastSeen: "changed" };
    const added = bookedRecord(booked(mar(1), -500, "SHOP 8"));
    const p: ImportPlan = { ...emptyPlan(), inserts: [added], updates: [changed] };
    const expected = [changed, added].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    expect(applyPlan(stored, p)).toStrictEqual({ ok: true, value: expected });
  });
});

/** Invalid date strings from D21, plus more of each kind. */
const INVALID_DATES = [
  "2026-02-30",
  "2026-3-01",
  "2027-02-29",
  "",
  "2026-04-31",
  "2026-13-01",
  "2026-00-10",
  "2026-01-00",
  "2026-01-32",
  "1900-02-29",
  "2100-02-29",
  "26-03-01",
  "2026/03/01",
  "2026-03-01T00:00",
  " 2026-03-01",
  "2026-03-1",
  "２０２６-03-01",
];

describe("D21 invalid-date with the right source and index (T019)", () => {
  for (const bad of INVALID_DATES) {
    const label = JSON.stringify(bad);

    it(`${label} as a pending item's transactionDate: source transaction, index 1`, () => {
      expectError([], batch([valid, pending(bad, -1000, "SHOP 1")]), {
        kind: "invalid-date",
        source: "transaction",
        index: 1,
      });
    });

    it(`${label} as a booked item's bookingDate: source transaction, index 1`, () => {
      const item = booked(bad, -1000, "SHOP 1", { transactionDate: mar(6) });
      expectError([], batch([valid, item]), {
        kind: "invalid-date",
        source: "transaction",
        index: 1,
      });
    });

    it(`${label} as a booked item's transactionDate: source transaction, index 1`, () => {
      const item = booked(mar(6), -1000, "SHOP 1", { transactionDate: bad });
      expectError([], batch([valid, item]), {
        kind: "invalid-date",
        source: "transaction",
        index: 1,
      });
    });

    it(`${label} as a stored record's transactionDate: source record, index 1`, () => {
      const ok0 = pendingRecord(pending(mar(10), -1000, "SHOP 2"));
      const bad1 = pendingRecord(pending(bad, -1000, "SHOP 3"));
      expectError([ok0, bad1], batch([]), { kind: "invalid-date", source: "record", index: 1 });
    });

    it(`${label} as a stored record's bookingDate: source record, index 1`, () => {
      const ok0 = bookedRecord(booked(mar(4), -1000, "SHOP 2"));
      const bad1 = bookedRecord(booked(bad, -1000, "SHOP 3", { transactionDate: mar(3) }));
      expectError([ok0, bad1], batch([]), { kind: "invalid-date", source: "record", index: 1 });
    });

    it(`${label} as window.from: source window, index null`, () => {
      expectError([], batch([], { window: { from: bad, to: mar(20) } }), {
        kind: "invalid-date",
        source: "window",
        index: null,
      });
    });

    // window.to: only values that are not code-unit-smaller than window.from, so the case has a
    // single fault (no invalid-window as well).
    if (bad >= "2000") {
      it(`${label} as window.to: source window, index null`, () => {
        expectError([], batch([], { window: { from: "2000-01-01", to: bad } }), {
          kind: "invalid-date",
          source: "window",
          index: null,
        });
      });
    }

    it(`${label} as asOf: source asOf, index null`, () => {
      expectError(
        [],
        batch([valid]),
        { kind: "invalid-date", source: "asOf", index: null },
        RULES,
        bad,
      );
    });
  }
});

describe("D21 valid dates are accepted (T019)", () => {
  it('"2028-02-29" is valid everywhere a date is validated', () => {
    const leap = "2028-02-29";
    const window = { from: leap, to: leap };
    const stored = [pendingRecord(pending(leap, -1000, "SHOP 2"), { staleFlagged: true })];
    const items = [booked(leap, -2000, "SHOP 3"), pending(leap, -1000, "SHOP 2")];
    expect(planImport(stored, batch(items, { window }), RULES, leap).ok).toBe(true);
  });

  it('"2000-02-29" (divisible by 400) and "2026-12-31" are valid', () => {
    for (const date of ["2000-02-29", "2026-12-31"])
      expect(
        planImport([], batch([], { window: { from: date, to: date } }), RULES, date).ok,
        date,
      ).toBe(true);
  });

  it("property: every real calendar day from 1900 to 2199 is a valid asOf", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1900, max: 2199 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 31 }),
        (y, m, d) => {
          const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
          const date = `${String(y)}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
          const r = planImport([], batch([]), RULES, date);
          if (d <= last) expect(r.ok, date).toBe(true);
          else
            expect(r, date).toStrictEqual({
              ok: false,
              error: { kind: "invalid-date", source: "asOf", index: null },
            });
        },
      ),
    );
  });
});
