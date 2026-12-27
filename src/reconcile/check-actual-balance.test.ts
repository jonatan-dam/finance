// T113 reconcile: checkActualBalance compares what was read with what was pushed (src/push-command/SPEC.md § Balance in
// Actual, "Reading and checking"; acceptance criterion BA7). It needs no store; only the last test uses one, for the
// two functions together. Console is spied in every test. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACTUAL_EXAMPLES,
  actualExample,
  actualInput,
  bookedIngest,
  compared,
  NO_USABLE,
  pushedOf,
  storedPart,
  unbookedIngest,
  wrongRefs,
} from "../../tests/helpers/actual-comparison.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accountOf,
  bal,
  configFor,
  deepFreeze,
  rawRef,
  rec,
  save,
  storedOf,
} from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
import type { Money } from "../core/index.js";
import type { IngestRecord } from "../ingest/index.js";
import { storedRecords } from "../ingest/index.js";
import type {
  ActualCheckError,
  ActualComparisonInput,
  ActualUnknown,
  PushedAccount,
  StoredBalancesResult,
} from "./index.js";
import { checkActualBalance, readStoredBalances } from "./index.js";

installGuards();

const A = "acc-001";
const M = Number.MAX_SAFE_INTEGER;
const J3 = actualExample("J3");

const readOf = (input: ActualComparisonInput): StoredBalancesResult => ({
  kind: "read",
  value: storedPart(input),
});
const check = (input: ActualComparisonInput, over: Partial<PushedAccount> = {}) =>
  checkActualBalance(readOf(input), { ...pushedOf(A, input), ...over });
const failure = (code: ActualCheckError["code"]): ActualCheckError => ({ kind: "error", code });

/** The records of `input` as pushed, and these too. */
const recordsWith = (input: ActualComparisonInput, ...more: readonly IngestRecord[]) => [
  ...pushedOf(A, input).records,
  ...more,
];

/** A valid booked record; the faults below change one field of it. */
const EXTRA = bookedIngest(A, rec(2, mar(2), -700), 9);

describe("BA7 checkActualBalance returns a stored that is not read as it is", () => {
  const RESULTS: readonly (ActualUnknown | ActualCheckError)[] = [
    { kind: "unknown", reason: "not-configured" },
    { kind: "unknown", reason: "balance-includes-pending" },
    { kind: "unknown", reason: "no-usable-balance" },
    failure("storage"),
    failure("stored-invalid"),
    failure("amount-out-of-range"),
  ];

  it.each(RESULTS)("%j, whatever was pushed", (stored) => {
    const wrong = { ...EXTRA, rawRef: "raw:synthetic" };
    for (const over of [{}, { records: [] }, { records: [wrong] }, { cleared: 0.5 as Money }])
      expect(
        checkActualBalance(deepFreeze(structuredClone(stored)), {
          ...pushedOf(A, J3.input),
          ...over,
        }),
      ).toStrictEqual(stored);
  });
});

describe("BA7 with read it gives the result of compareWithActual for the booked records", () => {
  it.each(ACTUAL_EXAMPLES)("$name", ({ input, expected }) => {
    expect(check(input)).toStrictEqual(expected);
  });

  it("the number of a record comes from its rawRef, compared as a number", () => {
    const input = actualInput([bal(9, 1_000)], [rec(1, mar(1), 0), rec(10, mar(9), -300)], 700);
    expect(check(input)).toStrictEqual(compared("equal", 9, 0));
    // The largest number that is accepted; it is above that of the balance too.
    const records = [bookedIngest(A, rec(M, mar(9), -300), 0)];
    const late = { ...input, balances: [bal(9, 1_000, { day: mar(8) })], importedTo: mar(9) };
    expect(check(late, { records })).toStrictEqual(compared("equal", 8, 0));
  });

  it("a record from before startDate counts too", () => {
    const input = actualInput([bal(5, 1_000)], [rec(1, mar(1), 0), rec(6, mar(2), -300)], 700, {
      startDate: mar(4),
    });
    expect(check(input)).toStrictEqual(compared("equal", 5, 0));
  });

  it("pending and vanished records have no effect, also with a wrong rawRef", () => {
    for (const { name, input, expected } of ACTUAL_EXAMPLES)
      for (const status of ["pending", "vanished"] as const)
        for (const ref of [rawRef(A, 1), rawRef(A, 2), rawRef(A, 9), ...wrongRefs(A)]) {
          const records = recordsWith(input, unbookedIngest(A, status, -700, ref));
          expect(check(input, { records }), `${name} ${status} ${ref}`).toStrictEqual(expected);
        }
  });

  it("a pending or vanished record does not count as the first one of the store, and its amount for nothing", () => {
    // A booked record 2 of 03-01 would make balance 1 unusable, and the amounts are out of range together.
    const input = actualInput([bal(1, 1_000)], [], 1_000);
    const booked = [bookedIngest(A, rec(2, mar(1), 0), 0)];
    expect(check(input, { records: booked })).toStrictEqual(NO_USABLE);
    for (const status of ["pending", "vanished"] as const) {
      const records = [1, 2].map(() => unbookedIngest(A, status, M, rawRef(A, 2)));
      expect(check(input, { records })).toStrictEqual(compared("equal", 1, 0));
    }
  });

  it("frozen input works", () => {
    const { input, expected } = J3;
    const pushed = { ...pushedOf(A, input) };
    expect(
      checkActualBalance(deepFreeze(structuredClone(readOf(input))), deepFreeze(pushed)),
    ).toStrictEqual(expected);
  });
});

/** The examples with a comparison and with an unknown result: a fault in a record is found in both. */
const BOTH = [J3.input, actualExample("J16").input, actualExample("J19").input];

describe("BA7 a booked record with a fault gives stored-invalid, also when no balance is usable", () => {
  it("a wrong rawRef", () => {
    for (const input of BOTH)
      for (const ref of wrongRefs(A)) {
        const records = recordsWith(input, { ...EXTRA, rawRef: ref });
        expect(check(input, { records }), JSON.stringify(ref)).toStrictEqual(
          failure("stored-invalid"),
        );
      }
  });

  it("the rawRef of another account than the one that was pushed", () => {
    expect(check(J3.input, { accountId: "acc-002" })).toStrictEqual(failure("stored-invalid"));
  });

  it("no booking date", () => {
    for (const input of BOTH) {
      const records = recordsWith(input, { ...EXTRA, bookingDate: null });
      expect(check(input, { records })).toStrictEqual(failure("stored-invalid"));
    }
  });

  it("the fault is reported and not an amount out of range", () => {
    const input = actualInput([bal(1, M)], [rec(1, mar(1), 0)], -1);
    expect(check(input)).toStrictEqual(failure("amount-out-of-range"));
    const records = recordsWith(input, { ...EXTRA, rawRef: rawRef(A, 0) });
    expect(check(input, { records })).toStrictEqual(failure("stored-invalid"));
  });
});

describe("BA7 a RangeError of compareWithActual gives amount-out-of-range", () => {
  const first = rec(1, mar(1), 0);
  const CASES: Readonly<Record<string, ActualComparisonInput>> = {
    "bank(n)": actualInput([bal(1, M)], [first, rec(2, mar(2), 1)], 1),
    "difference(n)": actualInput([bal(1, M)], [first], -1),
    "difference(p)": actualInput([bal(1, M), bal(2, 5)], [first], -1),
    "a cleared that is not a safe integer": {
      ...actualInput([bal(1, 5)], [first], 0),
      cleared: 0.5 as Money,
    },
  };

  it.each(Object.entries(CASES))("%s", (_name, input) => {
    expect(check(input)).toStrictEqual(failure("amount-out-of-range"));
  });

  it("a value at the end of the safe range is compared", () => {
    expect(check(actualInput([bal(1, M)], [first], 0))).toStrictEqual(
      compared("unconfirmed", 1, M),
    );
  });
});

describe("BA7 no unknown or error result holds a text, an amount or a date of the records", () => {
  const MARKER = "SYNTHETIC-MARKER";
  const marked = (over: Partial<IngestRecord> = {}): IngestRecord => ({
    ...bookedIngest(A, rec(2, "2031-07-08", -7_654_321), 0),
    id: MARKER,
    bookedKey: MARKER,
    description: MARKER,
    fields: { [MARKER]: MARKER },
    lastSeen: MARKER,
    ...over,
  });
  const INPUT = actualInput([bal(1, 7_654_321)], [], 7_654_321);
  const CASES: Readonly<
    Record<string, readonly [ActualComparisonInput, IngestRecord, ActualUnknown | ActualCheckError]>
  > = {
    "a wrong rawRef": [INPUT, marked({ rawRef: MARKER }), failure("stored-invalid")],
    "no booking date": [INPUT, marked({ bookingDate: null }), failure("stored-invalid")],
    "an amount out of range": [INPUT, marked({ amount: m(M) }), failure("amount-out-of-range")],
    "no usable balance": [{ ...INPUT, importedTo: null }, marked(), NO_USABLE],
  };

  it.each(Object.entries(CASES))("%s", (_name, [input, record, expected]) => {
    const result = check(input, { records: [record] });
    expect(result).toStrictEqual(expected);
    const text = JSON.stringify(result);
    for (const secret of [MARKER, "7654321", String(M), "2031", "2026", "raw:"])
      expect(text).not.toContain(secret);
  });
});

describe("BA6 and BA7 together, with a real store", () => {
  it("each example gives its result for what readStoredBalances and storedRecords read", async () => {
    for (const { name, input, expected } of ACTUAL_EXAMPLES) {
      const { store } = await freshStore();
      await save(store.imports, A, storedOf(A, input));
      const config = configFor(input.rules);
      const stored = await readStoredBalances(store.imports, accountOf(config, A), config);
      const records = okOf(await storedRecords(store.imports, A));
      const { startDate, cleared } = input;
      expect(
        checkActualBalance(stored, { accountId: A, startDate, records, cleared }),
        name,
      ).toStrictEqual(expected);
      store.close();
    }
  }, 20_000);
});
