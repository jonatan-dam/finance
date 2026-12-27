// T115 backup: a store that is in use (src/store/SPEC.md § Backup › step 4, The store stays as it is; § Acceptance
// criteria › Backup BU9). Other connections are of this process, or of a child process that the test starts, so that
// the file locks between two processes are the real ones. A test does not read the store file itself while a
// connection of this process holds a lock: closing the file would drop that lock. Console is spied in every test.
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docA,
  docB,
  expectNoLeak,
  fileSha,
  freshStore,
  ID,
  installGuards,
  okOf,
  openOk,
  optionsFor,
  rawDb,
  rawRows,
  tempDir,
  withRaw,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  anotherProcessCanWrite,
  backupDirOf,
  backupOk,
  backupOptions,
  closedStore,
  copyMidTransaction,
  expectBackupError,
  expectNoBackup,
  fillStore,
  openBackup,
  whileAnotherProcessLocks,
  whileAnotherProcessWrites,
  withBackupDir,
  writeDatabase,
} from "../../tests/helpers/store-backup.js";
import { writeStoreBackup } from "./index.js";

installGuards();

/** Tests with a child process get a time limit of their own. */
const SLOW = 120_000;

/** An insert that a test leaves uncommitted, or rolls back. */
const INSERT = "INSERT INTO scenarios (id, revision, document) VALUES ('scn-open', 1, x'01')";

/** The ids of the scenarios in the backup at `path`. */
const idsIn = (path: string): string[] =>
  rawRows(writeDatabase(openBackup(path))).map((row) => row.id);

describe("BU9 a store that is open in the same process", () => {
  it("the call gives ok with the rows saved so far, and the store reads and writes afterwards", async () => {
    const { dir, store } = await freshStore();
    await fillStore(store);
    withBackupDir(dir);
    const { path } = await backupOk(backupOptions(dir));
    expect(idsIn(path)).toContain(ID);
    expect(okOf(await store.scenarios.get(ID)).document).toStrictEqual(docA());
    expect(okOf(await store.scenarios.update(ID, 1, docB())).revision).toBe(2);
    expect(okOf(await store.scenarios.get(ID)).document).toStrictEqual(docB());
  });

  it("an insert that is not committed is not in the copy, and can be committed afterwards", async () => {
    const { dir, storePath } = await closedStore();
    const db = rawDb(storePath);
    db.exec("BEGIN");
    db.exec(INSERT);
    const { path } = await backupOk(backupOptions(dir));
    db.exec("COMMIT");
    expect(idsIn(path)).toContain(ID);
    expect(idsIn(path)).not.toContain("scn-open");
    expect(rawRows(storePath).map((row) => row.id)).toContain("scn-open");
  });

  it(
    "a lock that this process holds on the store still keeps another process out after the call (the file is opened through SQLite only)",
    async () => {
      const { dir, storePath } = await closedStore();
      const db = rawDb(storePath);
      db.exec("BEGIN IMMEDIATE");
      expect(anotherProcessCanWrite(storePath)).toBe(false);
      await backupOk(backupOptions(dir));
      expect(anotherProcessCanWrite(storePath)).toBe(false);
      db.exec("ROLLBACK");
      expect(anotherProcessCanWrite(storePath)).toBe(true);
    },
    SLOW,
  );
});

describe("BU9 a store that is locked", () => {
  it("BEGIN EXCLUSIVE and busyTimeoutMs 0 give store-unreadable and no file; after the release ok", async () => {
    const { dir, storePath, backupDir } = await closedStore();
    const db = rawDb(storePath);
    db.exec("BEGIN EXCLUSIVE");
    const options = backupOptions(dir, { busyTimeoutMs: 0 });
    expectBackupError(await writeStoreBackup(options), "store-unreadable");
    db.exec("ROLLBACK");
    expect(existsSync(join(backupDir, "store-backup-20260310T040506Z.enc"))).toBe(false);
    openBackup((await backupOk(options)).path);
  });

  it(
    "the call waits for a lock of another process that ends within busyTimeoutMs, and the copy holds what that process committed",
    async () => {
      const { dir, storePath } = await closedStore();
      const { path } = await whileAnotherProcessLocks(storePath, "scn-late", () =>
        backupOk(backupOptions(dir, { busyTimeoutMs: 60_000 })),
      );
      expect(idsIn(path)).toContain("scn-late");
    },
    SLOW,
  );
});

describe("BU9 a store that another process writes to all the time", () => {
  /** The first and the last scenario by id; large rows between them keep them on different pages. */
  const PAIR = ["a-first", "z-last"] as const;

  /** The revision of the first of the two in the store now, read while the other process writes. */
  const revisionNow = (path: string): unknown =>
    withRaw(
      path,
      (db) => {
        db.exec("PRAGMA busy_timeout = 60000");
        return db.prepare("SELECT revision FROM scenarios WHERE id = ?").get(PAIR[0])?.revision;
      },
      true,
    );

  it(
    "ten calls in a row give ok, and in every copy both revisions are equal and the integrity check gives ok",
    async () => {
      const { dir, storePath } = await closedStore(async () => {
        // nothing: the rows are added below, as bytes that no one opens
      });
      withRaw(storePath, (db) => {
        const insert = db.prepare(
          "INSERT INTO scenarios (id, revision, document) VALUES (?, 1, zeroblob(3000))",
        );
        const between = Array.from({ length: 60 }, (_, i) => `m-${String(i).padStart(2, "0")}`);
        for (const id of [...PAIR, ...between]) insert.run(id);
      });

      const files = await whileAnotherProcessWrites(storePath, PAIR, async () => {
        const paths: string[] = [];
        for (let second = 0; second < 10; second += 1) {
          const now = new Date(Date.UTC(2026, 2, 10, 4, 5, second));
          paths.push((await backupOk(backupOptions(dir, { now, busyTimeoutMs: 60_000 }))).path);
          // The other process commits at least once more, so that the next copy is a later state.
          const seen = revisionNow(storePath);
          while (revisionNow(storePath) === seen)
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        return paths;
      });

      expect(new Set(files).size).toBe(10);
      const revisions = files.map((file) => {
        const copy = writeDatabase(openBackup(file));
        const check = withRaw(copy, (db) => db.prepare("PRAGMA integrity_check").all(), true);
        expect(check.map((row) => ({ ...row }))).toEqual([{ integrity_check: "ok" }]);
        const pair = rawRows(copy).filter((row) => PAIR.some((id) => id === row.id));
        expect(pair).toHaveLength(2);
        expect(new Set(pair.map((row) => row.revision)).size, "revisions of the pair").toBe(1);
        return pair[0]?.revision ?? 0;
      });
      // The other process did write between the calls: each copy is a later state than the one before.
      expect(revisions).toEqual([...new Set(revisions)].sort((a, b) => a - b));
    },
    SLOW,
  );
});

describe("BU9 a store with the journal of a transaction that was stopped in the middle", () => {
  it("gives store-unreadable and leaves both files as they are; after openStore has repaired the store it gives ok", async () => {
    const original = await closedStore();
    const dir = tempDir();
    mkdirSync(join(dir, "store"));
    mkdirSync(backupDirOf(dir));
    const path = join(dir, "store", "app.db");
    copyFileSync(original.storePath, path);
    const whole = fileSha(path);
    copyMidTransaction(original.storePath, path);
    // The transaction had written pages to the file, and its journal is there.
    expect(fileSha(path)).not.toBe(whole);
    expect(statSync(`${path}-journal`).size).toBeGreaterThan(0);

    await expectNoBackup(dir, backupOptions(dir), "store-unreadable");

    const store = await openOk(optionsFor(dir));
    expect(okOf(await store.scenarios.get(ID)).document).toStrictEqual(docA());
    store.close();
    const result = await writeStoreBackup(backupOptions(dir));
    expectNoLeak(result);
    expect(idsIn(join(backupDirOf(dir), okOf(result).fileName))).toContain(ID);
  });
});
