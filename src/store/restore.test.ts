// T116 restore: the restored store (src/store/SPEC.md § Restore; § Acceptance criteria › Restore RS2, RS3, RS4 and RS12;
// § Synthetic examples › Restore RE1–RE17). Console is spied in every test (RS12).
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  distinctiveKey,
  docA,
  docB,
  fileSha,
  ID,
  installGuards,
  IS_WINDOWS,
  keyK,
  keyK2,
  modeOf,
  okOf,
  openOk,
  optionsFor,
  storePath,
  tempDir,
  userVersion,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backupDirOf,
  backupOk,
  backupOptions,
  closedStore,
  describeDatabase,
  namesIn,
  openBackup,
  readEverything,
  tree,
  U1_NAME,
  withBackupDir,
} from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backedUpStore,
  changedCopy,
  expectNothingRestored,
  expectRestoreError,
  expectRestoreRefused,
  flipped,
  newStorePath,
  OLD_SCENARIO,
  OLDER_STORES,
  restoreOk,
  restoreOptions,
  sealedByTest,
  withBackup,
} from "../../tests/helpers/store-restore.js";
import { restoreStoreBackup } from "./index.js";

installGuards();

describe("RS2 a call that gives ok makes exactly one new file, and nothing else changes", () => {
  it("gives the size of the new file, which is byte-identical to the database in the backup", async () => {
    const setup = await backedUpStore();
    const path = newStorePath(setup.dir);
    const result = await restoreStoreBackup(restoreOptions(setup));
    expect(result).toStrictEqual({ ok: true, value: { bytes: setup.size } });
    const file = lstatSync(path);
    expect(file.isFile()).toBe(true);
    expect(file.size).toBe(setup.size);
    expect(readFileSync(path).equals(openBackup(setup.backupPath))).toBe(true);
  });

  it.skipIf(IS_WINDOWS)("the new file has mode 0o600 and one name only", async () => {
    const setup = await backedUpStore();
    await restoreOk(restoreOptions(setup));
    expect(modeOf(newStorePath(setup.dir))).toBe(0o600);
    expect(statSync(newStorePath(setup.dir)).nlink).toBe(1);
  });

  it("other files, the mode of the directory, the original store and the directory of the backup are unchanged", async () => {
    const setup = await backedUpStore();
    const { dir, target } = setup;
    writeFileSync(join(target, "other.db"), "synthetic other store", { mode: 0o640 });
    writeFileSync(join(target, "other.db-journal"), "synthetic journal of another store");
    writeFileSync(join(target, ".store-restore-0123456789abcdef.tmp"), "synthetic left-over");
    mkdirSync(join(target, "folder"));
    writeFileSync(join(target, "folder", "note.txt"), "synthetic note");
    chmodSync(target, 0o750);
    const before = tree(dir);
    await restoreOk(restoreOptions(setup));
    const isNew = (line: string) => line.startsWith("restored/one.db file ");
    const after = tree(dir);
    expect(after.filter(isNew)).toHaveLength(1);
    expect(after.filter((line) => !isNew(line))).toEqual(before);
  });

  it("keys that are views of a larger array work with those 32 bytes", async () => {
    const storeKey = distinctiveKey();
    const backupKey = distinctiveKey().reverse();
    const { dir, size } = await closedStore(undefined, storeKey);
    mkdirSync(join(dir, "restored"));
    const { path } = await backupOk(backupOptions(dir, { storeKey, backupKey }));
    const large = Buffer.concat([Buffer.alloc(5, 1), storeKey, backupKey, Buffer.alloc(3, 2)]);
    const keys = { storeKey: large.subarray(5, 37), backupKey: large.subarray(37, 69) };
    expect(await restoreOk(restoreOptions({ dir, backupPath: path }, keys))).toEqual({
      bytes: size,
    });
  });

  it("a store with a document that does not open is restored as it is (What is restored)", async () => {
    const setup = await backedUpStore();
    const content = changedCopy(setup.storePath, "UPDATE scenarios SET document = x'0102'");
    const backupPath = join(setup.dir, "changed.enc");
    writeFileSync(backupPath, sealedByTest(content));
    await restoreOk(restoreOptions(setup, { backupPath }));
    expect(readFileSync(newStorePath(setup.dir)).equals(content)).toBe(true);
  });
});

describe("RS3 the restored store works, and the original stays as it is", () => {
  it("every repository reads the same as the original, and a new scenario is there after closing and reopening", async () => {
    const setup = await backedUpStore();
    const { dir, storePath: originalPath } = setup;
    const sha = fileSha(originalPath);
    const original = await openOk(optionsFor(dir));
    const reads = await readEverything(original);
    original.close();
    expect(reads.scenarios).toHaveLength(2);

    await restoreOk(restoreOptions(setup));
    const options = { ...optionsFor(dir), path: newStorePath(dir) };
    const restored = await openOk(options);
    expect(await readEverything(restored)).toStrictEqual(reads);
    okOf(await restored.scenarios.create("scn-new", docB()));
    restored.close();

    const reopened = await openOk(options);
    expect(okOf(await reopened.scenarios.get("scn-new"))).toStrictEqual({
      id: "scn-new",
      revision: 1,
      document: docB(),
    });
    expect(okOf(await reopened.scenarios.list())).toHaveLength(3);
    reopened.close();
    expect(fileSha(originalPath)).toBe(sha);
  });
});

describe("RS4 a store of an older schema version is restored as it is, and openStore migrates it", () => {
  for (const [version, make] of OLDER_STORES) {
    it(`version ${String(version)}: the new file has its version, tables and rows; openStore then gives version 7 with the same scenario`, async () => {
      const dir = tempDir();
      make(storePath(dir));
      const setup = await withBackup(withBackupDir(dir));
      await restoreOk(restoreOptions(setup));
      const path = newStorePath(dir);
      const original = describeDatabase(setup.storePath);
      expect(original.version).toBe(version);
      expect(describeDatabase(path)).toEqual(original);

      const store = await openOk({ ...optionsFor(dir), path });
      expect(okOf(await store.scenarios.list())).toHaveLength(1);
      expect(okOf(await store.scenarios.get(ID))).toStrictEqual({ ...OLD_SCENARIO, revision: 1 });
      store.close();
      expect(userVersion(path)).toBe(7);
    });
  }
});

describe("RS12 Synthetic examples › Restore, RE1–RE17 in order", () => {
  it("every row gives the SPEC's result", async () => {
    const setup = await backedUpStore((store) => store.scenarios.create(ID, docA()));
    const { dir: D, storePath: P, target, backupPath: F, size: N } = setup;
    const B = backupDirOf(D);
    expect(F).toBe(join(B, U1_NAME));
    const Q1 = join(target, "one.db");
    const Q2 = join(target, "two.db");
    const Q3 = join(target, "three.db");
    const R = (over: Parameters<typeof restoreOptions>[1] = {}) =>
      restoreOptions(setup, { storePath: Q1, ...over });
    const R3 = (over: Parameters<typeof restoreOptions>[1] = {}) => R({ storePath: Q3, ...over });
    /** A new file in D, for the rows with a changed backup. */
    const file = (name: string, content: string | Uint8Array): string => {
      writeFileSync(join(D, name), content);
      return join(D, name);
    };

    // RE1
    expect(await restoreStoreBackup(R())).toStrictEqual({ ok: true, value: { bytes: N } });
    expect(namesIn(target)).toEqual(["one.db"]);
    if (!IS_WINDOWS) expect(modeOf(Q1)).toBe(0o600);
    // RE2
    const store = await openOk({ ...optionsFor(D), path: Q1 });
    expect(okOf(await store.scenarios.get(ID))).toStrictEqual({
      id: ID,
      revision: 1,
      document: docA(),
    });
    store.close();
    // RE3
    await expectNothingRestored(D, R(), "already-exists");
    // RE4
    writeFileSync(`${Q2}-journal`, "");
    await expectNothingRestored(D, R({ storePath: Q2 }), "journal-exists");
    expect(namesIn(target)).toEqual(["one.db", "two.db-journal"]);
    // RE5
    await expectNothingRestored(D, R3({ backupKey: keyK2() }), "backup-not-opened");
    // RE6
    const sameKey = { backupKey: new Uint8Array(32).fill(7) };
    await expectNothingRestored(D, R3(sameKey), "same-key");
    // RE7
    await expectNothingRestored(D, R3({ storeKey: keyK2() }), "wrong-store-key");
    // RE8
    await expectNothingRestored(D, R3({ backupPath: join(B, "none.enc") }), "backup-missing");
    // RE9
    const cut = file("cut.enc", readFileSync(F).subarray(0, -1));
    await expectNothingRestored(D, R3({ backupPath: cut }), "backup-not-opened");
    // RE10
    const newer = file("newer.enc", flipped(readFileSync(F), 15, 0x01 ^ 0x02));
    expect(readFileSync(newer)[15]).toBe(2);
    await expectNothingRestored(D, R3({ backupPath: newer }), {
      kind: "format-too-new",
      found: 2,
      supported: 1,
    });
    // RE11
    const text = file("text.enc", '{"_synthetic":true}');
    await expectNothingRestored(D, R3({ backupPath: text }), "not-a-backup");
    // RE12
    await expectNothingRestored(D, R3({ maxStoreBytes: N - 1 }), "backup-too-large");
    // RE13
    const notMounted = join(D, "not-mounted");
    expectRestoreError(
      await restoreStoreBackup(R({ storePath: join(notMounted, "app.db") })),
      "directory-missing",
    );
    expect(existsSync(notMounted)).toBe(false);
    // RE14
    await expectRestoreRefused(R({ storePath: "app.db" }), "storePath");
    // RE15
    await expectNothingRestored(D, R({ storePath: P }), "already-exists");
    // RE16
    const version8 = sealedByTest(changedCopy(P, "PRAGMA user_version = 8"));
    const later = file("version-8.enc", version8);
    await expectNothingRestored(D, R3({ backupPath: later }), {
      kind: "schema-too-new",
      found: 8,
      supported: 7,
    });
    expect(namesIn(target)).toEqual(["one.db", "two.db-journal"]);
    // RE17
    const third = R3({ storeKey: keyK() });
    expect(await restoreStoreBackup(third)).toStrictEqual({ ok: true, value: { bytes: N } });
    expect(namesIn(target)).toEqual(["one.db", "three.db", "two.db-journal"]);
  });
});
