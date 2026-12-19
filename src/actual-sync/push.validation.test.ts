// T048 Actual push: errors (src/actual-sync/SPEC.md § Planning rules 1, § Values, § Privacy; acceptance
// criterion P11). Each input has one kind of error, because which of several is returned is not
// specified. toStrictEqual on the whole result also shows that there is no plan and that the error holds
// positions only: no record id, amount or description.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { booked, plan, record, TARGET, vanished } from "../../tests/helpers/actual-sync.js";
import type { PushError, PushRecord } from "./index.js";
import { planPush } from "./index.js";

const run = (records: readonly PushRecord[], startDate = TARGET.startDate) =>
  planPush({ ...TARGET, startDate }, records, [], []);
const failure = (error: PushError) => ({ ok: false, error });

/** Strings that are not a valid date: wrong form, or no such calendar day. */
const INVALID_DATES = [
  "",
  "2026-3-01",
  "2026-03-1",
  "20260310",
  "2026/03/10",
  "10-03-2026",
  " 2026-03-10",
  "2026-03-10T00:00:00Z",
  "2026-03-10\n",
  "2026-00-10",
  "2026-13-01",
  "2026-03-00",
  "2026-03-32",
  "2026-04-31",
  "2026-02-30",
  "2027-02-29",
  "2100-02-29",
];

describe("P11 account-mismatch", () => {
  it("gives the index of the record of another account, whatever its status", () => {
    const good = [record({ id: "a" }), booked({ id: "b" })];
    for (const make of [record, booked, vanished]) {
      const other = make({ id: "c", accountId: "acc-002" });
      expect(run([...good, other])).toStrictEqual(failure({ kind: "account-mismatch", index: 2 }));
      expect(run([other, ...good])).toStrictEqual(failure({ kind: "account-mismatch", index: 0 }));
    }
  });

  it("compares with the target's accountId, not its actualAccountId", () => {
    expect(run([record({ accountId: TARGET.actualAccountId })])).toStrictEqual(
      failure({ kind: "account-mismatch", index: 0 }),
    );
  });
});

describe("P11 duplicate-record", () => {
  it("gives the index of the later record with the same id, also when the two differ", () => {
    const records = [record({ id: "a" }), record({ id: "b" }), record({ id: "c" })];
    for (const make of [record, booked, vanished])
      expect(run([...records, make({ id: "b" })])).toStrictEqual(
        failure({ kind: "duplicate-record", index: 3 }),
      );
  });
});

describe("P11 missing-booking-date", () => {
  it("gives the index of the booked record without a booking date", () => {
    const records = [booked({ id: "a" }), booked({ id: "b", bookingDate: null })];
    expect(run(records)).toStrictEqual(failure({ kind: "missing-booking-date", index: 1 }));
  });

  it("is not an error for a pending or vanished record", () => {
    for (const r of [record({ bookingDate: null }), vanished({ bookingDate: null })])
      expect(run([r]).ok).toBe(true);
  });
});

describe("P11 invalid-date", () => {
  for (const date of INVALID_DATES) {
    it(`${JSON.stringify(date)} is refused as transaction date, booking date and start date`, () => {
      const good = booked({ id: "a" });
      const inRecord = failure({ kind: "invalid-date", source: "record", index: 1 });
      for (const make of [record, booked, vanished]) {
        expect(run([good, make({ transactionDate: date })])).toStrictEqual(inRecord);
        expect(run([good, make({ bookingDate: date })])).toStrictEqual(inRecord);
      }
      const inTarget = failure({ kind: "invalid-date", source: "target", index: null });
      expect(run([good], date)).toStrictEqual(inTarget);
      expect(run([], date)).toStrictEqual(inTarget);
    });
  }

  it("real calendar days are accepted, with 29 February in leap years only", () => {
    for (const date of ["2028-02-29", "2000-02-29", "2026-12-31", "2026-01-01", "2026-04-30"]) {
      expect(run([record({ transactionDate: date })]).ok, date).toBe(true);
      expect(run([booked({ bookingDate: date })]).ok, date).toBe(true);
      expect(run([], date).ok, date).toBe(true);
    }
  });
});

describe("P11 an error gives no plan", () => {
  it("one bad record fails the account, also when the good records would give operations", () => {
    const good = booked({ id: "a" });
    expect(plan([good]).creates).toHaveLength(1);
    expect(run([good, booked({ id: "b", bookingDate: null })])).toStrictEqual(
      failure({ kind: "missing-booking-date", index: 1 }),
    );
  });

  it("a record that needs no operation is checked too: vanished, or before the start date", () => {
    expect(run([vanished({ accountId: "acc-002" })])).toStrictEqual(
      failure({ kind: "account-mismatch", index: 0 }),
    );
    expect(
      run([record({ transactionDate: "2026-02-01", bookingDate: "2026-02-30" })]),
    ).toStrictEqual(failure({ kind: "invalid-date", source: "record", index: 0 }));
  });
});
