// T065 import data: exports and migration 3 (src/store/SPEC.md § Import data › Schema; § Scenarios › Rules ›
// Open; § Acceptance criteria › Import data IM1 and IM2). The test makes version-1 and version-2 stores
// itself, with raw SQL and blobs sealed by § Encryption. Console is spied in every test.
import { DatabaseSync } from "node:sqlite";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MIGRATION_4_SQL } from "../../tests/helpers/consents.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_TABLES,
  dumpStore,
  IMPORT_TABLES,
  makeVersion2Store,
  MIGRATION_2_SQL,
  MIGRATION_3_SQL,
  oneOfEach,
  readAll,
} from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MIGRATION_7_SQL } from "../../tests/helpers/investment-entries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MIGRATION_6_SQL } from "../../tests/helpers/loan-balances.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { listsOf, makeVersion1Store, MIGRATION_1_SQL } from "../../tests/helpers/pushed-lists.js";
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
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MIGRATION_5_SQL } from "../../tests/helpers/sent-alerts.js";
import type { IsoDate, MoneyResult } from "../core/index.js";
import type {
  ImportAccountState,
  ImportChanges,
  ImportDocument,
  ImportRepository,
  RepositoryError,
  Store,
} from "./index.js";
import { openStore } from "./index.js";

installGuards();

const SCENARIO = { id: ID, document: docA() };
const LIST = { accountId: "acc-001", actualAccountId: "act-001", ids: ["r1", "r2"] };

describe("IM1 index.ts exports the four Import data types, and an open store has imports", () => {
  it("the four types are those of the SPEC (type checker)", () => {
    expectTypeOf<ImportAccountState>().toEqualTypeOf<{
      readonly revision: number;
      readonly state: unknown;
    }>();
    expectTypeOf<ImportDocument>().toEqualTypeOf<{
      readonly id: string;
      readonly document: unknown;
    }>();
    expectTypeOf<ImportChanges>().toEqualTypeOf<{
      readonly state: unknown;
      readonly deleteRaws?: readonly number[];
      readonly putRaw?: { readonly number: number; readonly document: unknown };
      readonly insertRecords?: readonly ImportDocument[];
      readonly updateRecords?: readonly ImportDocument[];
      readonly appendEvents?: readonly unknown[];
      readonly putBalance?: { readonly day: IsoDate; readonly document: unknown };
    }>();
    type Reply<T> = Promise<MoneyResult<T, RepositoryError>>;
    expectTypeOf<ImportRepository>().toEqualTypeOf<{
      state(accountId: string): Reply<ImportAccountState>;
      records(
        accountId: string,
      ): Reply<{ readonly revision: number; readonly records: readonly ImportDocument[] }>;
      raw(accountId: string, number: number): Reply<unknown>;
      events(
        accountId: string,
        after: number,
      ): Reply<readonly { readonly number: number; readonly document: unknown }[]>;
      balances(
        accountId: string,
      ): Reply<readonly { readonly day: IsoDate; readonly document: unknown }[]>;
      commit(accountId: string, revision: number, changes: ImportChanges): Reply<number>;
    }>();
  });

  it("imports is a required field of Store (type checker)", () => {
    expectTypeOf<Store["imports"]>().toEqualTypeOf<ImportRepository>();
  });

  it("an open store has imports with the six functions, next to scenarios and pushedLists", async () => {
    const { store } = await freshStore();
    const names = ["state", "records", "raw", "events", "balances", "commit"] as const;
    for (const name of names) expect(typeof store.imports[name], name).toBe("function");
    expect(typeof store.scenarios.list).toBe("function");
    expect(typeof store.pushedLists?.get).toBe("function");
  });
});

/** Columns, primary keys, NOT NULL and WITHOUT ROWID of every table, as SQLite reports them. */
function describeTables(db: DatabaseSync): unknown {
  return ALL_TABLES.map((table) => ({
    table,
    columns: db.prepare(`SELECT * FROM pragma_table_info('${table}')`).all(),
    kind: db
      .prepare(
        "SELECT type, ncol, wr, strict FROM pragma_table_list WHERE schema = 'main' AND name = ?",
      )
      .get(table),
  }));
}

describe("IM2 (amended in T137) migration 3: five new tables; user_version is now 7", () => {
  it("a new store has user_version 7 and exactly the tables of migrations 1 to 7, all new ones empty", async () => {
    const { path, store } = await freshStore();
    store.close();
    expect(userVersion(path)).toBe(7);
    expect(tableNames(path)).toEqual(ALL_TABLES);
    for (const row of dumpStore(path)) expect(row).toMatch(/^store_meta: "key-check"/);
  });

  it("the tables have the columns, keys and WITHOUT ROWID of the SPEC's SQL", async () => {
    const { path, store } = await freshStore();
    store.close();
    const spec = new DatabaseSync(":memory:");
    try {
      spec.exec(
        MIGRATION_1_SQL +
          MIGRATION_2_SQL +
          MIGRATION_3_SQL +
          MIGRATION_4_SQL +
          MIGRATION_5_SQL +
          MIGRATION_6_SQL +
          MIGRATION_7_SQL,
      );
      expect(withRaw(path, describeTables, true)).toEqual(describeTables(spec));
    } finally {
      spec.close();
    }
  });

  it("the tables refuse a revision, a raw number and an event number below 1", async () => {
    const { path, store } = await freshStore();
    store.close();
    withRaw(path, (db) => {
      for (const [table, column] of [
        ["import_accounts", "revision"],
        ["raw_responses", "number"],
        ["import_events", "number"],
      ] as const) {
        const insert = db.prepare(
          `INSERT INTO ${table} (account_id, ${column}, document) VALUES ('acc-001', ?, x'01')`,
        );
        expect(() => insert.run(0), `${table}.${column} = 0`).toThrow(/CHECK/);
        expect(() => insert.run(1), `${table}.${column} = 1`).not.toThrow();
      }
    });
  });

  it("a version-1 store with a scenario opens at user_version 7, and the scenario reads back unchanged", async () => {
    const options = optionsFor(tempDir());
    makeVersion1Store(options.path, options.key, SCENARIO);
    const store = await openOk(options);
    expect(userVersion(options.path)).toBe(7);
    expect(tableNames(options.path)).toEqual(ALL_TABLES);
    expect(okOf(await store.scenarios.get(ID))).toStrictEqual({
      id: ID,
      revision: 1,
      document: docA(),
    });
  });

  it("a version-2 store with a scenario and a pushed list opens at user_version 7, and both read back unchanged", async () => {
    const options = optionsFor(tempDir());
    makeVersion2Store(options.path, options.key, SCENARIO, LIST);
    expect(userVersion(options.path)).toBe(2);
    const store = await openOk(options);
    expect(userVersion(options.path)).toBe(7);
    expect(tableNames(options.path)).toEqual(ALL_TABLES);
    expect(okOf(await store.scenarios.get(ID))).toStrictEqual({
      id: ID,
      revision: 1,
      document: docA(),
    });
    expect(okOf(await listsOf(store).get(LIST.accountId, LIST.actualAccountId))).toEqual(LIST.ids);
  });

  it("migration from version 2 changes no stored row, and a commit then works", async () => {
    const options = optionsFor(tempDir());
    makeVersion2Store(options.path, options.key, SCENARIO, LIST);
    const rows = (table: string) =>
      withRaw(options.path, (db) => db.prepare(`SELECT * FROM ${table}`).all(), true);
    const old = ["store_meta", "scenarios", "pushed_lists"];
    const before = old.map(rows);
    const store = await openOk(options);
    expect(old.map(rows)).toEqual(before);
    expect(await store.imports.commit("acc-001", 0, oneOfEach())).toStrictEqual({
      ok: true,
      value: 1,
    });
  });

  it("a version-7 store opens again without a change to its file", async () => {
    const { dir, path, store } = await freshStore();
    okOf(await store.imports.commit("acc-001", 0, oneOfEach()));
    const reads = await readAll(store.imports, "acc-001");
    store.close();
    expect(userVersion(path)).toBe(7);
    const sha = fileSha(path);
    const again = await openOk(optionsFor(dir));
    expect(await readAll(again.imports, "acc-001")).toEqual(reads);
    again.close();
    expect(fileSha(path)).toBe(sha);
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

  it("a version-2 store that already holds a table balances gives open-failed, stays at version 2 and gets no other new table", async () => {
    const options = optionsFor(tempDir());
    makeVersion2Store(options.path, options.key, SCENARIO, LIST, "CREATE TABLE balances (x TEXT);");
    expectError(await openStore(options), { kind: "open-failed" });
    expect(userVersion(options.path)).toBe(2);
    expect(tableNames(options.path)).toEqual([
      "balances",
      "pushed_lists",
      "scenarios",
      "store_meta",
    ]);
  });

  it("a version-1 store that already holds a table balances gives open-failed and keeps migration 2 (version 2)", async () => {
    const options = optionsFor(tempDir());
    makeVersion1Store(options.path, options.key, SCENARIO, "CREATE TABLE balances (x TEXT);");
    expectError(await openStore(options), { kind: "open-failed" });
    expect(userVersion(options.path)).toBe(2);
    expect(tableNames(options.path)).toEqual([
      "balances",
      "pushed_lists",
      "scenarios",
      "store_meta",
    ]);
  });

  it("a version-2 store opened with another key gives wrong-key, and its file bytes are unchanged", async () => {
    const options = optionsFor(tempDir());
    makeVersion2Store(options.path, options.key, SCENARIO, LIST);
    const sha = fileSha(options.path);
    expectError(await openStore({ ...options, key: keyK2() }), { kind: "wrong-key" });
    expect(fileSha(options.path)).toBe(sha);
    for (const table of IMPORT_TABLES) expect(tableNames(options.path)).not.toContain(table);
  });
});
