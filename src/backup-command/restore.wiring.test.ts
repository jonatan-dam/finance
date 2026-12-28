// T121 restore command: what the command gives `restoreStoreBackup`, and what happens to the keys
// (src/backup-command/SPEC.md § Order of a restore, § Failures of a restore; criteria BR9, BR10 and BR11, and BR7 in a
// whole command). `restoreStoreBackup`, `writeStoreBackup` and `openSecrets` are wrapped with `vi.mock`. Each wrapper
// calls the real function, unless a test says otherwise. The command overwrites the keys, so the wrapper copies them
// during the call.
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  configure,
  dropSecret,
  type Edit,
  envOf,
  invalidConfig,
  NAME,
  TEXT_MARKER,
  UNEXPECTED,
  withBackupDir,
  withoutBackup,
  type World,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type BackedUp,
  backedUp,
  expectNotRestored,
  expectRestoreRefused,
  prepareRestore,
  restore,
  RESTORE_KINDS,
  restoredLines,
  restoreErrorOf,
  type RestoreOver,
} from "../../tests/helpers/restore-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, keyK } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { keyKB } from "../../tests/helpers/store-backup.js";
import * as secretRefs from "../secret-refs/index.js";
import * as store from "../store/index.js";
import { runRestoreCommand } from "./index.js";

/** Every key array that was read from a secret file, in order, and a copy of its bytes from then. */
const read = vi.hoisted(() => ({ arrays: [] as Uint8Array[], copies: [] as Uint8Array[] }));

vi.mock("../store/index.js", async (importOriginal) => {
  const real = await importOriginal<typeof store>();
  return {
    ...real,
    restoreStoreBackup: vi.fn(real.restoreStoreBackup),
    writeStoreBackup: vi.fn(real.writeStoreBackup),
  };
});
vi.mock("../secret-refs/index.js", async (importOriginal) => {
  const real = await importOriginal<typeof secretRefs>();
  const openSecrets: typeof real.openSecrets = (env, repoDir) => {
    const opened = real.openSecrets(env, repoDir);
    if (!opened.ok) return opened;
    const secrets = opened.value;
    const key: typeof secrets.key = (ref, bytes) => {
      const result = secrets.key(ref, bytes);
      if (result.ok) {
        read.arrays.push(result.value);
        read.copies.push(Uint8Array.from(result.value));
      }
      return result;
    };
    return { ok: true, value: { ...secrets, key } };
  };
  return { ...real, openSecrets };
});

const spy = vi.mocked(store.restoreStoreBackup);
const writeSpy = vi.mocked(store.writeStoreBackup);
type Options = store.StoreRestoreOptions;
type Answer = (options: Options) => ReturnType<typeof store.restoreStoreBackup>;

installGuards();

function forget(): void {
  spy.mockClear();
  writeSpy.mockClear();
  read.arrays.length = 0;
  read.copies.length = 0;
}
beforeEach(forget);

/** A world with a backup. What `runBackupCommand` did to make it is forgotten. */
async function ready(): Promise<BackedUp> {
  const w = await backedUp();
  expect(writeSpy).toHaveBeenCalledTimes(1);
  forget();
  return w;
}

const ZEROS = new Uint8Array(32);

/** Gives the next call this answer. Keeps the options as they are, and a copy with the keys of that moment. */
function watch(answer?: Answer): { given: Options[]; copies: Options[] } {
  const seen = { given: [] as Options[], copies: [] as Options[] };
  const next = spy.getMockImplementation();
  if (next === undefined) throw new Error("test bug: the wrapper has no implementation");
  spy.mockImplementationOnce((options) => {
    seen.given.push(options);
    seen.copies.push({
      ...options,
      storeKey: Uint8Array.from(options.storeKey),
      backupKey: Uint8Array.from(options.backupKey),
    });
    return (answer ?? next)(options);
  });
  return seen;
}

describe("BR9 the call of restoreStoreBackup", () => {
  it("is made once, with exactly the arguments of the SPEC; writeStoreBackup is not called", async () => {
    const w = await ready();
    // Not in its shortest form: the directory is used as it is in the config.
    const dir = `${w.base}//./backups/`;
    configure(w, withBackupDir(dir));
    const seen = watch();
    expect((await restore(w)).code).toBe(0);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]).toHaveLength(1);
    expect(seen.copies).toStrictEqual([
      {
        backupPath: `${dir}/${NAME}`,
        storePath: w.storePath,
        storeKey: keyK(),
        backupKey: keyKB(),
        maxStoreBytes: 1_073_741_824,
      },
    ]);
    expect(writeSpy).not.toHaveBeenCalled();
  });

  it("is made once also when it gives an error: the command does not try again", async () => {
    const w = await ready();
    watch(() => Promise.resolve({ ok: false, error: { kind: "backup-unreadable" } }));
    await expectNotRestored(w, "backup-unreadable");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(writeSpy).not.toHaveBeenCalled();
  });

  const REFUSALS: readonly (readonly [string, (w: World) => RestoreOver])[] = [
    ["no argument", () => ({ args: [] })],
    ["a path as the argument", (w) => ({ args: [join(w.backupDir, NAME)] })],
    ["no config", (w) => ({ env: { ...envOf(w), FINANCE_CONFIG: undefined } })],
    ["a config that is not valid", (w) => edited(w, invalidConfig)],
    ["no section", (w) => edited(w, withoutBackup)],
    ["a directory in the repository", (w) => edited(w, withBackupDir(join(w.repoDir, "backups")))],
    ["no secrets directory", (w) => ({ env: { ...envOf(w), FINANCE_SECRETS_DIR: undefined } })],
    ["no store path", (w) => dropped(w, "store-path")],
    ["no store key", (w) => dropped(w, "store-key")],
    ["no backup key", (w) => dropped(w, "backup-key")],
  ];
  function edited(w: World, edit: Edit): RestoreOver {
    configure(w, edit);
    return {};
  }
  function dropped(w: World, name: string): RestoreOver {
    dropSecret(w, name);
    return {};
  }
  it.each(REFUSALS)("is not made when the command is refused for %s", async (_, change) => {
    const w = await ready();
    expect((await restore(w, change(w))).code).toBe(1);
    expect(spy).not.toHaveBeenCalled();
    expect(writeSpy).not.toHaveBeenCalled();
  });
});

describe("BR10 both keys are overwritten with zeros", () => {
  it("while the promise of restoreStoreBackup is not settled yet", async () => {
    const w = await ready();
    let settle: (result: Awaited<ReturnType<Answer>>) => void = () => undefined;
    let called: () => void = () => undefined;
    const isCalled = new Promise<void>((resolve) => {
      called = resolve;
    });
    const seen = watch(() => {
      called();
      return new Promise((resolve) => {
        settle = resolve;
      });
    });
    const { io, out, err } = prepareRestore(w);
    const running = runRestoreCommand(io);
    // A command that ends without the call fails the test here, instead of at its time limit.
    await Promise.race([isCalled, running]);
    expect(seen.copies.map((o) => [o.storeKey, o.backupKey])).toEqual([[keyK(), keyKB()]]);
    expect(seen.given.map((o) => [o.storeKey, o.backupKey])).toEqual([[ZEROS, ZEROS]]);
    expect(read.copies).toEqual([keyK(), keyKB()]);
    expect(read.arrays).toEqual([ZEROS, ZEROS]);
    expect([...out, ...err]).toEqual([]);

    settle({ ok: true, value: { bytes: 4_096 } });
    await expect(running).resolves.toBe(0);
    // The first line has the size of the result.
    expect(out).toEqual(restoredLines(4_096));
    expect(err).toEqual([]);
  });

  it("after a command whose restoreStoreBackup throws", async () => {
    const w = await ready();
    const seen = watch(() => {
      throw new Error(TEXT_MARKER);
    });
    await expectRestoreRefused(w, [UNEXPECTED]);
    expect(seen.given.map((o) => [o.storeKey, o.backupKey])).toEqual([[ZEROS, ZEROS]]);
    expect(read.copies).toEqual([keyK(), keyKB()]);
    expect(read.arrays).toEqual([ZEROS, ZEROS]);
  });

  it("after a command whose backup key is missing: the store key", async () => {
    const w = await ready();
    dropSecret(w, "backup-key");
    await expectRestoreRefused(w, [
      secretRefs.formatSecretError({ kind: "missing", name: "backup-key" }),
    ]);
    expect(read.copies).toEqual([keyK()]);
    expect(read.arrays).toEqual([ZEROS]);
  });
});

describe("BR11 a restoreStoreBackup that throws or rejects", () => {
  const error = (w: World): Error => new Error(`${TEXT_MARKER} ${w.backupDir}/${NAME}`);
  const CASES: readonly (readonly [string, (w: World) => Answer])[] = [
    [
      "throws",
      (w) => () => {
        throw error(w);
      },
    ],
    ["rejects", (w) => () => Promise.reject(error(w))],
  ];
  it.each(CASES)("%s: code 1 and only unexpected error", async (_, answer) => {
    const w = await ready();
    watch(answer(w));
    await expectRestoreRefused(w, [UNEXPECTED]);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("BR7 every kind of error in a whole command", () => {
  it.each(RESTORE_KINDS)("%s: code 2 and its line", async (kind) => {
    const w = await ready();
    watch(() => Promise.resolve({ ok: false, error: restoreErrorOf(kind) }));
    await expectNotRestored(w, kind);
  });
});
