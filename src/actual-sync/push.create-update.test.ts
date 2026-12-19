// T048 Actual push: creating, updating and deleting the app's own entries, and the start date
// (src/actual-sync/SPEC.md § Values, § Planning rules; acceptance criteria P2 to P5 and P9).
// Shared setup: record r1 is −12000 on 2026-03-10, booked 2026-03-12; e1 is its entry in Actual;
// the start date is 2026-03-01. All values are synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  booked,
  bookedEntry,
  carryOut,
  entry,
  m,
  plan,
  planOf,
  record,
  vanished,
} from "../../tests/helpers/actual-sync.js";
import type { ActualEntry, EntryUpdate, PushRecord } from "./index.js";

describe("P2 a record without an entry is created", () => {
  it("pending: transaction date, uncleared", () => {
    const [created] = plan([record()]).creates;
    expect(created).toMatchObject({ date: "2026-03-10", cleared: false });
  });

  it("pending with a booking date already known: still the transaction date, uncleared", () => {
    const [created] = plan([record({ bookingDate: "2026-03-14" })]).creates;
    expect(created).toMatchObject({ date: "2026-03-10", cleared: false });
  });

  it("booked: booking date, cleared", () => {
    const [created] = plan([booked()]).creates;
    expect(created).toMatchObject({ date: "2026-03-12", cleared: true });
  });

  it("has exactly the keys importedId, date, amount, payeeName and cleared", () => {
    for (const r of [record(), booked(), booked({ description: "" })]) {
      const [created] = plan([r]).creates;
      expect(Object.keys(created ?? {}).sort()).toEqual([
        "amount",
        "cleared",
        "date",
        "importedId",
        "payeeName",
      ]);
    }
  });

  it("the amount is the same integer with the same sign", () => {
    for (const amount of [-12000, -1, 0, 1, 45_000_00, Number.MAX_SAFE_INTEGER]) {
      const [created] = plan([booked({ amount: m(amount) })]).creates;
      expect(created?.amount).toBe(amount);
    }
  });

  it("importedId is the record id, unchanged", () => {
    const id = '["p","acc-001","2026-03-10",-12000,"GROCERY 1",0]';
    const result = plan([record({ id })]);
    expect(result.creates[0]?.importedId).toBe(id);
    expect(result.pushedAfter).toEqual([id]);
  });

  it('payeeName is the description unchanged, and null for ""', () => {
    const payee = (description: string) => plan([record({ description })]).creates[0]?.payeeName;
    expect(payee("Café  Blåbær 12,50")).toBe("Café  Blåbær 12,50");
    expect(payee("")).toBeNull();
  });
});

describe("P3 a pending record with an entry becomes booked", () => {
  const cases: [string, PushRecord, EntryUpdate["changes"]][] = [
    [
      "another date and amount: date, amount and cleared",
      booked({ amount: m(-12550) }),
      { date: "2026-03-12", amount: m(-12550), cleared: true },
    ],
    ["another date: date and cleared", booked(), { date: "2026-03-12", cleared: true }],
    [
      "another amount: amount and cleared",
      booked({ bookingDate: "2026-03-10", amount: m(-12550) }),
      { amount: m(-12550), cleared: true },
    ],
    ["same date and amount: cleared", booked({ bookingDate: "2026-03-10" }), { cleared: true }],
  ];
  for (const [title, after, changes] of cases) {
    it(`one update with only the fields that differ, and no create; ${title}`, () => {
      // toStrictEqual: a key that does not differ must be absent, not undefined.
      expect(plan([after], [entry()], ["r1"])).toStrictEqual(
        planOf({
          updates: [{ actualId: "e1", importedId: "r1", changes }],
          pushedAfter: ["r1"],
        }),
      );
    });
  }
});

describe("P4 an entry the user has changed is updated back to the record's values", () => {
  const cases: [string, PushRecord, ActualEntry, EntryUpdate["changes"]][] = [
    ["re-dated", booked(), bookedEntry({ date: "2026-03-20" }), { date: "2026-03-12" }],
    ["re-priced", booked(), bookedEntry({ amount: m(-9900) }), { amount: m(-12000) }],
    ["opposite sign", booked(), bookedEntry({ amount: m(12000) }), { amount: m(-12000) }],
    ["marked uncleared", booked(), bookedEntry({ cleared: false }), { cleared: true }],
    ["marked cleared while pending", record(), entry({ cleared: true }), { cleared: false }],
    [
      "re-dated and re-priced while pending",
      record(),
      entry({ date: "2026-03-09", amount: m(0) }),
      { date: "2026-03-10", amount: m(-12000) },
    ],
  ];
  for (const [title, r, e, changes] of cases) {
    it(title, () => {
      expect(plan([r], [e], ["r1"])).toStrictEqual(
        planOf({
          updates: [{ actualId: "e1", importedId: "r1", changes }],
          pushedAfter: ["r1"],
        }),
      );
    });
  }

  it("nothing differs: no update, for a pending and for a booked record", () => {
    expect(plan([record()], [entry()], ["r1"])).toStrictEqual(planOf({ pushedAfter: ["r1"] }));
    expect(plan([booked()], [bookedEntry()], ["r1"])).toStrictEqual(
      planOf({ pushedAfter: ["r1"] }),
    );
  });

  it("the payee is never part of an update: another description alone changes nothing", () => {
    const renamed = booked({ description: "GROCERY 1 OSLO" });
    expect(plan([renamed], [bookedEntry()], ["r1"])).toStrictEqual(planOf({ pushedAfter: ["r1"] }));
  });
});

describe("P5 a vanished record", () => {
  it("with one entry gives one delete, and its id is not in pushedAfter", () => {
    expect(plan([vanished()], [entry()], ["r1", "r2"])).toStrictEqual(
      planOf({ deletes: [{ actualId: "e1", importedId: "r1" }], pushedAfter: ["r2"] }),
    );
  });

  it("is deleted also when the user changed the entry, or the pushed list was not saved", () => {
    const changed = entry({ date: "2026-03-11", amount: m(-500), cleared: true });
    expect(plan([vanished()], [changed], [])).toStrictEqual(
      planOf({ deletes: [{ actualId: "e1", importedId: "r1" }] }),
    );
  });

  it("without an entry gives nothing, and its id leaves the pushed list", () => {
    expect(plan([vanished()], [], ["r1"])).toStrictEqual(planOf());
    expect(plan([vanished()], [], [])).toStrictEqual(planOf());
  });

  it("is created again when the same record is later pending or booked", () => {
    const first = plan([vanished()], [entry()], ["r1"]);
    const entries = carryOut([entry()], first);
    expect(entries).toEqual([]);
    for (const back of [record(), booked()]) {
      const next = plan([back], entries, first.pushedAfter);
      expect(next.creates.map((c) => c.importedId)).toEqual(["r1"]);
      expect(next.kept).toEqual([]);
      expect(next.pushedAfter).toEqual(["r1"]);
    }
  });
});

describe("P9 the start date stops creation only", () => {
  const onDay = (status: "pending" | "booked", day: string): PushRecord =>
    status === "pending"
      ? record({ transactionDate: day })
      : booked({ transactionDate: "2026-02-20", bookingDate: day });

  for (const status of ["pending", "booked"] as const) {
    it(`${status}, no entry: the day before gives nothing, the start date itself is created`, () => {
      expect(plan([onDay(status, "2026-02-28")])).toStrictEqual(planOf());
      expect(plan([onDay(status, "2026-03-01")]).creates).toMatchObject([{ date: "2026-03-01" }]);
    });
  }

  it("a booked record is judged by its booking date, also when the purchase is on or after the start", () => {
    const r = booked({ transactionDate: "2026-03-01", bookingDate: "2026-02-28" });
    expect(plan([r])).toStrictEqual(planOf());
  });

  it("a pending record from before the start date is created once it is booked on or after it", () => {
    const before = record({ transactionDate: "2026-02-27" });
    const first = plan([before]);
    expect(first).toStrictEqual(planOf());
    const after = { ...before, status: "booked" as const, bookingDate: "2026-03-01" };
    expect(plan([after], [], first.pushedAfter).creates).toMatchObject([
      { importedId: "r1", date: "2026-03-01", cleared: true },
    ]);
  });

  it("without an entry but in the pushed list: nothing, not kept as deleted; the id stays in the list", () => {
    const r = record({ transactionDate: "2026-02-27" });
    expect(plan([r], [], ["r1"])).toStrictEqual(planOf({ pushedAfter: ["r1"] }));
  });

  it("a record before the start date that has an entry is still updated or deleted", () => {
    const e = entry({ date: "2026-02-27" });
    const early = { transactionDate: "2026-02-27", amount: m(-12550) };
    expect(plan([record(early)], [e], ["r1"])).toStrictEqual(
      planOf({
        updates: [{ actualId: "e1", importedId: "r1", changes: { amount: m(-12550) } }],
        pushedAfter: ["r1"],
      }),
    );
    expect(plan([vanished(early)], [e], ["r1"])).toStrictEqual(
      planOf({ deletes: [{ actualId: "e1", importedId: "r1" }] }),
    );
  });
});
