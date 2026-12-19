// T048 Actual push: what push leaves for the user (src/actual-sync/SPEC.md § Who owns what, § Planning
// rules, § Transfers; acceptance criteria P6 to P8, P10 and P15). Shared setup: record r1 is −12000 on
// 2026-03-10, booked 2026-03-12; e1 is its entry in Actual. All values are synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  booked,
  bookedEntry,
  entry,
  m,
  plan,
  planOf,
  record,
  vanished,
} from "../../tests/helpers/actual-sync.js";
import type { ActualEntry, KeptEntry, PushPlan } from "./index.js";

/** A plan without operations that keeps r1 for the given reason. */
const keptOnly = (reason: KeptEntry["reason"]): PushPlan =>
  planOf({ kept: [{ importedId: "r1", reason }], pushedAfter: ["r1"] });
const nothing = planOf({ pushedAfter: ["r1"] });

/** Entries that differ from the booked record r1 in one field, or in all three. */
const DIFFERENT: readonly [string, Partial<ActualEntry>][] = [
  ["date", { date: "2026-03-10" }],
  ["amount", { amount: m(-12550) }],
  ["cleared", { cleared: false }],
  ["date, amount and cleared", { date: "2026-03-10", amount: m(-12550), cleared: false }],
];

/** Every way an entry can be reconciled or split, with the reason it is kept for. */
const FIXED: readonly [string, Partial<ActualEntry>, KeptEntry["reason"]][] = [
  ["reconciled", { reconciled: true }, "locked"],
  ["split", { split: true }, "split"],
  ["reconciled and split", { reconciled: true, split: true }, "locked"],
];

describe("P6 a reconciled or split entry is never changed or deleted", () => {
  for (const [title, flags, reason] of FIXED) {
    for (const [field, change] of DIFFERENT) {
      it(`${title}, another ${field}: kept as ${reason}`, () => {
        const e = bookedEntry({ ...change, ...flags });
        expect(plan([booked()], [e], ["r1"])).toStrictEqual(keptOnly(reason));
      });
    }

    it(`${title}, vanished record: kept as ${reason}, also when the values are equal`, () => {
      expect(plan([vanished()], [entry(flags)], ["r1"])).toStrictEqual(keptOnly(reason));
      expect(plan([vanished()], [bookedEntry(flags)], ["r1"])).toStrictEqual(keptOnly(reason));
    });

    it(`${title}, nothing differs: not in kept`, () => {
      expect(plan([booked()], [bookedEntry(flags)], ["r1"])).toStrictEqual(nothing);
      expect(plan([record()], [entry(flags)], ["r1"])).toStrictEqual(nothing);
    });
  }
});

describe("P15 a transfer entry is never deleted and its amount is never changed", () => {
  const transfer = { transfer: true };

  it("vanished record: no operation, kept as transfer, and its id stays in pushedAfter", () => {
    expect(plan([vanished()], [entry(transfer)], ["r1"])).toStrictEqual(keptOnly("transfer"));
  });

  it("another amount only: no operation, kept as transfer", () => {
    const e = bookedEntry({ ...transfer, amount: m(-12550) });
    expect(plan([booked()], [e], ["r1"])).toStrictEqual(keptOnly("transfer"));
  });

  it("another amount together with another date, cleared status or both: still no operation", () => {
    for (const change of [
      { date: "2026-03-10" },
      { cleared: false },
      { date: "2026-03-10", cleared: false },
    ]) {
      const e = bookedEntry({ ...transfer, amount: m(-12550), ...change });
      expect(plan([booked()], [e], ["r1"])).toStrictEqual(keptOnly("transfer"));
    }
  });

  it("only date or cleared differ: updated as usual, without an amount", () => {
    for (const changes of [
      { date: "2026-03-12" },
      { cleared: true },
      { date: "2026-03-12", cleared: true },
    ]) {
      const e = bookedEntry({
        ...transfer,
        ...("date" in changes ? { date: "2026-03-10" } : {}),
        ...("cleared" in changes ? { cleared: false } : {}),
      });
      expect(plan([booked()], [e], ["r1"])).toStrictEqual(
        planOf({
          updates: [{ actualId: "e1", importedId: "r1", changes }],
          pushedAfter: ["r1"],
        }),
      );
    }
  });

  it("nothing differs: not in kept", () => {
    expect(plan([booked()], [bookedEntry(transfer)], ["r1"])).toStrictEqual(nothing);
  });

  for (const [title, flags, reason] of FIXED) {
    it(`a transfer that is also ${title} follows P6: ${reason}, also for a date that differs`, () => {
      const e = { ...transfer, ...flags };
      expect(plan([vanished()], [entry(e)], ["r1"])).toStrictEqual(keptOnly(reason));
      for (const [, change] of DIFFERENT)
        expect(plan([booked()], [bookedEntry({ ...change, ...e })], ["r1"])).toStrictEqual(
          keptOnly(reason),
        );
      expect(plan([booked()], [bookedEntry(e)], ["r1"])).toStrictEqual(nothing);
    });
  }
});

describe("P7 an entry the user deleted is not created again", () => {
  it("a pending or booked record in the pushed list without an entry is kept as deleted", () => {
    expect(plan([record()], [], ["r1"])).toStrictEqual(keptOnly("deleted"));
    expect(plan([booked()], [], ["r1"])).toStrictEqual(keptOnly("deleted"));
  });

  it("also for a record dated exactly on the start date", () => {
    const r = record({ transactionDate: "2026-03-01" });
    expect(plan([r], [], ["r1"])).toStrictEqual(keptOnly("deleted"));
  });

  it("only the record whose id is in the list: another new record is created", () => {
    const result = plan([booked(), booked({ id: "r2" })], [], ["r1"]);
    expect(result.creates.map((c) => c.importedId)).toEqual(["r2"]);
    expect(result.kept).toEqual([{ importedId: "r1", reason: "deleted" }]);
    expect(result.pushedAfter).toEqual(["r1", "r2"]);
  });
});

describe("P8 several entries with the same record's id", () => {
  for (const [status, r] of [
    ["pending", record()],
    ["booked", booked()],
    ["vanished", vanished()],
  ] as const) {
    it(`${status}: no operation and one kept item, duplicate, whatever the entries hold`, () => {
      const e1 = entry({ actualId: "e1" });
      for (const others of [
        [entry({ actualId: "e2" })],
        [bookedEntry({ actualId: "e2", amount: m(-1) })],
        [entry({ actualId: "e2", reconciled: true })],
        [entry({ actualId: "e2", split: true })],
        [entry({ actualId: "e2", transfer: true })],
        [bookedEntry({ actualId: "e2" }), entry({ actualId: "e3" })],
      ])
        expect(plan([r], [e1, ...others], [])).toStrictEqual(keptOnly("duplicate"));
    });
  }

  it("also before the start date", () => {
    const r = record({ transactionDate: "2026-02-27" });
    expect(plan([r], [entry(), entry({ actualId: "e2" })], [])).toStrictEqual(
      keptOnly("duplicate"),
    );
  });
});

describe("P10 entries that are not the app's own are left alone", () => {
  it("an entry without an imported id, or with an unknown one, is not matched by amount and date", () => {
    const foreign = [null, "", "manual-1", "R1", "r1 ", "r10"].map((importedId, i) =>
      bookedEntry({ actualId: `other-${String(i)}`, importedId }),
    );
    const result = plan([booked()], foreign, []);
    expect(result).toStrictEqual(
      planOf({ creates: plan([booked()]).creates, pushedAfter: ["r1"] }),
    );
    expect(result.creates).toHaveLength(1);
  });

  it("without any record, no entry appears in the plan, whatever its state", () => {
    const entries = [
      entry({ actualId: "a", importedId: null }),
      entry({ actualId: "b", importedId: "r9" }),
      entry({ actualId: "c", importedId: "r9" }),
      entry({ actualId: "d", importedId: "r8", reconciled: true }),
      entry({ actualId: "e", importedId: "r7", split: true, transfer: true }),
    ];
    expect(plan([], entries, [])).toStrictEqual(planOf());
  });

  it("ids in the pushed list without a given record stay in pushedAfter, with or without an entry", () => {
    const entries = [entry({ actualId: "e9", importedId: "r9" })];
    expect(plan([], entries, ["r9", "r8"])).toStrictEqual(planOf({ pushedAfter: ["r8", "r9"] }));
  });
});

describe("§ Planning rules 3 and § Values, Order: the lists are sorted by code unit, without repeats", () => {
  // Code-unit order differs from locale order ("Z" before "a"), from number order ("r10" before "r2")
  // and from code-point order (the emoji's first code unit is below U+FF5E).
  const ids = ["r2", "å", "r10", "a", "\uFF5E", "Z", "\u{1F600}", "constructor"];
  const expected = ["Z", "a", "constructor", "r10", "r2", "å", "\u{1F600}", "\uFF5E"];

  const idsOf = (xs: readonly { readonly importedId: string }[]) => xs.map((x) => x.importedId);
  const pending = ids.map((id) => record({ id }));
  const entries = ids.map((id) => entry({ actualId: `e-${id}`, importedId: id }));

  it("creates and pushedAfter", () => {
    const result = plan(pending);
    expect(idsOf(result.creates)).toEqual(expected);
    expect(result.pushedAfter).toEqual(expected);
  });

  it("updates", () => {
    const repriced = ids.map((id) => record({ id, amount: m(-1) }));
    expect(idsOf(plan(repriced, entries).updates)).toEqual(expected);
  });

  it("deletes", () => {
    const gone = ids.map((id) => vanished({ id }));
    expect(idsOf(plan(gone, entries).deletes)).toEqual(expected);
  });

  it("kept", () => {
    expect(idsOf(plan(pending, [], ids).kept)).toEqual(expected);
  });

  it("pushedAfter, also when the saved list holds repeats and ids that are pushed again", () => {
    const own = [entry({ importedId: "a" })];
    const records = [record({ id: "a" }), record({ id: "new" })];
    expect(plan(records, own, ["r2", "a", "r10", "r2", "a"]).pushedAfter).toEqual([
      "a",
      "new",
      "r10",
      "r2",
    ]);
  });
});
