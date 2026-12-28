// T071 consents: exports and migration 4 (src/store/SPEC.md § Consents › Schema; § Scenarios › Rules › Open;
// § Acceptance criteria › Consents CO1 and CO2). The test makes stores of versions 1, 2 and 3 itself, with raw
// SQL and blobs sealed by § Encryption. Console is spied in every test.
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  consentRows,
  IMPORT_ACCOUNT,
  makeVersion3Store,
  MIGRATION_4_SQL,
} from "../../tests/helpers/consents.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_TABLES,
  dumpStore,
  makeVersion2Store,
  oneOfEach,
  readAll,
} from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { listsOf, makeVersion1Store } from "../../tests/helpers/pushed-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docA,
  expectError,
  fileSha,
  freshStore,
  ID,
  installGuards,
  keyK2,
  okOf,
  openOk,
  optionsFor,
  tableNames,
  tempDir,
  userVersion,
  withRaw,
} from "../../tests/helpers/scenarios.js";
import type { MoneyResult } from "../core/index.js";
import type { ConsentRecord, ConsentRepository, RepositoryError, Store } from "./index.js";
import { openStore } from "./index.js";

installGuards();

const SCENARIO = { id: ID, document: docA() };
const LIST = { accountId: IMPORT_ACCOUNT, actualAccountId: "act-001", ids: ["r1", "r2"] };

// ---- What the older stores hold, as the repositories must return it ----

async function expectScenario(store: Store) {
  expect(await store.scenarios.list()).toStrictEqual({
    ok: true,
    value: [{ id: ID, revision: 1, document: docA() }],
  });
}

async function expectList(store: Store) {
  expect(await listsOf(store).get(LIST.accountId, LIST.actualAccountId)).toStrictEqual({
    ok: true,
    value: LIST.ids,
  });
}

async function expectImports(store: Store) {
  const c = oneOfEach();
  expect(await readAll(store.imports, IMPORT_ACCOUNT, [1])).toStrictEqual({
    state: { ok: true, value: { revision: 1, state: c.state } },
    records: { ok: true, value: { revision: 1, records: c.insertRecords } },
    raws: [{ ok: true, value: c.putRaw?.document }],
    events: { ok: true, value: [{ number: 1, document: c.appendEvents?.[0] }] },
    balances: { ok: true, value: [c.putBalance] },
  });
}

/** The new table is empty and can be used. */
async function expectNewConsents(store: Store) {
  expect(await store.consents.bankIds()).toStrictEqual({ ok: true, value: [] });
  expect(await store.consents.save("bank-b", 0, { _synthetic: true })).toStrictEqual({
    ok: true,
    value: 1,
  });
  expect(await store.consents.get("bank-b")).toStrictEqual({
    ok: true,
    value: { revision: 1, document: { _synthetic: true } },
  });
}

describe("CO1 index.ts exports ConsentRepository and ConsentRecord, and an open store has consents", () => {
  it("the two types are those of the SPEC (type checker)", () => {
    expectTypeOf<ConsentRecord>().toEqualTypeOf<{
      readonly revision: number;
      readonly document: unknown;
    }>();
    type Reply<T> = Promise<MoneyResult<T, RepositoryError>>;
    expectTypeOf<ConsentRepository>().toEqualTypeOf<{
      get(bankId: string): Reply<ConsentRecord>;
      save(bankId: string, revision: number, document: unknown): Reply<number>;
      bankIds(): Reply<readonly string[]>;
    }>();
  });

  it("consents is a required field of Store (type checker)", () => {
    expectTypeOf<Store["consents"]>().toEqualTypeOf<ConsentRepository>();
  });

  it("an open store has consents with exactly get, save and bankIds, next to the other repositories", async () => {
    const { store } = await freshStore();
    expect(Object.keys(store.consents).sort()).toEqual(["bankIds", "get", "save"]);
    for (const f of Object.values(store.consents)) expect(typeof f).toBe("function");
    expect(typeof store.scenarios.list).toBe("function");
    expect(typeof listsOf(store).get).toBe("function");
    expect(typeof store.imports.state).toBe("function");
  });

  it("saving a consent changes nothing in the other repositories, and their writes change no consent", async () => {
    const { path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    okOf(await listsOf(store).save(LIST.accountId, LIST.actualAccountId, LIST.ids));
    okOf(await store.imports.commit(IMPORT_ACCOUNT, 0, oneOfEach()));
    const others = dumpStore(path);
    // The bank id may equal an account id: the tables are separate.
    okOf(await store.consents.save(IMPORT_ACCOUNT, 0, { _synthetic: true }));
    expect(dumpStore(path).filter((row) => !row.startsWith("bank_consents: "))).toEqual(others);
    await expectScenario(store);
    await expectList(store);
    await expectImports(store);
    const consents = consentRows(path);
    okOf(await store.imports.commit(IMPORT_ACCOUNT, 1, { state: { n: 2 } }));
    okOf(await store.scenarios.remove(ID, 1));
    okOf(await listsOf(store).save(LIST.accountId, LIST.actualAccountId, []));
    expect(consentRows(path)).toEqual(consents);
  });
});

describe("CO2 (amended in T137) migration 4: the table bank_consents; user_version is now 7", () => {
  it("a new store has user_version 7 and exactly the tables of migrations 1 to 7, with no consent", async () => {
    const { path, store } = await freshStore();
    store.close();
    expect(userVersion(path)).toBe(7);
    expect(tableNames(path)).toEqual(ALL_TABLES);
    expect(consentRows(path)).toEqual([]);
  });

  it("bank_consents has the columns and key of the SPEC, and refuses a revision below 1", async () => {
    const { path, store } = await freshStore();
    store.close();
    withRaw(path, (db) => {
      const columns = db
        .prepare("SELECT name, type, pk FROM pragma_table_info('bank_consents')")
        .all()
        .map((c) => ({ ...c }));
      expect(columns).toEqual([
        { name: "bank_id", type: "TEXT", pk: 1 },
        { name: "revision", type: "INTEGER", pk: 0 },
        { name: "document", type: "BLOB", pk: 0 },
      ]);
      const insert = db.prepare(
        "INSERT INTO bank_consents (bank_id, revision, document) VALUES ('bank-b', ?, x'01')",
      );
      expect(() => insert.run(0)).toThrow(/CHECK/);
      expect(() => insert.run(1)).not.toThrow();
    });
  });

  it("a version-1 store with a scenario opens at user_version 7; no row changes, and the scenario reads back", async () => {
    const options = optionsFor(tempDir());
    makeVersion1Store(options.path, options.key, SCENARIO);
    expect(userVersion(options.path)).toBe(1);
    const before = dumpStore(options.path);
    const store = await openOk(options);
    expect(userVersion(options.path)).toBe(7);
    expect(tableNames(options.path)).toEqual(ALL_TABLES);
    expect(dumpStore(options.path)).toEqual(before);
    await expectScenario(store);
    await expectNewConsents(store);
  });

  it("a version-2 store with a scenario and a pushed list opens at user_version 7; no row changes, and both read back", async () => {
    const options = optionsFor(tempDir());
    makeVersion2Store(options.path, options.key, SCENARIO, LIST);
    expect(userVersion(options.path)).toBe(2);
    const before = dumpStore(options.path);
    const store = await openOk(options);
    expect(userVersion(options.path)).toBe(7);
    expect(tableNames(options.path)).toEqual(ALL_TABLES);
    expect(dumpStore(options.path)).toEqual(before);
    await expectScenario(store);
    await expectList(store);
    await expectNewConsents(store);
  });

  it("a version-3 store with a scenario, a pushed list and import data opens at user_version 7; no row changes, and all read back", async () => {
    const options = optionsFor(tempDir());
    makeVersion3Store(options.path, options.key, SCENARIO, LIST);
    expect(userVersion(options.path)).toBe(3);
    const before = dumpStore(options.path);
    const store = await openOk(options);
    expect(userVersion(options.path)).toBe(7);
    expect(tableNames(options.path)).toEqual(ALL_TABLES);
    expect(dumpStore(options.path)).toEqual(before);
    await expectScenario(store);
    await expectList(store);
    await expectImports(store);
    await expectNewConsents(store);
  });

  it("user_version 8 gives schema-too-new, found 8, supported 7, and the file bytes are unchanged", async () => {
    const { dir, path, store } = await freshStore();
    store.close();
    withRaw(path, (db) => {
      db.exec("PRAGMA user_version = 8");
    });
    const sha = fileSha(path);
    expectError(await openStore(optionsFor(dir)), {
      kind: "schema-too-new",
      found: 8,
      supported: 7,
    });
    expect(fileSha(path)).toBe(sha);
  });

  // The table that is in the way has other columns, or exactly those of migration 4.
  for (const [what, sql] of [
    ["another form", "CREATE TABLE bank_consents (x TEXT);"],
    ["the form of migration 4", MIGRATION_4_SQL],
  ] as const) {
    it(`a version-3 store that already holds a table bank_consents (${what}) gives open-failed and stays at version 3`, async () => {
      const options = optionsFor(tempDir());
      makeVersion3Store(options.path, options.key, SCENARIO, LIST, sql);
      const before = dumpStore(options.path);
      expectError(await openStore(options), { kind: "open-failed" });
      expect(userVersion(options.path)).toBe(3);
      expect(dumpStore(options.path)).toEqual(before);
    });
  }

  it("a version-2 store that already holds a table bank_consents gives open-failed and keeps migration 3 (version 3)", async () => {
    const options = optionsFor(tempDir());
    const inTheWay = "CREATE TABLE bank_consents (x TEXT);";
    makeVersion2Store(options.path, options.key, SCENARIO, LIST, inTheWay);
    expectError(await openStore(options), { kind: "open-failed" });
    expect(userVersion(options.path)).toBe(3);
    // It stops before migrations 5 to 7, so there is no table sent_alerts (T109), loan_balances (T128) or
    // investment_entries (T137).
    expect(tableNames(options.path)).toEqual(
      ALL_TABLES.filter(
        (t) => t !== "sent_alerts" && t !== "loan_balances" && t !== "investment_entries",
      ),
    );
  });

  it("a version-3 store opened with another key gives wrong-key, and its file bytes are unchanged", async () => {
    const options = optionsFor(tempDir());
    makeVersion3Store(options.path, options.key, SCENARIO, LIST);
    const sha = fileSha(options.path);
    expectError(await openStore({ ...options, key: keyK2() }), { kind: "wrong-key" });
    expect(fileSha(options.path)).toBe(sha);
    expect(userVersion(options.path)).toBe(3);
  });
});
