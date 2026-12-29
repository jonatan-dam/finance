// T128 loan balances: backup and restore (src/store/SPEC.md § Acceptance criteria › Loan balances LB8; § Backup;
// § Restore). The test makes the version-5 store itself and opens the backup itself by the file format of the SPEC.
// Console is spied in every test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { loanRows, makeVersion5Store } from "../../tests/helpers/loan-balances.js";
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

const entry = (loanId: string, n: number) => ({ _synthetic: true, loanId, n });
const LOANS = ["loan-a", "loan-b"] as const;
const COUNTS = { "loan-a": 3, "loan-b": 1 } as const;
const entriesOf = (loanId: (typeof LOANS)[number]) =>
  Array.from({ length: COUNTS[loanId] }, (_, i) => entry(loanId, i + 1));

describe("LB8 a backup that is restored to another path", () => {
  it("has the entries of both loans; an entry added there comes last, and the original store does not change", async () => {
    const setup = await backedUpStore(async ({ loanBalances }) => {
      for (const loanId of LOANS)
        for (const e of entriesOf(loanId)) okOf(await loanBalances.add(loanId, e));
    });
    const sha = fileSha(setup.storePath);
    await restoreOk(restoreOptions(setup));
    const path = newStorePath(setup.dir);
    const rows = loanRows(setup.storePath);
    expect(rows).toHaveLength(4);
    expect(loanRows(path)).toEqual(rows);

    const restored = await openOk({ ...optionsFor(setup.dir), path });
    for (const loanId of LOANS) {
      expect(okOf(await restored.loanBalances.list(loanId))).toStrictEqual(entriesOf(loanId));
      okOf(await restored.loanBalances.add(loanId, entry(loanId, 9)));
      expect(okOf(await restored.loanBalances.list(loanId))).toStrictEqual([
        ...entriesOf(loanId),
        entry(loanId, 9),
      ]);
    }
    expect(fileSha(setup.storePath)).toBe(sha);
  });

  it("a store of version 5 gives a backup and a restored file of version 5 with the same rows; openStore then gives version 7 and an empty list for every loan", async () => {
    const dir = tempDir();
    const list = { accountId: "acc-001", actualAccountId: "act-001", ids: ["r1"] };
    makeVersion5Store(storePath(dir), keyK(), { id: ID, document: docA() }, list);
    const original = describeDatabase(storePath(dir));
    expect(original.version).toBe(5);
    const setup = await withBackup(withBackupDir(dir));
    expect(describeDatabase(writeDatabase(openBackup(setup.backupPath)))).toEqual(original);
    await restoreOk(restoreOptions(setup));
    const path = newStorePath(dir);
    expect(describeDatabase(path)).toEqual(original);
    expect(describeDatabase(storePath(dir))).toEqual(original);

    const restored = await openOk({ ...optionsFor(dir), path });
    expect(userVersion(path)).toBe(7);
    expect(describeDatabase(path).rows).toEqual(original.rows);
    for (const loanId of LOANS)
      expect(okOf(await restored.loanBalances.list(loanId))).toStrictEqual([]);
  });
});
