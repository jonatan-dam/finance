// T121 restore command: a restored store (src/backup-command/SPEC.md § Effect of a restore, § Output of a restore;
// criteria BR5 and BR6). `restore` checks after every run that the lines on `out` are exactly those of the SPEC with the
// size of the new file, and that the new store is the only change in the world: the backups are as they were.
import { rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  configure,
  type Edit,
  NAME,
  withMarkedIds,
  withoutAccounts,
  world,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  contentsOf,
  moveAway,
  restore,
  restoredLines,
} from "../../tests/helpers/restore-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docB,
  ID,
  installGuards,
  keyK,
  okOf,
  openOk,
  optionsFor,
  userVersion,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makeVersion4Store } from "../../tests/helpers/sent-alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ID_MARKERS, namesIn } from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { OLD_SCENARIO } from "../../tests/helpers/store-restore.js";

installGuards();

describe("BR5 a restore", () => {
  const CONFIGS: readonly (readonly [string, Edit])[] = [
    ["accounts in the config", withMarkedIds],
    ["no account in the config", withoutAccounts],
  ];
  it.each(CONFIGS)(
    "with %s: code 0, the 12 lines, one new file, and every repository reads the same",
    async (_, edit) => {
      const w = await world();
      configure(w, edit);
      expect((await command(w)).code).toBe(0);
      const original = moveAway(w);

      const { code, out, err } = await restore(w);
      expect([code, err]).toEqual([0, []]);
      expect(out).toHaveLength(12);
      expect(out).toEqual(restoredLines(statSync(w.storePath).size));
      expect(namesIn(join(w.base, "store"))).toEqual(["app.db"]);
      expect(namesIn(w.backupDir)).toEqual([NAME]);

      const contents = await contentsOf(w.storePath);
      // Not empty: the scenario, the import data and the consent of `fillStore` are there.
      expect(contents.scenarios.map(({ id }) => id)).toContain(ID);
      expect(contents.bankIds).toEqual([ID_MARKERS.bank]);
      expect(contents.imports).not.toEqual({});
      expect(contents).toEqual(await contentsOf(original));
    },
  );
});

describe("BR6 the backup that is named comes back", () => {
  const NEWER = "store-backup-20260311T040506Z.enc";
  const SECOND_ID = "scn-0000000000000002";

  it.each([
    ["older", NAME, [ID]],
    ["newer", NEWER, [ID, SECOND_ID]],
  ])("of two backups of two states, the %s one", async (_, name, ids) => {
    const w = await world("scenario");
    expect((await command(w)).code).toBe(0);
    const store = await openOk(optionsFor(w.base));
    okOf(await store.scenarios.create(SECOND_ID, docB()));
    store.close();
    const now = () => new Date("2026-03-11T04:05:06.000Z");
    expect((await command(w, { now })).code).toBe(0);
    moveAway(w);
    expect(namesIn(w.backupDir)).toEqual([NAME, NEWER]);

    expect((await restore(w, { args: [name] })).code).toBe(0);
    const restored = await openOk(optionsFor(w.base));
    const scenarios = okOf(await restored.scenarios.list());
    expect(scenarios.map(({ id }) => id).sort()).toEqual(ids);
  });

  it("a backup of a store of version 4: code 0, and the new file still has version 4", async () => {
    const w = await world("scenario");
    rmSync(w.storePath);
    const list = { accountId: "acc-001", actualAccountId: "act-001", ids: ["r1", "r2"] };
    makeVersion4Store(w.storePath, keyK(), OLD_SCENARIO, list);
    expect((await command(w)).code).toBe(0);
    moveAway(w);
    expect((await restore(w)).code).toBe(0);
    expect(userVersion(w.storePath)).toBe(4);
  });
});
