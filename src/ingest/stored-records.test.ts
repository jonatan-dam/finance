// T067 ingest: stored records, checked (src/ingest/SPEC.md § Stored records; acceptance criterion F24;
// examples S1 to S6; the invariant on storedRecords). Most tests use a real store in a temporary directory;
// a fake repository is used for store errors and for values that JSON cannot hold. A and B are the records
// of the SPEC examples; every record is synthetic. Console is spied in every test.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC,
  apply,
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
import { expectRejects, freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { EMPTY_STATE } from "../../tests/helpers/schedule.js";
import type { ImportDocument, ImportRepository } from "../store/index.js";
import { type IngestRecord, storedRecords } from "./index.js";

installGuards();

/** The largest amount ingest accepts: `Math.floor(Number.MAX_SAFE_INTEGER / 2)` øre (SPEC § Amounts). */
const M = Math.floor(Number.MAX_SAFE_INTEGER / 2);
const INVALID = { ok: false, error: { kind: "stored-invalid" } };

const A = pendingRecord(pending(mar(10), -12000, "GROCERY 1"));
const B = bookedRecord(booked(mar(6), -9900, "BOOKS 1"));
/** Valid neighbours: their ids sort before B, between B and A, and after A. */
const FIRST = bookedRecord(booked(mar(2), -4500, "COFFEE 1"));
const MIDDLE = bookedRecord(booked(mar(12), 25000, "REFUND 1"));
const LAST = pendingRecord(pending(mar(14), -3000, "SHOP 1"));

type Changes = Readonly<Record<string, unknown>>;

const doc = (record: IngestRecord): ImportDocument => ({ id: record.id, document: record });
/** The record with some fields replaced, stored under the record's own id. */
const changed = (record: IngestRecord, over: Changes): ImportDocument => ({
  id: record.id,
  document: { ...record, ...over },
});
/** The record without one of its keys, stored under the record's own id. */
const without = (record: IngestRecord, key: string): ImportDocument => ({
  id: record.id,
  document: Object.fromEntries(Object.entries(record).filter(([name]) => name !== key)),
});

/** A real store that holds `documents` for `accountId`. */
async function storeWith(documents: readonly ImportDocument[], accountId = ACC) {
  const { path, store } = await freshStore();
  okOf(await store.imports.commit(accountId, 0, { state: EMPTY_STATE, insertRecords: documents }));
  return { path, store };
}

/** What storedRecords returns for a real store that holds `documents` for `acc-001`. */
async function readBack(...documents: readonly ImportDocument[]) {
  const { store } = await storeWith(documents);
  return storedRecords(store.imports, ACC);
}

/** The document is refused on its own, and with valid records before and after it. */
async function expectInvalid(document: ImportDocument): Promise<void> {
  expect(await readBack(document)).toStrictEqual(INVALID);
  expect(await readBack(doc(FIRST), doc(MIDDLE), doc(LAST), document)).toStrictEqual(INVALID);
}

/** The document is returned as it was stored. */
async function expectValid(document: ImportDocument): Promise<void> {
  expect(await readBack(document)).toStrictEqual({ ok: true, value: [document.document] });
}

type RecordsResult = Awaited<ReturnType<ImportRepository["records"]>>;

/** A repository whose `records` gives `answer`; every call is noted, and any other method fails. */
function fakeImports(answer: () => Promise<RecordsResult>) {
  const calls: unknown[][] = [];
  const refuse = (name: string) => () => {
    calls.push([name]);
    return Promise.reject(new Error(`unexpected call of ${name}`));
  };
  const imports: ImportRepository = {
    state: refuse("state"),
    raw: refuse("raw"),
    events: refuse("events"),
    balances: refuse("balances"),
    commit: refuse("commit"),
    records: (...args) => {
      calls.push(["records", ...args]);
      return answer();
    },
  };
  return { imports, calls };
}

/** A repository that holds `documents`, which JSON need not be able to write. */
const holding = (...records: readonly ImportDocument[]) =>
  fakeImports(() => Promise.resolve({ ok: true, value: { revision: 1, records } }));

describe("F25 storedRecords gives the results of examples S1 to S6", () => {
  it("S1 nothing stored: an empty list", async () => {
    const { store } = await freshStore();
    expect(await storedRecords(store.imports, ACC)).toStrictEqual({ ok: true, value: [] });
  });

  it("S2 A and B: both, equal to what was stored, B first", async () => {
    expect(await readBack(doc(A), doc(B))).toStrictEqual({ ok: true, value: [B, A] });
  });

  it("S3 B, and A with an extra key: stored-invalid", async () => {
    expect(await readBack(doc(B), changed(A, { note: "extra" }))).toStrictEqual(INVALID);
  });

  it("S4 A with transactionDate 2026-02-30, or with amount -120.5: stored-invalid", async () => {
    expect(await readBack(changed(A, { transactionDate: "2026-02-30" }))).toStrictEqual(INVALID);
    expect(await readBack(changed(A, { amount: -120.5 }))).toStrictEqual(INVALID);
  });

  it("S5 A stored under the id of B, or with another account id: stored-invalid", async () => {
    expect(await readBack({ id: B.id, document: A })).toStrictEqual(INVALID);
    expect(await readBack(changed(A, { accountId: "acc-002" }))).toStrictEqual(INVALID);
  });

  it("S6 B without its bookedKey: stored-invalid; A as vanished: the record", async () => {
    expect(await readBack(changed(B, { bookedKey: null }))).toStrictEqual(INVALID);
    await expectValid(changed(A, { status: "vanished", bookedKey: null }));
  });
});

describe("F24 storedRecords returns the checked records unchanged and ascending by id", () => {
  it("records of every status, inserted in another order", async () => {
    const vanished = pendingRecord(pending(mar(8), -700, "SHOP 2"), {
      status: "vanished",
      staleFlagged: true,
    });
    const settled = transitioned(
      pendingRecord(pending(mar(9), -800, "SHOP 3")),
      booked(mar(11), -850, "SHOP 3 REF 1"),
    );
    const stable = pendingRecord(pending(mar(13), 0, "HOLD 1", { entryReference: "SYN-1" }), {
      rules: STABLE_RULES,
    });
    const all = [stable, LAST, settled, A, vanished, MIDDLE, B, FIRST];
    const sorted = [...all].sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(await readBack(...all.map(doc))).toStrictEqual({ ok: true, value: sorted });
  });

  it("an empty list for an account with a saved state and no records, and beside another account's records", async () => {
    const { store } = await storeWith([doc(A), doc(B)]);
    okOf(await store.imports.commit("acc-002", 0, { state: EMPTY_STATE }));
    for (const accountId of ["acc-002", "acc-003"])
      expect(await storedRecords(store.imports, accountId)).toStrictEqual({ ok: true, value: [] });
  });

  it("an invalid record of another account does not matter", async () => {
    const { store } = await storeWith([doc(A)]);
    const other = { id: "x", document: { note: "not a record" } };
    okOf(await store.imports.commit("acc-002", 0, { state: null, insertRecords: [other] }));
    expect(await storedRecords(store.imports, ACC)).toStrictEqual({ ok: true, value: [A] });
    expect(await storedRecords(store.imports, "acc-002")).toStrictEqual(INVALID);
  });

  it("the largest and smallest amounts and zero are valid", async () => {
    for (const amount of [M, -M, 0]) await expectValid(changed(A, { amount }));
  });

  it("fields may be empty or have any names, also those of built-in properties", async () => {
    await expectValid(changed(A, { fields: {} }));
    const fields: unknown = JSON.parse('{"__proto__":"x","constructor":null,"":"y","Ærlig 1":""}');
    const result = okOf(await readBack(changed(A, { fields })));
    expect(JSON.stringify(result)).toBe(JSON.stringify([{ ...A, fields }]));
  });

  it("the form of keys, rawRef, lastSeen and the texts inside fields is not checked", async () => {
    await expectValid(changed(A, { pendingKey: "any key", rawRef: "", lastSeen: "any text" }));
    await expectValid(changed(B, { bookedKey: "any key", pendingKey: "p", stableId: "s" }));
    const fields = { booking_date: "2026-02-30", amount: "not an amount" };
    await expectValid(changed(B, { fields, description: "" }));
    await expectValid({ id: "any id", document: { ...A, id: "any id" } });
  });

  it("a pending record may have a valid booking date", async () => {
    await expectValid(changed(A, { bookingDate: "2028-02-29" }));
  });
});

describe("F24 stored-invalid when one record breaks a rule, alone or among valid ones", () => {
  for (const key of Object.keys(A)) {
    it(`a missing key: ${key}`, async () => {
      await expectInvalid(without(A, key));
      await expectInvalid(without(B, key));
    });
  }

  for (const key of ["note", "constructor", "Id"]) {
    it(`an extra key: ${key}`, async () => {
      await expectInvalid(changed(A, { [key]: null }));
    });
  }

  it("an extra key in place of a missing one", async () => {
    const { document } = without(A, "stableId");
    await expectInvalid({ id: A.id, document: { ...(document as Changes), note: null } });
  });

  for (const { key, values } of [
    { key: "id", values: [null, 5] },
    { key: "accountId", values: [null, 1, [ACC]] },
    { key: "status", values: [null, "open", "Pending", "", 1, ["pending"]] },
    { key: "pendingKey", values: [5, true, ["p"]] },
    { key: "bookedKey", values: [5, false, {}] },
    { key: "stableId", values: [5, false, {}] },
    { key: "amount", values: [null, "-12000", true, [-12000]] },
    { key: "bookingDate", values: [20260310, false, ["2026-03-10"]] },
    { key: "transactionDate", values: [null, 20260310, ["2026-03-10"]] },
    { key: "description", values: [null, 5] },
    { key: "fields", values: [null, [], ["x"], "x", { a: 5 }, { a: "x", b: true }, { a: {} }] },
    { key: "rawRef", values: [null, 5] },
    { key: "lastSeen", values: [null, 5] },
    { key: "staleFlagged", values: [null, "false", 0] },
  ]) {
    it(`a wrong type or value: ${key}`, async () => {
      for (const value of values) {
        await expectInvalid(changed(A, { [key]: value }));
        await expectInvalid(changed(B, { [key]: value }));
      }
    });
  }

  it("a document that is not an object", async () => {
    for (const document of [null, "text", 5, true, [], [A], Object.values(A)])
      await expectInvalid({ id: A.id, document });
  });

  it("another account's id, or the id of another record", async () => {
    await expectInvalid(changed(B, { accountId: "acc-002" }));
    await expectInvalid({ id: "any id", document: A });
    const swapped = [
      { id: A.id, document: B },
      { id: B.id, document: A },
    ];
    expect(await readBack(...swapped)).toStrictEqual(INVALID);
  });

  it("an amount outside ±MAX_INGEST_AMOUNT, or not a whole number of øre", async () => {
    for (const amount of [M + 1, -M - 1, Number.MAX_SAFE_INTEGER, 2 ** 53, 1e300, 0.5, -120.5])
      await expectInvalid(changed(A, { amount }));
  });

  it("an amount that JSON cannot hold: negative zero, NaN or infinity", async () => {
    for (const amount of [-0, Number.NaN, Infinity, -Infinity]) {
      const { imports } = holding(doc(B), changed(A, { amount }));
      expect(await storedRecords(imports, ACC)).toStrictEqual(INVALID);
    }
  });

  for (const date of ["", "2026-02-30", "2027-02-29", "2026-3-10", "2026-03-10T00:00:00Z"]) {
    it(`a date that is not valid: ${JSON.stringify(date)}`, async () => {
      await expectInvalid(changed(A, { transactionDate: date }));
      await expectInvalid(changed(A, { bookingDate: date }));
      await expectInvalid(changed(B, { transactionDate: date }));
      await expectInvalid(changed(B, { bookingDate: date }));
    });
  }

  it("keys that do not fit the status: booked", async () => {
    await expectInvalid(changed(B, { bookedKey: null }));
    await expectInvalid(changed(B, { bookedKey: null, pendingKey: "p" }));
    await expectInvalid(changed(B, { bookingDate: null }));
  });

  for (const status of ["pending", "vanished"]) {
    it(`keys that do not fit the status: ${status}`, async () => {
      await expectInvalid(changed(A, { status, pendingKey: null }));
      await expectInvalid(changed(A, { status, bookedKey: "b" }));
      await expectInvalid(changed(B, { status }));
    });
  }
});

describe("F24 storedRecords passes the store's answer on and only reads", () => {
  it("the stored data and the revision are unchanged, for valid and invalid records", async () => {
    for (const document of [doc(A), changed(A, { note: "extra" })]) {
      const { path, store } = await storeWith([doc(B), document]);
      const before = dumpStore(path);
      const result = await storedRecords(store.imports, ACC);
      expect(result.ok).toBe(document.document === A);
      expect(dumpStore(path)).toEqual(before);
      expect(okOf(await store.imports.state(ACC)).revision).toBe(1);
    }
  });

  it("the only call is one of `records`, with the account id", async () => {
    for (const document of [doc(A), changed(A, { note: "extra" })]) {
      const { imports, calls } = holding(document);
      await storedRecords(imports, ACC);
      expect(calls).toEqual([["records", ACC]]);
    }
  });

  it("the store's error is returned as it is", async () => {
    for (const kind of ["storage", "not-found"] as const) {
      const { imports } = fakeImports(() => Promise.resolve({ ok: false, error: { kind } }));
      expect(await storedRecords(imports, ACC)).toStrictEqual({ ok: false, error: { kind } });
    }
  });

  it("a closed store gives storage", async () => {
    const { store } = await storeWith([doc(A)]);
    store.close();
    expect(await storedRecords(store.imports, ACC)).toStrictEqual({
      ok: false,
      error: { kind: "storage" },
    });
  });

  it("an account id that the store refuses rejects with RangeError", async () => {
    const { store } = await storeWith([doc(A)]);
    for (const accountId of ["", "ACC-001", "acc 001"])
      await expectRejects(storedRecords(store.imports, accountId), RangeError);
  });
});

describe("Invariant (T067): records built by applying plans and committed come back equal", () => {
  const amountArb = fc.constantFrom(-10000, -9800, -5000, 0, 2000);
  const textArb = fc.constantFrom("SHOP A", "SHOP B");
  const itemArb = fc
    .record({
      isPending: fc.boolean(),
      day: fc.integer({ min: 1, max: 20 }),
      amount: amountArb,
      text: textArb,
      entryReference: fc.constantFrom(null, null, "SYN-1", "SYN-2"),
    })
    .map(({ isPending, day, amount, text, entryReference }) =>
      isPending
        ? pending(mar(day), amount, text, { entryReference })
        : booked(mar(day), amount, text, { entryReference }),
    );
  const batchArb = fc
    .record({
      items: fc.array(itemArb, { maxLength: 6 }),
      pendingComplete: fc.boolean(),
    })
    .map(({ items, pendingComplete }) => batch(items, { pendingComplete }));

  it("for any batches in a row, with and without stable ids", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(batchArb, { minLength: 1, maxLength: 4 }),
        fc.constantFrom(RULES, STABLE_RULES),
        async (batches, rules) => {
          const { store } = await freshStore();
          let records: IngestRecord[] = [];
          for (const [revision, b] of batches.entries()) {
            const p = plan(records, b, rules);
            records = apply(records, p);
            okOf(
              await store.imports.commit(ACC, revision, {
                state: EMPTY_STATE,
                insertRecords: p.inserts.map(doc),
                updateRecords: p.updates.map(doc),
              }),
            );
            const result = await storedRecords(store.imports, ACC);
            expect(result).toStrictEqual({ ok: true, value: records });
          }
        },
      ),
    );
  });
});
