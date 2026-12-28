// T121 restore command: the errors of `restoreStoreBackup` in a whole command, and exceptions (src/backup-command/SPEC.md
// § Messages of a restore, § Failures of a restore; criteria BR8 and BR11). No function is wrapped here; the cases that
// need a wrapper are in restore.wiring.test.ts. `restore` checks that nothing in the world has changed, and that no line
// holds a marker, a key, a path or the name of a backup.
import { existsSync, mkdirSync, readFileSync, rmdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  configure,
  hexOf,
  invalidConfig,
  NAME,
  putSecret,
  TEXT_MARKER,
  UNEXPECTED,
  withBackupDir,
  world,
  type World,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backedUp,
  expectNothingPrivate,
  expectNotRestored,
  expectRestoreRefused,
  prepareRestore,
  restore,
  type RestoreKind,
  withoutRestorePrefix,
} from "../../tests/helpers/restore-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, keyK, keyK2 } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tree } from "../../tests/helpers/store-backup.js";
import { runRestoreCommand } from "./index.js";

installGuards();

const backupPath = (w: World): string => join(w.backupDir, NAME);

/** Changes the bytes of the backup. */
const changeBackup =
  (change: (bytes: Buffer) => Buffer) =>
  (w: World): void => {
    writeWithMode(backupPath(w), change(readFileSync(backupPath(w))));
  };

describe("BR8 a command that restores no store", () => {
  const OTHER = "store-backup-20260311T040506Z.enc";
  const CASES: readonly (readonly [string, RestoreKind, (w: World) => void, string])[] = [
    [
      "equal keys in the two secret files",
      "same-key",
      (w) => {
        putSecret(w, "backup-key", hexOf(keyK()));
      },
      NAME,
    ],
    [
      "only an empty file at the path of the store followed by -journal",
      "journal-exists",
      (w) => {
        writeWithMode(`${w.storePath}-journal`, "");
      },
      NAME,
    ],
    ["a good name without a file", "backup-missing", () => undefined, OTHER],
    [
      "a directory with a good name",
      "backup-unreadable",
      (w) => {
        mkdirSync(join(w.backupDir, OTHER), { mode: 0o700 });
      },
      OTHER,
    ],
    [
      "synthetic text under a good name",
      "not-a-backup",
      (w) => {
        writeWithMode(join(w.backupDir, OTHER), '{"_synthetic":true,"text":"no backup"}'.repeat(9));
      },
      OTHER,
    ],
    [
      "a backup without its last byte",
      "backup-not-opened",
      changeBackup((bytes) => bytes.subarray(0, -1)),
      NAME,
    ],
    [
      "another backup key",
      "backup-not-opened",
      (w) => {
        putSecret(w, "backup-key", hexOf(keyK2()));
      },
      NAME,
    ],
    [
      "another store key",
      "wrong-store-key",
      (w) => {
        putSecret(w, "store-key", hexOf(keyK2()));
      },
      NAME,
    ],
    [
      "a backup in which byte 15 is 2",
      "format-too-new",
      changeBackup((bytes) => {
        const changed = Buffer.from(bytes);
        changed.writeUInt8(2, 15);
        return changed;
      }),
      NAME,
    ],
  ];
  it.each(CASES)("%s: code 2 and the line of %s", async (_, kind, change, name) => {
    const w = await backedUp();
    change(w);
    await expectNotRestored(w, kind, { args: [name], keys: [keyK2()] });
  });

  it("a missing directory of the store: directory-missing, and it is still missing afterwards", async () => {
    const w = await backedUp();
    rmdirSync(dirname(w.storePath));
    await expectNotRestored(w, "directory-missing");
    expect(existsSync(dirname(w.storePath))).toBe(false);
  });

  it("a store that was not moved away: already-exists, and the store is unchanged", async () => {
    const w = await world();
    expect((await command(w)).code).toBe(0);
    const before = readFileSync(w.storePath);
    await expectNotRestored(w, "already-exists");
    expect(readFileSync(w.storePath).equals(before)).toBe(true);
  });

  it("a missing backup directory: backup-missing, and it is still missing afterwards", async () => {
    const w = await backedUp();
    rmSync(w.backupDir, { recursive: true });
    await expectNotRestored(w, "backup-missing");
    expect(existsSync(w.backupDir)).toBe(false);
  });
});

describe("BR11 out and err that throw on every call", () => {
  const CASES: readonly (readonly [string, 0 | 1 | 2, number, (w: World) => void])[] = [
    ["a restore", 0, 12, () => undefined],
    [
      "a refusal with several lines",
      1,
      2,
      (w) => {
        configure(w, invalidConfig);
      },
    ],
    [
      "an error",
      2,
      1,
      (w) => {
        rmSync(backupPath(w));
      },
    ],
  ];
  it.each(CASES)(
    "%s: the code is still %i, and every line is still tried",
    async (_, code, atLeast, change) => {
      // Two worlds that are set up in the same way, because the first restore puts a store in its world.
      const [quiet, loud] = [await backedUp(), await backedUp()];
      for (const w of [quiet, loud]) change(w);
      const usual = await restore(quiet);
      const deaf = await restore(loud, { deaf: true });
      expect([usual.code, deaf.code]).toEqual([code, code]);
      expect(usual.out.length + usual.err.length).toBeGreaterThanOrEqual(atLeast);
      expect([deaf.out.length, deaf.err.length]).toEqual([usual.out.length, usual.err.length]);
    },
  );
});

describe("BR11 exceptions give 1 and only unexpected error", () => {
  it.each(["args", "env"] as const)("reading io.%s throws", async (field) => {
    const w = await backedUp();
    const before = tree(w.base);
    const { io, out, err } = prepareRestore(w);
    const broken = Object.defineProperty({ ...io }, field, {
      get: (): never => {
        throw new Error(TEXT_MARKER);
      },
    });
    await expect(runRestoreCommand(broken)).resolves.toBe(1);
    expect(out).toEqual([]);
    expect(withoutRestorePrefix(err)).toEqual([UNEXPECTED]);
    expectNothingPrivate(err, w);
    expect(tree(w.base)).toEqual(before);
  });

  it("backup.dir is /srv/x\\..\\y, which the config accepts and src/store does not", async () => {
    const w = await backedUp();
    configure(w, withBackupDir("/srv/x\\..\\y"));
    await expectRestoreRefused(w, [UNEXPECTED]);
    await expectRestoreRefused(w, [UNEXPECTED], { deaf: true });
  });
});
