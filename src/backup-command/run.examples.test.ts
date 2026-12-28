// T119 backup command: the examples E1 to E10 of src/backup-command/SPEC.md § Synthetic examples (criterion BC12). The
// lines are written out as in that table; those on stderr are shown without `finance backup: `, which `command` checks.
// The setup is `world("scenario")`: `fixtures/config/valid.json` with `backup`, and a store with one scenario.
import { existsSync, mkdirSync, rmdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  configure,
  dropSecret,
  putSecret,
  withBackupDir,
  withoutBackup,
  world,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, withRaw } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { namesIn } from "../../tests/helpers/store-backup.js";
import { formatSecretError } from "../secret-refs/index.js";

installGuards();

describe("BC12 the examples of the SPEC", () => {
  it("E1 a backup, and E2 the same second", async () => {
    const w = await world("scenario");
    const n = statSync(w.storePath).size;
    const first = await command(w);
    expect(first).toMatchObject({
      code: 0,
      out: [`backup written: store-backup-20260310T040506Z.enc, ${String(n + 44)} bytes`],
      err: [],
    });
    const second = await command(w);
    expect(second).toMatchObject({
      code: 2,
      out: [],
      err: [
        "no backup written: already-exists, there is already a backup or a temporary file of this second",
      ],
    });
  });

  it("E3 an argument", async () => {
    const w = await world("scenario");
    expect(await command(w, { args: ["--now"] })).toMatchObject({
      code: 1,
      out: [],
      err: ["the command takes no arguments"],
    });
  });

  it("E4 no section", async () => {
    const w = await world("scenario");
    configure(w, withoutBackup);
    expect(await command(w)).toMatchObject({
      code: 1,
      out: [],
      err: ['the config has no section "backup"'],
    });
  });

  it("E5 in the repository", async () => {
    const w = await world("scenario");
    const dir = `${w.repoDir}/backups`;
    mkdirSync(dir, { mode: 0o700 });
    configure(w, withBackupDir(dir));
    expect(await command(w)).toMatchObject({
      code: 1,
      out: [],
      err: ["backup.dir is inside this repository"],
    });
    expect(namesIn(dir)).toEqual([]);
  });

  it("E6 no backup key", async () => {
    const w = await world("scenario");
    dropSecret(w, "backup-key");
    expect(await command(w)).toMatchObject({
      code: 1,
      out: [],
      err: [formatSecretError({ kind: "missing", name: "backup-key" })],
    });
  });

  it("E7 one key for both", async () => {
    const w = await world("scenario");
    putSecret(w, "backup-key", "07".repeat(32));
    expect(await command(w)).toMatchObject({
      code: 2,
      out: [],
      err: ["no backup written: same-key, the store key and the backup key are the same"],
    });
  });

  it("E8 disk not mounted", async () => {
    const w = await world("scenario");
    rmdirSync(w.backupDir);
    expect(await command(w)).toMatchObject({
      code: 2,
      out: [],
      err: [
        "no backup written: directory-missing, backup.dir is not an existing directory, and it is never created",
      ],
    });
    expect(existsSync(w.backupDir)).toBe(false);
  });

  it("E9 no store", async () => {
    const w = await world("scenario");
    rmSync(w.storePath);
    expect(await command(w)).toMatchObject({
      code: 2,
      out: [],
      err: ["no backup written: store-missing, there is no store file"],
    });
    expect(namesIn(join(w.base, "store"))).toEqual([]);
  });

  it("E10 newer store", async () => {
    const w = await world("scenario");
    withRaw(w.storePath, (db) => {
      db.exec("PRAGMA user_version = 6");
    });
    expect(await command(w)).toMatchObject({
      code: 2,
      out: [],
      err: [
        "no backup written: schema-too-new, the store has version 6, and this app knows up to version 5",
      ],
    });
  });
});
