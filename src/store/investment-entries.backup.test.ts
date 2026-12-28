// T137 investment entries: backup and restore (src/store/SPEC.md § Acceptance criteria › Investment entries IS8;
// § Backup; § Restore). The test makes the version-6 store itself and opens the backup itself by the file format of
// the SPEC. Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { investmentRows, makeVersion6Store } from "../../tests/helpers/investment-entries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docA,
  fileSha,
  ID,
  installGuards,
  keyK,
  okOf,
  openOk,
  optionsFor,
  storePath,
  tempDir,
  userVersion,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  describeDatabase,
  openBackup,
  withBackupDir,
  writeDatabase,
} from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backedUpStore,
  newStorePath,
  restoreOk,
  restoreOptions,
  withBackup,
} from "../../tests/helpers/store-restore.js";

installGuards();

const entry = (n: number) => ({ _synthetic: true, n });

describe("IS8 a backup that is restored to another path", () => {
  it("has the entries of two calls; an entry added there comes last, and the original store does not change", async () => {
    const setup = await backedUpStore(async ({ investmentEntries }) => {
      okOf(await investmentEntries.add([entry(3), entry(1)]));
      okOf(await investmentEntries.add([entry(2)]));
    });
    const sha = fileSha(setup.storePath);
    await restoreOk(restoreOptions(setup));
    const path = newStorePath(setup.dir);
    const rows = investmentRows(setup.storePath);
    expect(rows).toHaveLength(3);
    expect(investmentRows(path)).toEqual(rows);

    const { investmentEntries } = await openOk({ ...optionsFor(setup.dir), path });
    const original = [entry(3), entry(1), entry(2)];
    expect(okOf(await investmentEntries.list())).toStrictEqual(original);
    okOf(await investmentEntries.add([entry(9)]));
    expect(okOf(await investmentEntries.list())).toStrictEqual([...original, entry(9)]);
    expect(fileSha(setup.storePath)).toBe(sha);
  });

  it("a store of version 6 gives a backup and a restored file of version 6 with the same rows; openStore then gives version 7 and an empty list", async () => {
    const dir = tempDir();
    const list = { accountId: "acc-001", actualAccountId: "act-001", ids: ["r1"] };
    makeVersion6Store(storePath(dir), keyK(), { id: ID, document: docA() }, list);
    const original = describeDatabase(storePath(dir));
    expect(original.version).toBe(6);
    const setup = await withBackup(withBackupDir(dir));
    expect(describeDatabase(writeDatabase(openBackup(setup.backupPath)))).toEqual(original);
    await restoreOk(restoreOptions(setup));
    const path = newStorePath(dir);
    expect(describeDatabase(path)).toEqual(original);
    expect(describeDatabase(storePath(dir))).toEqual(original);

    const restored = await openOk({ ...optionsFor(dir), path });
    expect(userVersion(path)).toBe(7);
    expect(describeDatabase(path).rows).toEqual(original.rows);
    expect(okOf(await restored.investmentEntries.list())).toStrictEqual([]);
  });
});
