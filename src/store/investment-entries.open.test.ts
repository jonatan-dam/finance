// T137 investment entries: exports and migration 7 (src/store/SPEC.md § Investment entries › Schema; § Scenarios ›
// Rules › Open; § Acceptance criteria › Investment entries IS1 and IS2). The test makes stores of versions 1 to 6
// itself, with raw SQL and blobs sealed by § Encryption. Console is spied in every test.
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
import {
  BALANCE_LOAN,
  balanceDocument,
  investmentRows,
  makeVersion6Store,
  MIGRATION_7_SQL,
} from "../../tests/helpers/investment-entries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ALERT_KEYS, makeVersion5Store } from "../../tests/helpers/loan-balances.js";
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
  CONSENT_BANK,
  consentDocument,
  makeVersion4Store,
} from "../../tests/helpers/sent-alerts.js";
import type { MoneyResult } from "../core/index.js";
import type { InvestmentEntryRepository, RepositoryError, Store } from "./index.js";
import { openStore } from "./index.js";

installGuards();

const SCENARIO = { id: ID, document: docA() };
const LIST = { accountId: IMPORT_ACCOUNT, actualAccountId: "act-001", ids: ["r1", "r2"] };
const ENTRY = { _synthetic: true, kind: "value", day: "2030-01-31", value: 110_000 };
const ADDED = { ok: true, value: null };

describe("IS1 index.ts exports InvestmentEntryRepository, and an open store has investmentEntries", () => {
  it("the type is that of the SPEC, and investmentEntries is a required field of Store (type checker)", () => {
    type Reply<T> = Promise<MoneyResult<T, RepositoryError>>;
    expectTypeOf<InvestmentEntryRepository>().toEqualTypeOf<{
      list(): Reply<readonly unknown[]>;
      add(documents: readonly unknown[]): Reply<null>;
    }>();
    expectTypeOf<Store["investmentEntries"]>().toEqualTypeOf<InvestmentEntryRepository>();
  });

  it("an open store has investmentEntries with exactly the functions list and add", async () => {
    const { store } = await freshStore();
    expect(Object.keys(store.investmentEntries).sort()).toEqual(["add", "list"]);
    for (const f of Object.values(store.investmentEntries)) expect(typeof f).toBe("function");
  });

  it("adding entries changes no row of another table, and the writes of the others change no row of investment_entries", async () => {
    const { path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    okOf(await listsOf(store).save(LIST.accountId, LIST.actualAccountId, LIST.ids));
    okOf(await store.imports.commit(IMPORT_ACCOUNT, 0, oneOfEach()));
    okOf(await store.consents.save(CONSENT_BANK, 0, consentDocument()));
    okOf(await store.sentAlerts.save(0, ALERT_KEYS));
    okOf(await store.loanBalances.add(BALANCE_LOAN, balanceDocument()));
    const others = () => dumpStore(path).filter((row) => !row.startsWith("investment_entries: "));
    const before = others();
    expect(await store.investmentEntries.add([ENTRY, null])).toStrictEqual(ADDED);
    expect(others()).toEqual(before);

    const rows = investmentRows(path);
    expect(rows).toHaveLength(2);
    okOf(await store.scenarios.update(ID, 1, docB()));
    okOf(await store.scenarios.remove(ID, 2));
    okOf(await listsOf(store).save(LIST.accountId, LIST.actualAccountId, []));
    okOf(await store.imports.commit(IMPORT_ACCOUNT, 1, { state: { _synthetic: true, n: 2 } }));
    okOf(await store.consents.save(CONSENT_BANK, 1, null));
    okOf(await store.sentAlerts.save(1, []));
    okOf(await store.loanBalances.add(BALANCE_LOAN, balanceDocument()));
    expect(others()).not.toEqual(before);
    expect(investmentRows(path)).toEqual(rows);
    expect(okOf(await store.investmentEntries.list())).toStrictEqual([ENTRY, null]);
    expect(okOf(await store.loanBalances.list(BALANCE_LOAN))).toHaveLength(2);
  });
});

describe("IS2 migration 7: user_version 7 and the table investment_entries", () => {
  it("a new store has user_version 7 and exactly the tables of migrations 1 to 7, with no entry", async () => {
    const { path, store } = await freshStore();
    store.close();
    expect(userVersion(path)).toBe(7);
    expect(tableNames(path)).toEqual(ALL_TABLES);
    expect(ALL_TABLES).toContain("investment_entries");
    expect(investmentRows(path)).toEqual([]);
  });

  it("investment_entries has the columns and the key of the SPEC", async () => {
    const { path, store } = await freshStore();
    store.close();
    const columns = withRaw(path, (db) =>
      db
        .prepare(
          `SELECT name, type, "notnull" AS required, pk FROM pragma_table_info('investment_entries')`,
        )
        .all()
        .map(({ name, type, required, pk }) => ({ name, type, required, pk })),
    );
    expect(columns).toEqual([
      { name: "number", type: "INTEGER", required: 1, pk: 1 },
      { name: "document", type: "BLOB", required: 1, pk: 0 },
    ]);
  });

  it("investment_entries refuses a number below 1, no number, and a second row with the same number, and takes 1 and 2", async () => {
    const { path, store } = await freshStore();
    store.close();
    withRaw(path, (db) => {
      const insert = db.prepare(
        "INSERT INTO investment_entries (number, document) VALUES (?, x'01')",
      );
      for (const number of [0, -1])
        expect(() => insert.run(number), `number ${String(number)}`).toThrow(/CHECK/);
      expect(() => insert.run(null)).toThrow(/NOT NULL/);
      expect(() => insert.run(1)).not.toThrow();
      expect(() => insert.run(1)).toThrow(/UNIQUE/);
      expect(() => insert.run(2)).not.toThrow();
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
    [
      5,
      "a scenario, a pushed list, import data, a consent and a list of sent alerts",
      (path, key) => {
        makeVersion5Store(path, key, SCENARIO, LIST);
      },
    ],
    [
      6,
      "a scenario, a pushed list, import data, a consent, a list of sent alerts and an entered loan balance",
      (path, key) => {
        makeVersion6Store(path, key, SCENARIO, LIST);
      },
    ],
  ];
  for (const [version, holds, make] of older) {
    it(`a version-${String(version)} store with ${holds} opens at user_version 7; no earlier row changes, and an entry can be added`, async () => {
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
      expect(okOf(await store.investmentEntries.list())).toStrictEqual([]);
      expect(await store.investmentEntries.add([ENTRY])).toStrictEqual(ADDED);
      expect(okOf(await store.investmentEntries.list())).toStrictEqual([ENTRY]);
    });
  }

  it("what a version-6 store holds reads back unchanged after the migration to version 7", async () => {
    const options = optionsFor(tempDir());
    makeVersion6Store(options.path, options.key, SCENARIO, LIST);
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
    expect(okOf(await store.sentAlerts.get())).toStrictEqual({ revision: 1, keys: ALERT_KEYS });
    expect(okOf(await store.loanBalances.list(BALANCE_LOAN))).toStrictEqual([balanceDocument()]);
  });

  it("user_version 8 gives schema-too-new, found 8, supported 7, and the file bytes are unchanged", async () => {
    const { dir, path, store } = await freshStore();
    okOf(await store.investmentEntries.add([ENTRY]));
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

  // The table that is in the way has other columns, or exactly those of migration 7; each holds a row.
  for (const [what, sql] of [
    [
      "another form",
      "CREATE TABLE investment_entries (x TEXT); INSERT INTO investment_entries VALUES ('synthetic');",
    ],
    [
      "the form of migration 7",
      `${MIGRATION_7_SQL} INSERT INTO investment_entries (number, document) VALUES (1, x'01');`,
    ],
  ] as const) {
    it(`a version-6 store that already holds a table investment_entries (${what}) gives open-failed, stays at version 6 and keeps its rows`, async () => {
      const options = optionsFor(tempDir());
      makeVersion6Store(options.path, options.key, SCENARIO, LIST, sql);
      const before = dumpStore(options.path);
      expect(before.filter((row) => row.startsWith("investment_entries: "))).toHaveLength(1);
      expectError(await openStore(options), { kind: "open-failed" });
      expect(userVersion(options.path)).toBe(6);
      expect(dumpStore(options.path)).toEqual(before);
    });
  }

  it("a version-6 store opened with another key gives wrong-key, and its file bytes are unchanged", async () => {
    const options = optionsFor(tempDir());
    makeVersion6Store(options.path, options.key, SCENARIO, LIST);
    const sha = fileSha(options.path);
    expectError(await openStore({ ...options, key: keyK2() }), { kind: "wrong-key" });
    expect(fileSha(options.path)).toBe(sha);
    expect(userVersion(options.path)).toBe(6);
  });
});
