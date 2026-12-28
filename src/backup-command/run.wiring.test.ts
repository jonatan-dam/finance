// T119 backup command: what the command gives `writeStoreBackup`, and what happens to the keys (src/backup-command/SPEC.md
// § Order of a command, § Keys, § Failures; criteria BC8, BC9 and BC10). `writeStoreBackup` and `openSecrets` are wrapped
// with `vi.mock`. Each wrapper calls the real function, unless a test says otherwise. The command overwrites the keys, so
// the wrapper copies them during the call.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  configure,
  dropSecret,
  type Edit,
  envOf,
  errorLine,
  errorOf,
  expectRefused,
  invalidConfig,
  KINDS,
  NOW,
  type Over,
  prepare,
  TEXT_MARKER,
  UNEXPECTED,
  withBackupDir,
  withoutBackup,
  world,
  type World,
} from "../../tests/helpers/backup-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, keyK } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { keyKB } from "../../tests/helpers/store-backup.js";
import * as secretRefs from "../secret-refs/index.js";
import * as store from "../store/index.js";
import { runBackupCommand } from "./index.js";

/** Every key array that was read from a secret file, in order, and a copy of its bytes from then. */
const read = vi.hoisted(() => ({ arrays: [] as Uint8Array[], copies: [] as Uint8Array[] }));

vi.mock("../store/index.js", async (importOriginal) => {
  const real = await importOriginal<typeof store>();
  return { ...real, writeStoreBackup: vi.fn(real.writeStoreBackup) };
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

const spy = vi.mocked(store.writeStoreBackup);
type Options = store.StoreBackupOptions;
type Answer = (options: Options) => ReturnType<typeof store.writeStoreBackup>;

installGuards();
beforeEach(() => {
  spy.mockClear();
  read.arrays.length = 0;
  read.copies.length = 0;
});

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

describe("BC8 the call of writeStoreBackup", () => {
  it("is made once, with exactly the arguments of the SPEC, and now is called once", async () => {
    const w = await world();
    // Not in its shortest form: the function gets the directory as it is in the config.
    const dir = `${w.base}//./backups/`;
    configure(w, withBackupDir(dir));
    const seen = watch();
    const { code, nowCalls } = await command(w);
    expect(code).toBe(0);
    expect(nowCalls).toBe(1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]).toHaveLength(1);
    expect(seen.copies).toStrictEqual([
      {
        storePath: w.storePath,
        storeKey: keyK(),
        backupDir: dir,
        backupKey: keyKB(),
        now: new Date(NOW),
        busyTimeoutMs: 1_000,
        maxStoreBytes: 1_073_741_824,
      },
    ]);
  });

  it("is made once also when it gives an error: the command does not try again", async () => {
    const w = await world();
    watch(() => Promise.resolve({ ok: false, error: { kind: "store-unreadable" } }));
    const { code, nowCalls } = await command(w);
    expect([code, nowCalls, spy.mock.calls.length]).toEqual([2, 1, 1]);
  });

  const REFUSALS: readonly (readonly [string, (w: World) => Over])[] = [
    ["an argument", () => ({ args: ["x"] })],
    ["no config", (w) => ({ env: { ...envOf(w), FINANCE_CONFIG: undefined } })],
    ["a config that is not valid", (w) => edited(w, invalidConfig)],
    ["no section", (w) => edited(w, withoutBackup)],
    ["a directory in the repository", (w) => edited(w, withBackupDir(join(w.repoDir, "backups")))],
    ["no secrets directory", (w) => ({ env: { ...envOf(w), FINANCE_SECRETS_DIR: undefined } })],
    ["no store path", (w) => dropped(w, "store-path")],
    ["no store key", (w) => dropped(w, "store-key")],
    ["no backup key", (w) => dropped(w, "backup-key")],
  ];
  function edited(w: World, edit: Edit): Over {
    configure(w, edit);
    return {};
  }
  function dropped(w: World, name: string): Over {
    dropSecret(w, name);
    return {};
  }
  it.each(REFUSALS)(
    "refused for %s: neither writeStoreBackup nor now is called",
    async (_, change) => {
      const w = await world();
      const { code, nowCalls } = await command(w, change(w));
      expect([code, nowCalls]).toEqual([1, 0]);
      expect(spy).not.toHaveBeenCalled();
    },
  );
});

describe("BC9 both keys are overwritten with zeros", () => {
  it("while the promise of writeStoreBackup is not settled yet", async () => {
    const w = await world();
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
    const { io, out, err } = prepare(w);
    const running = runBackupCommand(io);
    // A command that ends without the call fails the test here, instead of at its time limit.
    await Promise.race([isCalled, running]);
    expect(seen.copies.map((o) => [o.storeKey, o.backupKey])).toEqual([[keyK(), keyKB()]]);
    expect(seen.given.map((o) => [o.storeKey, o.backupKey])).toEqual([[ZEROS, ZEROS]]);
    expect(read.copies).toEqual([keyK(), keyKB()]);
    expect(read.arrays).toEqual([ZEROS, ZEROS]);
    expect([...out, ...err]).toEqual([]);

    settle({ ok: true, value: { fileName: "store-backup-20260102T030405Z.enc", bytes: 4_140 } });
    await expect(running).resolves.toBe(0);
    // The line has the name and the size of the result.
    expect(out).toEqual(["backup written: store-backup-20260102T030405Z.enc, 4140 bytes"]);
    expect(err).toEqual([]);
  });

  it("after a command whose now throws; writeStoreBackup is not called", async () => {
    const w = await world();
    const now = (): never => {
      throw new Error(TEXT_MARKER);
    };
    await expectRefused(w, [UNEXPECTED], { now });
    expect(spy).not.toHaveBeenCalled();
    expect(read.copies).toEqual([keyK(), keyKB()]);
    expect(read.arrays).toEqual([ZEROS, ZEROS]);
  });

  it("after a command whose writeStoreBackup throws", async () => {
    const w = await world();
    const seen = watch(() => {
      throw new Error(TEXT_MARKER);
    });
    await expectRefused(w, [UNEXPECTED]);
    expect(seen.given.map((o) => [o.storeKey, o.backupKey])).toEqual([[ZEROS, ZEROS]]);
    expect(read.copies).toEqual([keyK(), keyKB()]);
    expect(read.arrays).toEqual([ZEROS, ZEROS]);
  });

  it("after a command whose backup key is missing: the store key", async () => {
    const w = await world();
    dropSecret(w, "backup-key");
    await expectRefused(w, [secretRefs.formatSecretError({ kind: "missing", name: "backup-key" })]);
    expect(read.copies).toEqual([keyK()]);
    expect(read.arrays).toEqual([ZEROS]);
  });
});

describe("BC10 a writeStoreBackup that throws or rejects", () => {
  const error = (w: World): Error => new Error(`${TEXT_MARKER} ${w.backupDir}`);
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
    const w = await world();
    watch(answer(w));
    await expectRefused(w, [UNEXPECTED]);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("BC7 every kind of error in a whole command", () => {
  it.each(KINDS)("%s: code 2 and its line", async (kind) => {
    const w = await world();
    // Nothing that the disk could say comes first.
    rmSync(w.storePath);
    watch(() => Promise.resolve({ ok: false, error: errorOf(kind) }));
    const { code, out, err } = await command(w);
    expect([code, out, err]).toEqual([2, [], [errorLine(kind)]]);
  });
});
