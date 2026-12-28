// T119 backup command: the errors of `writeStoreBackup` in a whole command, and exceptions (src/backup-command/SPEC.md
// § Messages, § Failures; criteria BC7 and BC10). No function is wrapped here; the cases that need a wrapper are in
// run.wiring.test.ts. `command` checks that nothing in the world has changed, and that no line holds a marker, a key or
// a path.
import { existsSync, rmdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  configure,
  expectNoBackup,
  expectNoSecretIn,
  expectRefused,
  hexOf,
  type Kind,
  NO_ARGUMENTS,
  prepare,
  putSecret,
  TEXT_MARKER,
  UNEXPECTED,
  withBackupDir,
  withoutPrefix,
  world,
  type World,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, keyK, keyK2, withRaw } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { namesIn } from "../../tests/helpers/store-backup.js";
import { runBackupCommand } from "./index.js";

installGuards();

const sameKey = (w: World): void => {
  putSecret(w, "backup-key", hexOf(keyK()));
};

describe("BC7 a command that writes no backup", () => {
  const CASES: readonly (readonly [string, Kind, (w: World) => void])[] = [
    ["equal keys in the two secret files", "same-key", sameKey],
    [
      "synthetic text as the store file",
      "store-unreadable",
      (w) => {
        writeWithMode(w.storePath, '{"_synthetic":true,"text":"not a database"}'.repeat(50));
      },
    ],
    [
      "an empty store file",
      "not-a-store",
      (w) => {
        writeWithMode(w.storePath, "");
      },
    ],
    [
      "another store key",
      "wrong-key",
      (w) => {
        putSecret(w, "store-key", hexOf(keyK2()));
      },
    ],
    [
      "a store with user_version 6",
      "schema-too-new",
      (w) => {
        withRaw(w.storePath, (db) => {
          db.exec("PRAGMA user_version = 6");
        });
      },
    ],
  ];
  it.each(CASES)("%s: code 2 and the line of %s", async (_, kind, change) => {
    const w = await world();
    change(w);
    await expectNoBackup(w, kind, { keys: [keyK2()] });
  });

  it("a missing backup directory: directory-missing, and it is still missing afterwards", async () => {
    const w = await world();
    rmdirSync(w.backupDir);
    await expectNoBackup(w, "directory-missing");
    expect(existsSync(w.backupDir)).toBe(false);
  });

  it("a store path without a file: store-missing, and no store is made", async () => {
    const w = await world();
    rmSync(w.storePath);
    await expectNoBackup(w, "store-missing");
    expect(namesIn(join(w.base, "store"))).toEqual([]);
  });
});

describe("BC10 out and err that throw on every call", () => {
  const CASES: readonly (readonly [string, 0 | 1 | 2, (w: World) => void, readonly string[]])[] = [
    ["a backup", 0, () => undefined, []],
    ["a refusal", 1, () => undefined, ["x"]],
    ["an error", 2, sameKey, []],
  ];
  it.each(CASES)("%s: the code is still %i", async (_, code, change, args) => {
    const w = await world();
    change(w);
    expect((await command(w, { args, deaf: true })).code).toBe(code);
  });

  it("a config with several faults: every line is still tried, and the code is 1", async () => {
    const w = await world();
    configure(w, (doc) => {
      doc.version = 2;
      doc.banks = "not a list";
    });
    const quiet = await command(w);
    expect(quiet.err.length).toBeGreaterThan(1);
    expect(await command(w, { deaf: true })).toEqual(quiet);
  });
});

describe("BC10 exceptions give 1 and only unexpected error", () => {
  const fail = (): never => {
    throw new Error(TEXT_MARKER);
  };

  it.each(["args", "env"] as const)("reading io.%s throws", async (field) => {
    const w = await world();
    const { io, out, err } = prepare(w);
    const broken = Object.defineProperty({ ...io }, field, { get: fail });
    await expect(runBackupCommand(broken)).resolves.toBe(1);
    expect(out).toEqual([]);
    expect(withoutPrefix(err)).toEqual([UNEXPECTED]);
    expectNoSecretIn(err, w);
    expect(namesIn(w.backupDir)).toEqual([]);
  });

  it("now throws", async () => {
    const w = await world();
    await expectRefused(w, [UNEXPECTED], { now: fail });
  });

  it("now throws, and err too", async () => {
    const w = await world();
    await expectRefused(w, [UNEXPECTED], { now: fail, deaf: true });
  });

  it.each([
    ["an invalid Date", Number.NaN],
    ["the last millisecond before 1970", -1],
    ["the first millisecond after 9999", Date.UTC(10_000, 0, 1)],
  ])("now gives %s", async (_, time) => {
    const w = await world();
    await expectRefused(w, [UNEXPECTED], { now: () => new Date(time) });
  });

  it.each([
    ["first", 0, "store-backup-19700101T000000Z.enc"],
    ["last", Date.UTC(10_000, 0, 1) - 1, "store-backup-99991231T235959Z.enc"],
  ])("but the %s millisecond of the years 1970 to 9999 gives a backup", async (_, time, name) => {
    const w = await world();
    expect((await command(w, { now: () => new Date(time) })).code).toBe(0);
    expect(namesIn(w.backupDir)).toEqual([name]);
  });

  it("backup.dir is /srv/x\\..\\y, which the config accepts and src/store does not", async () => {
    const w = await world();
    configure(w, withBackupDir("/srv/x\\..\\y"));
    await expectRefused(w, [UNEXPECTED]);
  });

  it("an argument is refused before the clock is asked", async () => {
    const w = await world();
    const ran = await command(w, { args: ["x"], now: fail });
    expect(ran).toEqual({ code: 1, out: [], err: [NO_ARGUMENTS], nowCalls: 0 });
  });
});
