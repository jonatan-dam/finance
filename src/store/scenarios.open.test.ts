// T015 scenarios: openStore, the schema version and the key check (src/store/SPEC.md § Acceptance
// criteria › Scenarios, Schema and Encryption (T015) › Open, schema and encryption S9–S14, S18;
// § Schema; § Scenarios › Rules › Open; § Synthetic examples › Scenarios rows 1, 12, 13). S9 and S12
// as amended in T065 (IM2): the schema version is now 3, with the tables of migrations 1 to 3. Database
// files are prepared and inspected through a raw node:sqlite connection of the test. Every returned
// error is checked for exact fields and synthetic markers (S37); console is spied (S38).
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ALL_TABLES } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docA,
  docB,
  errOf,
  expectError,
  fileSha,
  freshStore,
  ID,
  IS_WINDOWS,
  installGuards,
  keyK,
  keyK2,
  modeOf,
  okOf,
  openErr,
  openOk,
  optionsFor,
  snapshot,
  storePath,
  tableNames,
  tempDir,
  userVersion,
  withRaw,
} from "../../tests/helpers/scenarios.js";
import { openStore } from "./index.js";

installGuards();

/** The version-1 schema of SPEC § Schema, without the key-check row. */
const SCHEMA_V1 = `
  CREATE TABLE store_meta (name TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID;
  CREATE TABLE scenarios (
    id TEXT PRIMARY KEY,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    document BLOB NOT NULL
  ) WITHOUT ROWID;
`;

/** A database file at `path` prepared by the test with raw SQL (parent directory created). */
function rawDatabase(path: string, sql: string): void {
  mkdirSync(dirname(path), { recursive: true });
  withRaw(path, (db) => {
    db.exec(sql);
  });
}

describe("S9 (amended in T065) a new store: directory 0o700, file 0o600, user_version 3, tables and key check", () => {
  it.skipIf(IS_WINDOWS)(
    "creates the missing directory and file with the SPEC modes (example 1)",
    async () => {
      const dir = tempDir();
      const path = storePath(dir);
      await openOk(optionsFor(dir));
      expect(modeOf(dirname(path))).toBe(0o700);
      expect(modeOf(path)).toBe(0o600);
    },
  );

  it("user_version is 3; exactly the tables of migrations 1, 2 and 3; the key-check row exists", async () => {
    const { path, store } = await freshStore();
    store.close();
    expect(userVersion(path)).toBe(3);
    expect(tableNames(path)).toEqual(ALL_TABLES);
    const names = withRaw(
      path,
      (db) =>
        db
          .prepare("SELECT name FROM store_meta ORDER BY name")
          .all()
          .map((r) => r.name as string),
      true,
    );
    expect(names).toEqual(["key-check"]);
  });

  it("creates missing parent directories recursively (user_version 3)", async () => {
    const dir = tempDir();
    const path = join(dir, "a", "b", "app.db");
    const store = await openOk(optionsFor(dir, { path }));
    store.close();
    expect(userVersion(path)).toBe(3);
  });
});

describe("S10 existing directory and file modes are kept", () => {
  it.skipIf(IS_WINDOWS)(
    "an existing directory with mode 0o750 keeps it; the new file gets 0o600",
    async () => {
      const dir = tempDir();
      const path = storePath(dir);
      mkdirSync(dirname(path));
      chmodSync(dirname(path), 0o750);
      await openOk(optionsFor(dir));
      expect(modeOf(dirname(path))).toBe(0o750);
      expect(modeOf(path)).toBe(0o600);
    },
  );

  it.skipIf(IS_WINDOWS)(
    "an existing store file with mode 0o640 (directory 0o750) keeps both modes",
    async () => {
      const { dir, path, store } = await freshStore();
      store.close();
      chmodSync(path, 0o640);
      chmodSync(dirname(path), 0o750);
      const again = await openOk(optionsFor(dir));
      expect(modeOf(path)).toBe(0o640);
      expect(modeOf(dirname(path))).toBe(0o750);
      again.close();
      expect(modeOf(path)).toBe(0o640);
    },
  );
});

describe("S11 reopen: the same key gives the earlier scenarios, another key gives wrong-key", () => {
  it("close and reopen with the same key: ok, and the earlier scenarios are there", async () => {
    const { dir, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    okOf(await store.scenarios.create("scn-0000000000000002", docB()));
    store.close();
    const again = await openOk(optionsFor(dir));
    expect(okOf(await again.scenarios.list())).toEqual([
      { id: ID, revision: 1, document: docA() },
      { id: "scn-0000000000000002", revision: 1, document: docB() },
    ]);
  });

  it("reopen with another 32-byte key K2: wrong-key, and the directory is unchanged (example 12)", async () => {
    const { dir, path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    store.close();
    const before = snapshot(dirname(path));
    const r = await openStore(optionsFor(dir, { key: keyK2() }));
    expectError(r, { kind: "wrong-key" });
    expect(snapshot(dirname(path))).toEqual(before);
  });

  it("after a wrong-key attempt, the right key still opens the store", async () => {
    const { dir, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    store.close();
    errOf(await openStore(optionsFor(dir, { key: keyK2() })));
    const again = await openOk(optionsFor(dir));
    expect(okOf(await again.scenarios.get(ID)).document).toEqual(docA());
  });
});

describe("S12 (amended in T065) a newer schema is refused: schema-too-new, nothing written", () => {
  it("a store whose user_version the test set to 4 (example 13, amended in T065)", async () => {
    const { dir, path, store } = await freshStore();
    store.close();
    withRaw(path, (db) => {
      db.exec("PRAGMA user_version = 4");
    });
    const sha = fileSha(path);
    const r = await openStore(optionsFor(dir));
    expectError(r, { kind: "schema-too-new", found: 4, supported: 3 });
    expect(fileSha(path)).toBe(sha);
    expect(userVersion(path)).toBe(4);
  });

  it("a raw database with user_version 4 and an unrelated table (amended in T065)", async () => {
    const dir = tempDir();
    const path = storePath(dir);
    rawDatabase(path, "CREATE TABLE future_table (x BLOB); PRAGMA user_version = 4;");
    const sha = fileSha(path);
    expect(await openErr(optionsFor(dir))).toStrictEqual({
      kind: "schema-too-new",
      found: 4,
      supported: 3,
    });
    expect(fileSha(path)).toBe(sha);
  });
});

describe("S13 corrupt: unknown tables at version 0, missing key check at version 1", () => {
  it("user_version 0 with any table: corrupt unknown-tables; the file is unchanged", async () => {
    const dir = tempDir();
    const path = storePath(dir);
    rawDatabase(path, "CREATE TABLE other_data (x TEXT);");
    const sha = fileSha(path);
    const r = await openStore(optionsFor(dir));
    expectError(r, { kind: "corrupt", reason: "unknown-tables" });
    expect(fileSha(path)).toBe(sha);
    expect(userVersion(path)).toBe(0);
    expect(tableNames(path)).toEqual(["other_data"]);
  });

  it("user_version 0 holding only a table named like store's own: still unknown-tables", async () => {
    const dir = tempDir();
    const path = storePath(dir);
    rawDatabase(path, SCHEMA_V1);
    const sha = fileSha(path);
    expectError(await openStore(optionsFor(dir)), { kind: "corrupt", reason: "unknown-tables" });
    expect(fileSha(path)).toBe(sha);
  });

  it("a version-1 database built by the test without the key-check row: missing-key-check", async () => {
    const dir = tempDir();
    const path = storePath(dir);
    rawDatabase(path, `${SCHEMA_V1} PRAGMA user_version = 1;`);
    const sha = fileSha(path);
    const r = await openStore(optionsFor(dir));
    expectError(r, { kind: "corrupt", reason: "missing-key-check" });
    expect(fileSha(path)).toBe(sha);
  });

  it("a store whose key-check row the test deleted: missing-key-check; the file is unchanged", async () => {
    const { dir, path, store } = await freshStore();
    okOf(await store.scenarios.create(ID, docA()));
    store.close();
    withRaw(path, (db) => {
      db.exec("DELETE FROM store_meta WHERE name = 'key-check'");
    });
    const sha = fileSha(path);
    expectError(await openStore(optionsFor(dir)), { kind: "corrupt", reason: "missing-key-check" });
    expect(fileSha(path)).toBe(sha);
  });
});

describe("S14 open-failed: not a database, a directory at the path, a file as parent", () => {
  it("a file of synthetic non-SQLite bytes", async () => {
    const dir = tempDir();
    const path = storePath(dir);
    mkdirSync(dirname(path));
    writeFileSync(path, "synthetic bytes, not an SQLite database\n".repeat(32));
    expectError(await openStore(optionsFor(dir)), { kind: "open-failed" });
  });

  it("a directory at the path", async () => {
    const dir = tempDir();
    const path = storePath(dir);
    mkdirSync(path, { recursive: true });
    expectError(await openStore(optionsFor(dir)), { kind: "open-failed" });
  });

  it("a parent path that is a file", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "store"), "synthetic file where the directory should be\n");
    expectError(await openStore(optionsFor(dir)), { kind: "open-failed" });
  });
});

describe("S18 the caller may zero its key buffer once openStore has resolved", () => {
  it("create and get still work; reopening with a fresh copy of the original key works", async () => {
    const dir = tempDir();
    const key = keyK();
    const store = await openOk(optionsFor(dir, { key }));
    key.fill(0);
    okOf(await store.scenarios.create(ID, docA()));
    expect(okOf(await store.scenarios.get(ID))).toEqual({ id: ID, revision: 1, document: docA() });
    store.close();
    const again = await openOk(optionsFor(dir, { key: keyK() }));
    expect(okOf(await again.scenarios.get(ID)).document).toEqual(docA());
  });
});
