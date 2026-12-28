// T115 backup: the file and what it holds (src/store/SPEC.md § Backup › File format, File name; § Acceptance
// criteria › Backup BU2, BU3, BU4, BU8 and BU12; § Synthetic examples › Backup U1–U12). The test opens each backup
// itself, by the format of the SPEC. Console is spied in every test (BU11).
import { existsSync, lstatSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makeVersion3Store } from "../../tests/helpers/consents.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makeVersion2Store } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makeVersion1Store } from "../../tests/helpers/pushed-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  distinctiveKey,
  docA,
  fileSha,
  ID,
  IS_WINDOWS,
  installGuards,
  keyK,
  keyK2,
  MARKERS,
  modeOf,
  okOf,
  openOk,
  optionsFor,
  storePath,
  tempDir,
  withRaw,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makeVersion4Store } from "../../tests/helpers/sent-alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backupOk,
  backupOptions,
  closedStore,
  decryptBackup,
  describeDatabase,
  expectBackupError,
  expectRefused,
  ID_MARKERS,
  keyKB,
  namesIn,
  openBackup,
  OVERHEAD,
  partsOf,
  readEverything,
  tree,
  U1_NAME,
  U1_NOW,
  withBackupDir,
  writeDatabase,
} from "../../tests/helpers/store-backup.js";
import { writeStoreBackup } from "./index.js";

installGuards();

describe("BU2 a call that gives ok writes exactly one new file, and nothing else changes", () => {
  it("gives the file name of U1 and the size of the file, which is the only one in backupDir", async () => {
    const { dir, backupDir, size } = await closedStore();
    const result = await writeStoreBackup(backupOptions(dir));
    expect(result).toStrictEqual({
      ok: true,
      value: { fileName: U1_NAME, bytes: size + OVERHEAD },
    });
    expect(namesIn(backupDir)).toEqual([U1_NAME]);
    const file = lstatSync(join(backupDir, U1_NAME));
    expect(file.isFile()).toBe(true);
    expect(file.size).toBe(size + OVERHEAD);
  });

  it.skipIf(IS_WINDOWS)("the new file has mode 0o600", async () => {
    const { dir } = await closedStore();
    expect(modeOf((await backupOk(backupOptions(dir))).path)).toBe(0o600);
  });

  it("other files in backupDir, also an earlier backup, and the mode of the directory are unchanged", async () => {
    const { dir, backupDir } = await closedStore();
    writeFileSync(join(backupDir, "store-backup-20260310T040505Z.enc"), "synthetic earlier backup");
    writeFileSync(join(backupDir, ".store-backup-20260310T040505Z.tmp"), "synthetic left-over");
    mkdirSync(join(backupDir, "folder"));
    writeFileSync(join(backupDir, "folder", "note.txt"), "synthetic note", { mode: 0o640 });
    const before = tree(backupDir);
    await backupOk(backupOptions(dir));
    const isNew = (line: string) => line.startsWith(`${U1_NAME} file `);
    const after = tree(backupDir);
    expect(after.filter(isNew)).toHaveLength(1);
    expect(after.filter((line) => !isNew(line))).toEqual(before);
  });

  it("the directory of the store and the modification time of the store file are unchanged", async () => {
    const { dir, storePath: path } = await closedStore();
    const old = new Date("2026-01-02T03:04:05.000Z");
    utimesSync(path, old, old);
    const before = tree(join(dir, "store"));
    await backupOk(backupOptions(dir));
    expect(tree(join(dir, "store"))).toEqual(before);
    expect(lstatSync(path).mtimeMs).toBe(old.getTime());
  });
});

describe("BU3 the backup opens in the test, and it is the whole store", () => {
  it("has the user_version, the tables and every row of the store, and is 44 bytes larger than it", async () => {
    const { dir, storePath: path, size } = await closedStore();
    const { path: file, bytes } = await backupOk(backupOptions(dir));
    const database = openBackup(file);
    expect(database.length).toBe(size);
    expect(bytes).toBe(database.length + 44);
    const original = describeDatabase(path);
    expect(original.version).toBe(5);
    // One row at least in every table, so that the comparison covers each.
    const filled = new Set(original.rows.map((row) => row.slice(0, row.indexOf(":"))));
    expect(filled.size).toBe(original.schema.filter((s) => s.type === "table").length);
    expect(describeDatabase(writeDatabase(database))).toEqual(original);
  });

  it("written to a new path, it opens with openStore and the store key, and every repository reads the same", async () => {
    const { dir } = await closedStore();
    const { path: file } = await backupOk(backupOptions(dir));
    const restored = await openOk({ ...optionsFor(dir), path: writeDatabase(openBackup(file)) });
    const original = await openOk(optionsFor(dir));
    const reads = await readEverything(original);
    expect(reads.scenarios).toHaveLength(2);
    expect(await readEverything(restored)).toStrictEqual(reads);
  });

  it("two backups of one unchanged store have different nonces and ciphertexts", async () => {
    const { dir } = await closedStore();
    const first = readFileSync((await backupOk(backupOptions(dir))).path);
    const later = new Date("2026-03-10T04:05:07.000Z");
    const second = readFileSync((await backupOk(backupOptions(dir, { now: later }))).path);
    expect(second.length).toBe(first.length);
    const { nonce, ciphertext } = partsOf(first.length);
    for (const part of [nonce, ciphertext])
      expect(second.subarray(...part).equals(first.subarray(...part))).toBe(false);
    expect(decryptBackup(second, keyKB())).toEqual(decryptBackup(first, keyKB()));
  });

  it("keys that are views of a larger array give a backup that opens with those 32 bytes", async () => {
    const storeKey = distinctiveKey();
    const { dir } = await closedStore(undefined, storeKey);
    const backupKey = distinctiveKey().reverse();
    const large = Buffer.concat([Buffer.alloc(5, 1), storeKey, backupKey, Buffer.alloc(3, 2)]);
    const { path } = await backupOk(
      backupOptions(dir, { storeKey: large.subarray(5, 37), backupKey: large.subarray(37, 69) }),
    );
    expect(openBackup(path, backupKey).length).toBeGreaterThan(0);
  });

  it("a store with a document that does not open is copied without an error, as it is (What a backup also holds)", async () => {
    const { dir, storePath: path } = await closedStore();
    withRaw(path, (db) => {
      db.exec("UPDATE scenarios SET document = x'0102'");
    });
    const { path: file } = await backupOk(backupOptions(dir));
    expect(describeDatabase(writeDatabase(openBackup(file)))).toEqual(describeDatabase(path));
  });
});

describe("BU4 the backup shows nothing, and opens only whole and with the backup key", () => {
  const storeKey = distinctiveKey();
  const backupKey = distinctiveKey().reverse();
  const setup = async () => {
    const { dir } = await closedStore(undefined, storeKey);
    const { path } = await backupOk(backupOptions(dir, { storeKey, backupKey }));
    return { file: readFileSync(path), database: openBackup(path, backupKey) };
  };

  it("the file holds no marker of an id or a document and neither key; the opened database holds the ids only", async () => {
    const { file, database } = await setup();
    for (const [what, marker] of Object.entries({ ...ID_MARKERS, document: MARKERS.document })) {
      expect(file.includes(marker, 0, "utf8"), `${what} marker in the file`).toBe(false);
      expect(database.includes(marker, 0, "utf8"), `${what} marker in the database`).toBe(
        what !== "document",
      );
    }
    for (const key of [storeKey, backupKey]) {
      expect(file.includes(key)).toBe(false);
      expect(database.includes(key)).toBe(false);
    }
  });

  it("the file does not open with the store key", async () => {
    const { file } = await setup();
    expect(decryptBackup(file, backupKey)).not.toBeNull();
    expect(decryptBackup(file, storeKey)).toBeNull();
  });

  it("the file does not open with a flipped byte in any part, or without its last byte", async () => {
    const { file } = await setup();
    expect(decryptBackup(file, backupKey)).not.toBeNull();
    for (const [part, [from, to]] of Object.entries(partsOf(file.length)))
      for (const at of [from, to - 1]) {
        const changed = Buffer.from(file);
        changed.writeUInt8(changed.readUInt8(at) ^ 0x01, at);
        expect(decryptBackup(changed, backupKey), `${part}, byte ${String(at)}`).toBeNull();
      }
    expect(decryptBackup(file.subarray(0, -1), backupKey)).toBeNull();
  });
});

describe("BU8 an older store is copied as it is, without a migration", () => {
  const SCENARIO = { id: ID, document: docA() };
  const LIST = { accountId: "acc-001", actualAccountId: "act-001", ids: ["r1", "r2"] };
  const makers: readonly [number, (path: string) => void][] = [
    [
      1,
      (path) => {
        makeVersion1Store(path, keyK(), SCENARIO);
      },
    ],
    [
      2,
      (path) => {
        makeVersion2Store(path, keyK(), SCENARIO, LIST);
      },
    ],
    [
      3,
      (path) => {
        makeVersion3Store(path, keyK(), SCENARIO, LIST);
      },
    ],
    [
      4,
      (path) => {
        makeVersion4Store(path, keyK(), SCENARIO, LIST);
      },
    ],
  ];
  for (const [version, make] of makers) {
    it(`a version-${String(version)} store gives ok; the copy has its version, tables and rows, and the store file is byte-identical`, async () => {
      const dir = tempDir();
      make(storePath(dir));
      const { storePath: path } = withBackupDir(dir);
      const before = tree(join(dir, "store"));
      const { path: file } = await backupOk(backupOptions(dir));
      expect(tree(join(dir, "store"))).toEqual(before);
      const original = describeDatabase(path);
      expect(original.version).toBe(version);
      expect(describeDatabase(writeDatabase(openBackup(file)))).toEqual(original);
    });
  }
});

describe("BU12 Synthetic examples › Backup, U1–U12 in order", () => {
  it("every row gives the SPEC's result", async () => {
    const D = await closedStore((store) => store.scenarios.create(ID, docA()));
    const { dir, storePath: P, backupDir: B, size: N } = D;
    const U = (over: Parameters<typeof backupOptions>[1] = {}) => backupOptions(dir, over);
    const SECOND = "store-backup-20260310T040507Z.enc";
    const file = join(B, U1_NAME);

    // U1
    expect(await writeStoreBackup(U())).toStrictEqual({
      ok: true,
      value: { fileName: "store-backup-20260310T040506Z.enc", bytes: N + 44 },
    });
    expect(namesIn(B)).toEqual([U1_NAME]);
    // U2
    expect(readFileSync(file).subarray(0, 16).toString("hex")).toBe(
      "66696e616e63652d6261636b75700001",
    );
    // U3
    const restored = await openOk({ ...optionsFor(dir), path: writeDatabase(openBackup(file)) });
    expect(okOf(await restored.scenarios.get(ID))).toStrictEqual({
      id: ID,
      revision: 1,
      document: docA(),
    });
    // U4
    const sha = fileSha(file);
    expectBackupError(await writeStoreBackup(U()), "already-exists");
    expect(fileSha(file)).toBe(sha);
    expect(namesIn(B)).toEqual([U1_NAME]);
    // U5
    const { fileName } = await backupOk(U({ now: new Date("2026-03-10T04:05:07.000Z") }));
    expect(fileName).toBe(SECOND);
    expect(namesIn(B)).toEqual([U1_NAME, SECOND]);
    // U6
    const sameKey = { backupKey: new Uint8Array(32).fill(7) };
    expectBackupError(await writeStoreBackup(U(sameKey)), "same-key");
    // U7
    expectBackupError(await writeStoreBackup(U({ storeKey: keyK2() })), "wrong-key");
    // U8
    const notMounted = join(dir, "not-mounted");
    expectBackupError(await writeStoreBackup(U({ backupDir: notMounted })), "directory-missing");
    expect(existsSync(notMounted)).toBe(false);
    // U9
    const other = join(dir, "store", "other.db");
    expectBackupError(await writeStoreBackup(U({ storePath: other })), "store-missing");
    expect(existsSync(other)).toBe(false);
    // U10
    const tooSmall = { now: new Date(U1_NOW), maxStoreBytes: N - 1 };
    expectBackupError(await writeStoreBackup(U(tooSmall)), "store-too-large");
    // U11
    await expectRefused(U({ backupDir: "backups" }), "backupDir");
    // U12
    withRaw(P, (db) => {
      db.exec("PRAGMA user_version = 6");
    });
    const third = { now: new Date("2026-03-10T04:05:08.000Z") };
    expectBackupError(await writeStoreBackup(U(third)), {
      kind: "schema-too-new",
      found: 6,
      supported: 5,
    });
    expect(namesIn(B)).toEqual([U1_NAME, SECOND]);
  });
});
