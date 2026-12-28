// T121 restore command: the examples E16 to E25 of src/backup-command/SPEC.md § Synthetic examples (criterion BR12). The
// lines are written out as in that table; those on stderr are shown without `finance restore: `, which `restore` checks.
// The setup is `backedUp("scenario")`: E1 has run, and then the store was moved away.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  configure,
  dropSecret,
  putSecret,
  withoutBackup,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { backedUp, restore, restoredLines } from "../../tests/helpers/restore-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { namesIn } from "../../tests/helpers/store-backup.js";
import { formatSecretError } from "../secret-refs/index.js";

installGuards();

const F = "store-backup-20260310T040506Z.enc";
const NAME_MESSAGE =
  "give the name of one backup in backup.dir, without a path: store-backup-<YYYYMMDD>T<HHMMSS>Z.enc";

describe("BR12 the examples of the SPEC", () => {
  it("E16 a restore, and E17 a store is there", async () => {
    const w = await backedUp("scenario");
    const n = statSync(w.original).size;
    const first = await restore(w, { args: [F] });
    expect(first).toEqual({ code: 0, out: restoredLines(n), err: [] });
    expect(first.out[0]).toBe(`store restored: ${String(n)} bytes`);
    const store = readFileSync(w.storePath);
    expect(await restore(w, { args: [F] })).toEqual({
      code: 2,
      out: [],
      err: [
        "no store restored: already-exists, something has the name of the store already; move it away first, together with its files that end in -journal, -wal or -shm",
      ],
    });
    expect(readFileSync(w.storePath).equals(store)).toBe(true);
  });

  it("E18 no name", async () => {
    const w = await backedUp("scenario");
    expect(await restore(w, { args: [] })).toEqual({ code: 1, out: [], err: [NAME_MESSAGE] });
  });

  it("E19 a path", async () => {
    const w = await backedUp("scenario");
    expect(await restore(w, { args: [join(w.backupDir, F)] })).toEqual({
      code: 1,
      out: [],
      err: [NAME_MESSAGE],
    });
  });

  it("E20 no section", async () => {
    const w = await backedUp("scenario");
    configure(w, withoutBackup);
    expect(await restore(w, { args: [F] })).toEqual({
      code: 1,
      out: [],
      err: ['the config has no section "backup"'],
    });
  });

  it("E21 no backup key", async () => {
    const w = await backedUp("scenario");
    dropSecret(w, "backup-key");
    expect(await restore(w, { args: [F] })).toEqual({
      code: 1,
      out: [],
      err: [formatSecretError({ kind: "missing", name: "backup-key" })],
    });
  });

  it("E22 no such backup", async () => {
    const w = await backedUp("scenario");
    expect(await restore(w, { args: ["store-backup-20260311T040506Z.enc"] })).toEqual({
      code: 2,
      out: [],
      err: ["no store restored: backup-missing, there is no backup with this name in backup.dir"],
    });
  });

  it("E23 another backup key", async () => {
    const w = await backedUp("scenario");
    putSecret(w, "backup-key", "0b".repeat(32));
    expect(await restore(w, { args: [F] })).toEqual({
      code: 2,
      out: [],
      err: [
        "no store restored: backup-not-opened, the backup was written with another backup key, or it was changed or cut off",
      ],
    });
  });

  it("E24 another store key", async () => {
    const w = await backedUp("scenario");
    putSecret(w, "store-key", "0b".repeat(32));
    expect(await restore(w, { args: [F] })).toEqual({
      code: 2,
      out: [],
      err: [
        "no store restored: wrong-store-key, the store key does not open the store in the backup",
      ],
    });
  });

  it("E25 an old journal", async () => {
    const w = await backedUp("scenario");
    writeWithMode(`${w.storePath}-journal`, "");
    expect(await restore(w, { args: [F] })).toEqual({
      code: 2,
      out: [],
      err: [
        "no store restored: journal-exists, a file of an older store that ends in -journal, -wal or -shm is still there; move it away first",
      ],
    });
    expect(namesIn(join(w.base, "store"))).toEqual(["app.db-journal"]);
  });
});
