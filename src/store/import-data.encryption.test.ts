// T065 import data: encryption at rest (src/store/SPEC.md § Import data › What is plain text, Encryption, Commit,
// Reads; § Acceptance criteria › Import data IM5). The test opens and seals blobs itself by the SPEC's
// format. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addRow,
  changeRow,
  dumpStore,
  IMPORT_TABLES,
  importRows,
  type ImportTable,
  onlyRow,
  oneOfEach,
  openFor,
  type Place,
  READ_OF,
  recordKey,
  sealFor,
} from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  allFiles,
  distinctiveKey,
  expectError,
  freshStore,
  installGuards,
  keyK,
  keyK2,
  keySpellings,
  okOf,
} from "../../tests/helpers/scenarios.js";

installGuards();

const A = "acc-001";
const B = "acc-002";
const DAY = "2026-03-10";

/** One marker per place in a commit; none may be found in a file. */
const MARK = {
  state: "statemark-IM5-k2v",
  id: "idmark-IM5-p7c",
  updatedId: "updatedmark-IM5-t4n",
  record: "recordmark-IM5-w9b",
  raw: "rawmark-IM5-j3x",
  event: "eventmark-IM5-h6d",
  balance: "balancemark-IM5-s8g",
} as const;

/** Where the rows of `oneOfEach` are, per table. */
const PLACE: Record<ImportTable, Place> = {
  import_accounts: 1,
  import_records: recordKey(keyK(), A, "r1"),
  raw_responses: 1,
  import_events: 1,
  balances: DAY,
};

/** The text that the SPEC seals for each row of `oneOfEach`. */
function sealedTexts(): Record<ImportTable, string> {
  const c = oneOfEach();
  return {
    import_accounts: JSON.stringify(c.state),
    import_records: JSON.stringify(c.insertRecords?.[0]),
    raw_responses: JSON.stringify(c.putRaw?.document),
    import_events: JSON.stringify(c.appendEvents?.[0]),
    balances: JSON.stringify(c.putBalance?.document),
  };
}

describe("IM5 no plain text at rest", () => {
  it("after commits with markers in every document and id, no file in the store directory holds a marker or the key bytes", async () => {
    const key = distinctiveKey();
    const { dir, store } = await freshStore({ key });
    const m = store.imports;
    const check = () => {
      const files = allFiles(dir);
      expect(files.length).toBeGreaterThan(0);
      for (const { path, bytes } of files) {
        for (const s of [...Object.values(MARK), ...keySpellings(key)])
          expect(bytes.includes(Buffer.from(s, "utf8")), `${s} in ${path}`).toBe(false);
        expect(bytes.includes(Buffer.from(key)), `key bytes in ${path}`).toBe(false);
      }
    };
    okOf(
      await m.commit(A, 0, {
        state: { _synthetic: true, note: MARK.state },
        putRaw: { number: 1, document: { note: MARK.raw } },
        insertRecords: [
          { id: MARK.id, document: { note: MARK.record } },
          { id: MARK.updatedId, document: {} },
        ],
        appendEvents: [{ note: MARK.event }],
        putBalance: { day: DAY, document: { note: MARK.balance } },
      }),
    );
    check();
    okOf(
      await m.commit(A, 1, {
        state: { _synthetic: true, note: MARK.state },
        deleteRaws: [1],
        updateRecords: [{ id: MARK.updatedId, document: { note: MARK.record } }],
      }),
    );
    check();
    // The markers were stored: they come back from the reads.
    expect(okOf(await m.records(A)).records.map((r) => r.id)).toEqual([MARK.id, MARK.updatedId]);
    store.close();
    check();
  });
});

describe("IM5 the stored form is that of the SPEC", () => {
  for (const table of IMPORT_TABLES) {
    it(`${table}: the blob opens with its own subkey and associated data, and holds the JSON text`, async () => {
      const { path, store } = await freshStore();
      okOf(await store.imports.commit(A, 0, oneOfEach()));
      const row = onlyRow(path, table, A);
      expect(row.blob[0]).toBe(0x01);
      expect(openFor(keyK(), table, A, PLACE[table], row.blob)).toBe(sealedTexts()[table]);
      expect(openFor(keyK2(), table, A, PLACE[table], row.blob)).toBeNull();
    });
  }

  it("record_key is the HMAC-SHA256 of the account id, NUL and the record id, so it differs per account", async () => {
    const { path, store } = await freshStore();
    const insertRecords = [{ id: "synthetic-ø-1", document: {} }];
    okOf(await store.imports.commit(A, 0, { state: {}, insertRecords }));
    okOf(await store.imports.commit(B, 0, { state: {}, insertRecords }));
    const keys = importRows(path, "import_records").map((r) =>
      Buffer.from(r.place as Uint8Array).toString("hex"),
    );
    expect(keys).toEqual(
      [A, B].map((account) => recordKey(keyK(), account, "synthetic-ø-1").toString("hex")),
    );
    expect(keys[0]).not.toBe(keys[1]);
  });

  it("two commits of the same documents store different blobs, each with its own nonce", async () => {
    const { path, store } = await freshStore();
    const m = store.imports;
    const c = oneOfEach();
    const blobs = () => IMPORT_TABLES.flatMap((t) => importRows(path, t).map((r) => r.blob));
    okOf(await m.commit(A, 0, c));
    const first = blobs();
    okOf(
      await m.commit(A, 1, {
        state: c.state,
        deleteRaws: [1],
        putRaw: { number: 1, document: c.putRaw?.document },
        updateRecords: c.insertRecords ?? [],
        appendEvents: c.appendEvents ?? [],
        putBalance: { day: DAY, document: c.putBalance?.document },
      }),
    );
    const second = blobs();
    // Five tables, and the second commit adds one event to the first.
    expect([first.length, second.length]).toEqual([5, 6]);
    const nonce = (blob: Buffer) => blob.subarray(1, 13).toString("hex");
    // Only the first event is the same row as before.
    expect(new Set([...first, ...second].map(nonce)).size).toBe(10);
  });
});

describe("IM5 a blob in another place, or a changed one, gives storage", () => {
  const otherPlaces: readonly [ImportTable, string, Place][] = [
    ["import_records", "another record key", recordKey(keyK(), A, "r2")],
    ["raw_responses", "another number", 2],
    ["import_events", "another number", 2],
    ["balances", "another day", "2026-03-11"],
  ];

  for (const table of IMPORT_TABLES) {
    it(`${table}: a blob copied to another account`, async () => {
      const { path, store } = await freshStore();
      okOf(await store.imports.commit(A, 0, oneOfEach()));
      const row = onlyRow(path, table, A);
      addRow(path, table, { ...row, accountId: B });
      expectError(await READ_OF[table](store.imports, B), { kind: "storage" });
      okOf(await READ_OF[table](store.imports, A));
    });

    it(`${table}: a blob with one flipped byte, in the format byte, nonce, text or tag`, async () => {
      const { path, store } = await freshStore();
      okOf(await store.imports.commit(A, 0, oneOfEach()));
      const { blob } = onlyRow(path, table, A);
      for (const at of [0, 1, 13, blob.length - 1]) {
        const flipped = Buffer.from(blob);
        flipped[at] = (flipped[at] ?? 0) ^ 0x01;
        changeRow(path, table, A, { blob: flipped });
        expectError(await READ_OF[table](store.imports, A), { kind: "storage" });
      }
      changeRow(path, table, A, { blob });
      okOf(await READ_OF[table](store.imports, A));
    });
  }

  for (const [table, what, place] of otherPlaces) {
    it(`${table}: a blob copied to ${what} of the same account`, async () => {
      const { path, store } = await freshStore();
      okOf(await store.imports.commit(A, 0, oneOfEach()));
      addRow(path, table, { ...onlyRow(path, table, A), place });
      expectError(await READ_OF[table](store.imports, A, 2), { kind: "storage" });
    });
  }

  it("import_accounts: a state whose revision the test changed", async () => {
    const { path, store } = await freshStore();
    okOf(await store.imports.commit(A, 0, oneOfEach()));
    changeRow(path, "import_accounts", A, { place: 2 });
    expectError(await store.imports.state(A), { kind: "storage" });
  });

  it("one bad row among good ones gives storage for the whole call: records, events and balances", async () => {
    const { path, store } = await freshStore();
    const m = store.imports;
    okOf(await m.commit(A, 0, oneOfEach()));
    const bad = Buffer.alloc(40, 1);
    addRow(path, "import_records", { accountId: A, place: Buffer.alloc(32, 9), blob: bad });
    addRow(path, "import_events", { accountId: A, place: 2, blob: bad });
    addRow(path, "balances", { accountId: A, place: "2026-03-11", blob: bad });
    expectError(await m.records(A), { kind: "storage" });
    expectError(await m.events(A, 0), { kind: "storage" });
    expectError(await m.balances(A), { kind: "storage" });
  });
});

describe("IM5 a sealed record must be exactly an object with id and document", () => {
  const seal = (text: string) =>
    sealFor(keyK(), "import_records", A, recordKey(keyK(), A, "r1"), text);

  /** A store whose record `r1` holds `text`, sealed by the test for its own place. */
  async function withRecord(text: string) {
    const { path, store } = await freshStore();
    okOf(await store.imports.commit(A, 0, oneOfEach()));
    changeRow(path, "import_records", A, { blob: seal(text) });
    return store.imports;
  }

  const bad: readonly [string, string][] = [
    ["an extra key", '{"id":"r1","document":{},"extra":1}'],
    ["no id", '{"document":{}}'],
    ["another key in place of id", '{"key":"r1","document":{}}'],
    ["an empty id", '{"id":"","document":{}}'],
    ["an id that is a number", '{"id":1,"document":{}}'],
    ["no document", '{"id":"r1"}'],
    ["an array", '["r1",{}]'],
    ["null", "null"],
    ["text that is not JSON", "{"],
  ];
  for (const [what, text] of bad) {
    it(`${what}: storage`, async () => {
      expectError(await (await withRecord(text)).records(A), { kind: "storage" });
    });
  }

  it("a valid record sealed by the test is read back (the control for the cases above)", async () => {
    const m = await withRecord('{"id":"r1","document":{"n":1}}');
    expect(okOf(await m.records(A)).records).toStrictEqual([{ id: "r1", document: { n: 1 } }]);
  });

  for (const table of ["import_accounts", "raw_responses", "import_events", "balances"] as const) {
    it(`${table}: a document sealed by the test whose text is not JSON gives storage`, async () => {
      const { path, store } = await freshStore();
      okOf(await store.imports.commit(A, 0, oneOfEach()));
      changeRow(path, table, A, { blob: sealFor(keyK(), table, A, PLACE[table], "{") });
      expectError(await READ_OF[table](store.imports, A), { kind: "storage" });
    });
  }
});

describe("IM5 what does not open a stored document", () => {
  it("records gives the revision and the records also when the state cannot be opened", async () => {
    const { path, store } = await freshStore();
    const m = store.imports;
    okOf(await m.commit(A, 0, oneOfEach()));
    const before = await m.records(A);
    changeRow(path, "import_accounts", A, { blob: Buffer.alloc(40, 1) });
    expectError(await m.state(A), { kind: "storage" });
    expect(await m.records(A)).toStrictEqual(before);
  });

  it("commit replaces an unreadable state, record and balance without an error", async () => {
    const { path, store } = await freshStore();
    const m = store.imports;
    okOf(await m.commit(A, 0, oneOfEach()));
    const dump = dumpStore(path);
    for (const table of ["import_accounts", "import_records", "balances"] as const)
      changeRow(path, table, A, { blob: Buffer.alloc(40, 1) });
    expect(dumpStore(path)).not.toEqual(dump);
    okOf(
      await m.commit(A, 1, {
        state: { n: 2 },
        updateRecords: [{ id: "r1", document: { n: 2 } }],
        putBalance: { day: DAY, document: { n: 2 } },
      }),
    );
    expect(okOf(await m.state(A))).toStrictEqual({ revision: 2, state: { n: 2 } });
    expect(okOf(await m.records(A)).records).toStrictEqual([{ id: "r1", document: { n: 2 } }]);
    expect(okOf(await m.balances(A))).toStrictEqual([{ day: DAY, document: { n: 2 } }]);
  });
});
