// T109 sent alerts: exports and migration 5 (src/store/SPEC.md § Sent alerts › Schema; § Scenarios › Rules ›
// Open; § Acceptance criteria › Sent alerts SA1 and SA2). The test makes stores of versions 1 to 4 itself, with
// raw SQL and blobs sealed by § Encryption. Console is spied in every test.
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { IMPORT_ACCOUNT, makeVersion3Store } from "../../tests/helpers/consents.js";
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
  docB,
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
import {
  alertRow,
  alertRows,
  CONSENT_BANK,
  consentDocument,
  makeVersion4Store,
  MIGRATION_5_SQL,
} from "../../tests/helpers/sent-alerts.js";
import type { MoneyResult } from "../core/index.js";
import type { RepositoryError, SentAlertRepository, SentAlerts, Store } from "./index.js";
import { openStore } from "./index.js";

installGuards();

const SCENARIO = { id: ID, document: docA() };
const LIST = { accountId: IMPORT_ACCOUNT, actualAccountId: "act-001", ids: ["r1", "r2"] };
const KEYS = ["consent-ending:14:c1", "other:x"];

describe("SA1 index.ts exports SentAlertRepository and SentAlerts, and an open store has sentAlerts", () => {
  it("the two types are those of the SPEC (type checker)", () => {
    expectTypeOf<SentAlerts>().toEqualTypeOf<{
      readonly revision: number;
      readonly keys: readonly string[];
    }>();
    type Reply<T> = Promise<MoneyResult<T, RepositoryError>>;
    expectTypeOf<SentAlertRepository>().toEqualTypeOf<{
      get(): Reply<SentAlerts>;
      save(revision: number, keys: readonly string[]): Reply<number>;
    }>();
  });

  it("sentAlerts is a required field of Store (type checker)", () => {
    expectTypeOf<Store["sentAlerts"]>().toEqualTypeOf<SentAlertRepository>();
  });

  it("an open store has sentAlerts with exactly the functions get and save, next to the other repositories", async () => {
    const { store } = await freshStore();
    expect(Object.keys(store.sentAlerts).sort()).toEqual(["get", "save"]);
    for (const f of Object.values(store.sentAlerts)) expect(typeof f).toBe("function");
    expect(typeof store.scenarios.list).toBe("function");
    expect(typeof listsOf(store).get).toBe("function");
    expect(typeof store.imports.state).toBe("function");
    expect(typeof store.consents.get).toBe("function");
  });

  it("saving the list changes no row of another table, and the writes of the others do not change its row", async () => {
    const { path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    okOf(await listsOf(store).save(LIST.accountId, LIST.actualAccountId, LIST.ids));
    okOf(await store.imports.commit(IMPORT_ACCOUNT, 0, oneOfEach()));
    okOf(await store.consents.save(CONSENT_BANK, 0, consentDocument()));
    const others = () => dumpStore(path).filter((row) => !row.startsWith("sent_alerts: "));
    const before = others();
    okOf(await store.sentAlerts.save(0, KEYS));
    okOf(await store.sentAlerts.save(1, []));
    okOf(await store.sentAlerts.save(2, KEYS));
    expect(others()).toEqual(before);

    const row = alertRow(path);
    okOf(await store.scenarios.update(ID, 1, docB()));
    okOf(await store.scenarios.remove(ID, 2));
    okOf(await listsOf(store).save(LIST.accountId, LIST.actualAccountId, []));
    okOf(await store.imports.commit(IMPORT_ACCOUNT, 1, { state: { _synthetic: true, n: 2 } }));
    okOf(await store.consents.save(CONSENT_BANK, 1, null));
    expect(others()).not.toEqual(before);
    expect(alertRow(path)).toEqual(row);
    expect(okOf(await store.sentAlerts.get())).toStrictEqual({ revision: 3, keys: KEYS });
  });
});

describe("SA2 (amended in T137) migration 5: user_version 7 and the table sent_alerts", () => {
  it("a new store has user_version 7 and exactly the tables of migrations 1 to 7, with no list", async () => {
    const { path, store } = await freshStore();
    store.close();
    expect(userVersion(path)).toBe(7);
    expect(tableNames(path)).toEqual(ALL_TABLES);
    expect(ALL_TABLES).toContain("sent_alerts");
    expect(alertRows(path)).toEqual([]);
  });

  it("sent_alerts has the columns and the key of the SPEC", async () => {
    const { path, store } = await freshStore();
    store.close();
    const columns = withRaw(path, (db) =>
      db
        .prepare(
          `SELECT name, type, "notnull" AS required, pk FROM pragma_table_info('sent_alerts')`,
        )
        .all()
        .map((c) => ({ ...c })),
    );
    expect(columns).toEqual([
      { name: "id", type: "INTEGER", required: 1, pk: 1 },
      { name: "revision", type: "INTEGER", required: 1, pk: 0 },
      { name: "document", type: "BLOB", required: 1, pk: 0 },
    ]);
  });

  it("sent_alerts refuses an id other than 1 and a revision below 1, and takes id 1 with revision 1", async () => {
    const { path, store } = await freshStore();
    store.close();
    withRaw(path, (db) => {
      const insert = db.prepare(
        "INSERT INTO sent_alerts (id, revision, document) VALUES (?, ?, x'01')",
      );
      for (const id of [0, 2, -1])
        expect(() => insert.run(id, 1), `id ${String(id)}`).toThrow(/CHECK/);
      for (const revision of [0, -1])
        expect(() => insert.run(1, revision), `revision ${String(revision)}`).toThrow(/CHECK/);
      expect(() => insert.run(1, 1)).not.toThrow();
    });
  });

  const older: readonly [number, string, (path: string, key: Uint8Array) => void][] = [
    [
      1,
      "a scenario",
      (path, key) => {
        makeVersion1Store(path, key, SCENARIO);
      },
    ],
    [
      2,
      "a scenario and a pushed list",
      (path, key) => {
        makeVersion2Store(path, key, SCENARIO, LIST);
      },
    ],
    [
      3,
      "a scenario, a pushed list and import data",
      (path, key) => {
        makeVersion3Store(path, key, SCENARIO, LIST);
      },
    ],
    [
      4,
      "a scenario, a pushed list, import data and a consent",
      (path, key) => {
        makeVersion4Store(path, key, SCENARIO, LIST);
      },
    ],
  ];
  for (const [version, holds, make] of older) {
    it(`a version-${String(version)} store with ${holds} opens at user_version 7; no earlier row changes, and the new list is empty and can be saved`, async () => {
      const options = optionsFor(tempDir());
      make(options.path, options.key);
      expect(userVersion(options.path)).toBe(version);
      const before = dumpStore(options.path);
      const store = await openOk(options);
      expect(userVersion(options.path)).toBe(7);
      expect(tableNames(options.path)).toEqual(ALL_TABLES);
      expect(dumpStore(options.path)).toEqual(before);
      expect(okOf(await store.scenarios.list())).toStrictEqual([
        { id: ID, revision: 1, document: docA() },
      ]);
      expect(okOf(await store.sentAlerts.get())).toStrictEqual({ revision: 0, keys: [] });
      expect(okOf(await store.sentAlerts.save(0, KEYS))).toBe(1);
      expect(okOf(await store.sentAlerts.get())).toStrictEqual({ revision: 1, keys: KEYS });
    });
  }

  it("what a version-4 store holds reads back unchanged after the migration", async () => {
    const options = optionsFor(tempDir());
    makeVersion4Store(options.path, options.key, SCENARIO, LIST);
    const store = await openOk(options);
    expect(userVersion(options.path)).toBe(7);
    expect(okOf(await listsOf(store).get(LIST.accountId, LIST.actualAccountId))).toEqual(LIST.ids);
    const c = oneOfEach();
    expect(await readAll(store.imports, IMPORT_ACCOUNT, [1])).toStrictEqual({
      state: { ok: true, value: { revision: 1, state: c.state } },
      records: { ok: true, value: { revision: 1, records: c.insertRecords } },
      raws: [{ ok: true, value: c.putRaw?.document }],
      events: { ok: true, value: [{ number: 1, document: c.appendEvents?.[0] }] },
      balances: { ok: true, value: [c.putBalance] },
    });
    expect(okOf(await store.consents.get(CONSENT_BANK))).toStrictEqual({
      revision: 1,
      document: consentDocument(),
    });
  });

  it("user_version 8 gives schema-too-new, found 8, supported 7, and the file bytes are unchanged", async () => {
    const { dir, path, store } = await freshStore();
    okOf(await store.sentAlerts.save(0, KEYS));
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

  // The table that is in the way has other columns, or exactly those of migration 5; each holds a row.
  for (const [what, sql] of [
    [
      "another form",
      "CREATE TABLE sent_alerts (x TEXT); INSERT INTO sent_alerts VALUES ('synthetic');",
    ],
    [
      "the form of migration 5",
      `${MIGRATION_5_SQL} INSERT INTO sent_alerts (id, revision, document) VALUES (1, 1, x'01');`,
    ],
  ] as const) {
    it(`a version-4 store that already holds a table sent_alerts (${what}) gives open-failed, stays at version 4 and keeps its rows`, async () => {
      const options = optionsFor(tempDir());
      makeVersion4Store(options.path, options.key, SCENARIO, LIST, sql);
      const before = dumpStore(options.path);
      expect(before.filter((row) => row.startsWith("sent_alerts: "))).toHaveLength(1);
      expectError(await openStore(options), { kind: "open-failed" });
      expect(userVersion(options.path)).toBe(4);
      expect(dumpStore(options.path)).toEqual(before);
    });
  }

  it("a version-3 store that already holds a table sent_alerts gives open-failed and keeps migration 4 (version 4)", async () => {
    const options = optionsFor(tempDir());
    const inTheWay = "CREATE TABLE sent_alerts (x TEXT);";
    makeVersion3Store(options.path, options.key, SCENARIO, LIST, inTheWay);
    const before = dumpStore(options.path);
    expectError(await openStore(options), { kind: "open-failed" });
    expect(userVersion(options.path)).toBe(4);
    // It stops before migrations 6 and 7, so there is no table loan_balances (T128) or investment_entries (T137).
    expect(tableNames(options.path)).toEqual(
      ALL_TABLES.filter((t) => t !== "loan_balances" && t !== "investment_entries"),
    );
    expect(dumpStore(options.path)).toEqual(before);
  });

  it("a version-4 store opened with another key gives wrong-key, and its file bytes are unchanged", async () => {
    const options = optionsFor(tempDir());
    makeVersion4Store(options.path, options.key, SCENARIO, LIST);
    const sha = fileSha(options.path);
    expectError(await openStore({ ...options, key: keyK2() }), { kind: "wrong-key" });
    expect(fileSha(options.path)).toBe(sha);
    expect(userVersion(options.path)).toBe(4);
  });
});
