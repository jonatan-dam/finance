// T024 ingest: the amount range (src/ingest/SPEC.md § Amounts, § Pending to booked step 1,
// § Invariants; acceptance criterion D28; example E23). Each error case has a single fault; which
// error wins when several apply is not specified. An error yields no plan (no `value`).
// MAX_INGEST_AMOUNT is internal (not exported), so the test states the SPEC's definition:
// Math.floor(Number.MAX_SAFE_INTEGER / 2) øre. All data synthetic; amounts in øre.
// fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC,
  AS_OF,
  batch,
  booked,
  bookedRecord,
  mar,
  pending,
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
  IngestError,
  IngestEvent,
  IngestRecord,
  IngestRules,
} from "./index.js";
import * as ingest from "./index.js";
import { planImport } from "./index.js";

/** MAX_INGEST_AMOUNT per SPEC § Amounts. */
const M = Math.floor(Number.MAX_SAFE_INTEGER / 2);
const SAFE = Number.MAX_SAFE_INTEGER;

/** planImport must fail with exactly this error and carry no plan. */
function expectError(
  stored: readonly IngestRecord[],
  b: FetchBatch,
  error: IngestError,
  rules: IngestRules = RULES,
): void {
  expect(planImport(stored, b, rules, AS_OF)).toStrictEqual({ ok: false, error });
}

const outOfRange = (source: "transaction" | "record", index: number): IngestError => ({
  kind: "amount-out-of-range",
  source,
  index,
});

const valid = booked(mar(5), -1000, "SHOP 0");
const validRecord = pendingRecord(pending(mar(9), -2000, "SHOP 1"));

describe("D28 MAX_INGEST_AMOUNT is floor(MAX_SAFE_INTEGER / 2) øre", () => {
  it("equals 4503599627370495, the value the SPEC states", () => {
    expect(M).toBe(4503599627370495);
  });
});

describe("D28 E23(a) a transaction amount above MAX_INGEST_AMOUNT", () => {
  it("pending 03-10 amount M + 1 'BIG 1' gives amount-out-of-range, source transaction, index 0", () => {
    expectError([], batch([pending(mar(10), M + 1, "BIG 1")]), outOfRange("transaction", 0));
  });

  it("a booked item of −(M + 1) at index 1", () => {
    expectError(
      [],
      batch([valid, booked(mar(6), -(M + 1), "BIG 2")]),
      outOfRange("transaction", 1),
    );
  });

  it("a booked item dated outside the window (02-28) is still validated", () => {
    const outside = booked("2026-02-28", M + 1, "BIG 3");
    expectError([], batch([valid, outside]), outOfRange("transaction", 1));
  });

  it("a booked item dated after the window (03-21) is still validated", () => {
    const outside = booked(mar(21), -(M + 1), "BIG 4");
    expectError([], batch([outside, valid]), outOfRange("transaction", 0));
  });

  it("the largest Money values ±MAX_SAFE_INTEGER are out of range", () => {
    expectError([], batch([valid, pending(mar(10), SAFE, "BIG 5")]), outOfRange("transaction", 1));
    expectError([], batch([pending(mar(10), -SAFE, "BIG 6")]), outOfRange("transaction", 0));
  });
});

describe("D28 a stored record amount above MAX_INGEST_AMOUNT", () => {
  it("a pending record of M + 1 at index 1 gives source record, index 1", () => {
    const big = pendingRecord(pending(mar(10), M + 1, "BIG 7"));
    expectError([validRecord, big], batch([valid]), outOfRange("record", 1));
  });

  it("a booked record of −(M + 1) at index 0", () => {
    const big = bookedRecord(booked(mar(4), -(M + 1), "BIG 8"));
    expectError([big, validRecord], batch([]), outOfRange("record", 0));
  });
});

describe("D28 amounts of exactly ±MAX_INGEST_AMOUNT are accepted", () => {
  it("a batch with booked +M and pending −M is planned as usual (two inserts)", () => {
    const bigBooked = booked(mar(5), M, "BIG 9");
    const bigPending = pending(mar(18), -M, "BIG 10");
    expect(plan([], batch([bigBooked, bigPending]))).toEqual({
      accountId: ACC,
      inserts: [bookedRecord(bigBooked), pendingRecord(bigPending)].sort((a, b) =>
        a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
      ),
      updates: [],
      events: [],
    });
  });

  it("stored records of +M and −M are accepted", () => {
    const stored = [
      bookedRecord(booked(mar(4), M, "BIG 11")),
      pendingRecord(pending(mar(18), -M, "BIG 12")),
    ];
    expect(planImport(stored, batch([], { pendingComplete: false }), RULES, AS_OF)).toEqual({
      ok: true,
      value: { accountId: ACC, inserts: [], updates: [], events: [] },
    });
  });
});

describe("D28 E23(b) stable-id path at the bounds: booked +M, pending −M", () => {
  const record = pendingRecord(pending(mar(10), -M, "BIG 13", { entryReference: "SYN-2" }), {
    rules: STABLE_RULES,
  });
  const item = booked(mar(12), M, "BIG 13", { entryReference: "SYN-2" });

  it("transitions the record to booked with amountDiff 2 × M, without throwing", () => {
    expect(plan([record], batch([item]), STABLE_RULES)).toEqual({
      accountId: ACC,
      inserts: [],
      updates: [transitioned(record, item, STABLE_RULES)],
      events: [{ kind: "booked", id: record.id, from: "pending", amountDiff: 2 * M }],
    });
  });

  it("2 × M is a safe integer", () => {
    expect(Number.isSafeInteger(2 * M)).toBe(true);
  });
});

describe("D28 planImport returns an error instead of throwing for out-of-range amounts", () => {
  it("stable-id pair booked +MAX_SAFE_INTEGER, pending −MAX_SAFE_INTEGER: amount-out-of-range, no throw", () => {
    const record = pendingRecord(pending(mar(10), -SAFE, "BIG 14", { entryReference: "SYN-3" }), {
      rules: STABLE_RULES,
    });
    const item = booked(mar(12), SAFE, "BIG 14", { entryReference: "SYN-3" });
    let result: ReturnType<typeof planImport> | undefined;
    expect(() => {
      result = planImport([record], batch([item]), STABLE_RULES, AS_OF);
    }).not.toThrow();
    expect(result?.ok).toBe(false);
    if (result !== undefined && !result.ok)
      expect([outOfRange("transaction", 0), outOfRange("record", 0)]).toContainEqual(result.error);
  });

  it("stable-id pair booked M + 1, pending −M: amount-out-of-range for the transaction", () => {
    const record = pendingRecord(pending(mar(10), -M, "BIG 15", { entryReference: "SYN-4" }), {
      rules: STABLE_RULES,
    });
    const item = booked(mar(12), M + 1, "BIG 15", { entryReference: "SYN-4" });
    expectError([record], batch([item]), outOfRange("transaction", 0), STABLE_RULES);
  });
});

// ---- Properties ----

/** |a| in (M, MAX_SAFE_INTEGER], either sign. */
const outOfRangeArb = fc
  .tuple(fc.integer({ min: M + 1, max: SAFE }), fc.boolean())
  .map(([a, negative]) => (negative ? -a : a));

/** a in [−M, M], bounds weighted in. */
const inRangeArb = fc.oneof(
  fc.constantFrom(-M, M, 0, -M + 1, M - 1),
  fc.integer({ min: -M, max: M }),
);

/** A few valid items of the shared setup (no fault of their own). */
const validItems: readonly FetchedTransaction[] = [
  booked(mar(3), -1000, "SHOP 2"),
  booked(mar(4), 2000, "SHOP 3"),
  pending(mar(15), -3000, "SHOP 4"),
  booked("2026-02-20", -4000, "SHOP 5"),
];

describe("D28 properties: every validated amount is checked against ±MAX_INGEST_AMOUNT", () => {
  it("an out-of-range transaction at any index, booked or pending, gives amount-out-of-range with that index", () => {
    fc.assert(
      fc.property(
        outOfRangeArb,
        fc.integer({ min: 0, max: validItems.length }),
        fc.boolean(),
        (amount, index, isPending) => {
          const big = isPending
            ? pending(mar(12), amount, "BIG 16")
            : booked(mar(12), amount, "BIG 16");
          const items = [...validItems];
          items.splice(index, 0, big);
          expectError([], batch(items), outOfRange("transaction", index));
        },
      ),
    );
  });

  it("an out-of-range stored record at any index gives amount-out-of-range, source record, with that index", () => {
    const others = [
      validRecord,
      bookedRecord(booked(mar(2), -5000, "SHOP 6")),
      pendingRecord(pending(mar(11), 7000, "SHOP 7")),
    ];
    fc.assert(
      fc.property(outOfRangeArb, fc.integer({ min: 0, max: others.length }), (amount, index) => {
        const records = [...others];
        records.splice(index, 0, pendingRecord(pending(mar(12), amount, "BIG 17")));
        expectError(records, batch([valid]), outOfRange("record", index));
      }),
    );
  });

  it("stable-id path: for amounts within ±M, planImport never throws and amountDiff is the exact, safe difference", () => {
    fc.assert(
      fc.property(inRangeArb, inRangeArb, (pendingAmount, bookedAmount) => {
        const record = pendingRecord(
          pending(mar(10), pendingAmount, "BIG 18", { entryReference: "SYN-5" }),
          { rules: STABLE_RULES },
        );
        const item = booked(mar(12), bookedAmount, "BIG 18", { entryReference: "SYN-5" });
        const p = plan([record], batch([item]), STABLE_RULES);
        const event = p.events.find(
          (e): e is Extract<IngestEvent, { kind: "booked" }> => e.kind === "booked",
        );
        expect(event?.id).toBe(record.id);
        expect(Number.isSafeInteger(event?.amountDiff)).toBe(true);
        expect(BigInt(event?.amountDiff ?? Number.NaN)).toBe(
          BigInt(bookedAmount) - BigInt(pendingAmount),
        );
      }),
    );
  });
});

describe("D28 the public surface does not change", () => {
  // T067 (F28) adds decideFetch, fetchWindow and storedRecords; T068 (F36) adds createEnableBankingRoute;
  // T069 (F37) adds runImport; T088 (F42) adds storedImportedTo; T105 (F48) adds
  // storedImportProgress; T184 (SX1) adds createSb1Route.
  it("index.ts exports exactly the eleven functions of § Public API and not MAX_INGEST_AMOUNT", () => {
    expect(Object.keys(ingest).sort()).toEqual([
      "applyPlan",
      "createEnableBankingRoute",
      "createSb1Route",
      "decideFetch",
      "fetchWindow",
      "ingestRules",
      "planImport",
      "runImport",
      "storedImportProgress",
      "storedImportedTo",
      "storedRecords",
    ]);
    expect("MAX_INGEST_AMOUNT" in ingest).toBe(false);
  });

  it("IngestEvent gains no kind (checked by the type checker)", () => {
    const kinds: Record<IngestEvent["kind"], true> = {
      booked: true,
      "booked-changed": true,
      "pending-changed": true,
      "pending-vanished": true,
      "pending-revived": true,
      "pending-stale": true,
    };
    expect(Object.keys(kinds)).toHaveLength(6);
  });
});
