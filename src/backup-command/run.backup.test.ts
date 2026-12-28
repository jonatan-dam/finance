// T119 backup command: a written backup, and a store that is in use or old (src/backup-command/SPEC.md § Output, § Effect
// on the store and the directory; criteria BC6 and BC11). `command` checks after every run that the line has the name and
// the size of the one new file, and that nothing else in the world has changed: the store, its directory, the older
// backups and the secrets.
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  configure,
  type Edit,
  expectNoBackup,
  hexOf,
  NAME,
  putSecret,
  withMarkedIds,
  withoutAccounts,
  world,
  type World,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fileSha,
  ID,
  installGuards,
  keyK,
  keyK2,
  okOf,
  openOk,
  optionsFor,
  rawDb,
  rawRows,
  userVersion,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makeVersion4Store } from "../../tests/helpers/sent-alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ID_MARKERS, keyKB, namesIn, readEverything } from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { OLD_SCENARIO } from "../../tests/helpers/store-restore.js";
import { restoreStoreBackup } from "../store/index.js";

installGuards();

/** Restores the backup `name` with both keys, and returns the path of the new store. */
async function restored(w: World, name: string, backupKey = keyKB()): Promise<string> {
  const target = join(w.base, "restored");
  mkdirSync(target, { mode: 0o700 });
  const storePath = join(target, "one.db");
  okOf(
    await restoreStoreBackup({
      backupPath: join(w.backupDir, name),
      storePath,
      backupKey,
      storeKey: keyK(),
      maxStoreBytes: 16_777_216,
    }),
  );
  return storePath;
}

/** What every repository of the store at `path` reads. */
async function contentsOf(path: string) {
  const store = await openOk(optionsFor("/unused", { path }));
  const contents = await readEverything(store);
  store.close();
  return contents;
}

const CONFIGS: readonly (readonly [string, Edit])[] = [
  ["accounts in the config", withMarkedIds],
  ["no account in the config", withoutAccounts],
];

describe("BC6 a backup", () => {
  it.each(CONFIGS)(
    "with %s: code 0, one line and one new file, beside an older backup",
    async (_, edit) => {
      const w = await world();
      configure(w, edit);
      const older = "store-backup-20260309T040506Z.enc";
      writeWithMode(join(w.backupDir, older), '{"_synthetic":true,"older":"backup"}');
      const { code, out, nowCalls } = await command(w);
      expect(code).toBe(0);
      const { size } = statSync(join(w.backupDir, NAME));
      expect(out).toEqual([`backup written: ${NAME}, ${String(size)} bytes`]);
      expect(namesIn(w.backupDir)).toEqual([older, NAME]);
      expect(namesIn(join(w.base, "store"))).toEqual(["app.db"]);
      expect(nowCalls).toBe(1);
    },
  );

  it.each(CONFIGS)(
    "with %s: every repository of the restored store reads the same",
    async (_, edit) => {
      const w = await world();
      configure(w, edit);
      expect((await command(w)).code).toBe(0);
      const copy = await contentsOf(await restored(w, NAME));
      // Not empty: the scenario, the import data and the consent of `fillStore` are there.
      expect(copy.scenarios.map(({ id }) => id)).toContain(ID);
      expect(copy.bankIds).toEqual([ID_MARKERS.bank]);
      expect(copy.imports).not.toEqual({});
      expect(copy).toEqual(await contentsOf(w.storePath));
    },
  );

  it("the file is sealed with the backup key of the secret file", async () => {
    const w = await world();
    putSecret(w, "backup-key", hexOf(keyK2()));
    expect((await command(w, { keys: [keyK2()] })).code).toBe(0);
    const path = await restored(w, NAME, keyK2());
    expect(fileSha(path)).toBe(fileSha(w.storePath));
  });
});

/** One command waits for the busy timeout of 1 second. */
const LOCK_TEST_MS = 20_000;

describe("BC11 a store that is in use", () => {
  it("beside BEGIN IMMEDIATE with changed rows: code 0, and the restored store does not have the change", async () => {
    const w = await world();
    const before = rawRows(w.storePath);
    const db = rawDb(w.storePath);
    db.exec("BEGIN IMMEDIATE");
    expect(db.prepare("UPDATE scenarios SET revision = revision + 5").run().changes).toBe(2);
    expect((await command(w, { locked: true })).code).toBe(0);
    db.exec("COMMIT");
    db.close();
    expect(rawRows(w.storePath)).not.toEqual(before);
    expect(rawRows(await restored(w, NAME))).toEqual(before);
  });

  it(
    "beside BEGIN EXCLUSIVE: store-unreadable, and code 0 after its release",
    async () => {
      const w = await world();
      const db = rawDb(w.storePath);
      db.exec("BEGIN EXCLUSIVE");
      await expectNoBackup(w, "store-unreadable", { locked: true });
      db.exec("ROLLBACK");
      db.close();
      expect((await command(w)).code).toBe(0);
    },
    LOCK_TEST_MS,
  );

  it("a second command with the same now: already-exists, and the first file is unchanged", async () => {
    const w = await world();
    expect((await command(w)).code).toBe(0);
    const first = readFileSync(join(w.backupDir, NAME));
    // Another millisecond of the same second gives the same name.
    for (const now of ["2026-03-10T04:05:06.789Z", "2026-03-10T04:05:06.000Z"])
      await expectNoBackup(w, "already-exists", { now: () => new Date(now) });
    expect(namesIn(w.backupDir)).toEqual([NAME]);
    expect(readFileSync(join(w.backupDir, NAME)).equals(first)).toBe(true);
    // The next second is another backup.
    const next = await command(w, { now: () => new Date("2026-03-10T04:05:07.000Z") });
    expect(next.code).toBe(0);
    expect(namesIn(w.backupDir)).toEqual([NAME, "store-backup-20260310T040507Z.enc"]);
  });

  it("a store of version 4: code 0, and it is byte-identical and still of version 4", async () => {
    const w = await world();
    const path = join(w.base, "store", "old.db");
    const list = { accountId: "acc-001", actualAccountId: "act-001", ids: ["r1", "r2"] };
    makeVersion4Store(path, keyK(), OLD_SCENARIO, list);
    putSecret(w, "store-path", path);
    const before = fileSha(path);
    expect((await command(w)).code).toBe(0);
    expect(fileSha(path)).toBe(before);
    expect(userVersion(path)).toBe(4);
    expect(userVersion(await restored(w, NAME))).toBe(4);
  });
});
