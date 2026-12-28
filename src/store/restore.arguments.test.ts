// T116 restore: the arguments (src/store/SPEC.md § Restore › Arguments and step 1; § Acceptance criteria › Restore RS5,
// RS6 and RS12). `expectRestoreRefused` checks that a message names one argument only and holds no marker or key;
// "nothing changes" is checked over everything in the temporary directory. Console is spied in every test.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, keyK, keyK2, MARKERS, tempDir } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { keyKB, namesIn, openBackup, tree } from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backedUpStore,
  expectNothingRestored,
  expectRestoreError,
  expectRestoreRefused,
  newStorePath,
  RESTORE_ARGUMENTS,
  type RestoreArgument,
  restoreOk,
  restoreOptions,
} from "../../tests/helpers/store-restore.js";
import type { StoreRestoreOptions } from "./index.js";
import { restoreStoreBackup } from "./index.js";

installGuards();

/** The options with one or more values that the types do not allow. */
const wrong = (options: StoreRestoreOptions, values: Partial<Record<RestoreArgument, unknown>>) =>
  ({ ...options, ...values }) as StoreRestoreOptions;

const badKeys: readonly [string, unknown][] = [
  ["31 bytes", new Uint8Array(31).fill(7)],
  ["33 bytes", new Uint8Array(33).fill(7)],
  ["a list of 32 numbers", Array.from(keyK())],
  ["a text of 32 characters", MARKERS.document.padEnd(32, "x")],
  ["an ArrayBuffer of 32 bytes", new ArrayBuffer(32)],
  ["32 numbers of two bytes", new Uint16Array(32).fill(7)],
  ["undefined", undefined],
];

const badPaths = (dir: string, folder: string, name: string): readonly [string, unknown][] => [
  ["a relative path", `${MARKERS.path}/${name}`],
  ["an empty path", ""],
  ["a path with a .. segment", `${dir}/${folder}/../${folder}/${name}`],
  ["a path that ends with ..", `${dir}/${folder}/..`],
];

/** Per argument, the values that RS5 names and a few more of the same kind. `dir` is an existing directory. */
const BAD: Record<RestoreArgument, (dir: string) => readonly [string, unknown][]> = {
  backupPath: (dir) => badPaths(dir, "backups", "one.enc"),
  storePath: (dir) => badPaths(dir, "restored", "one.db"),
  backupKey: () => badKeys,
  storeKey: () => badKeys,
  maxStoreBytes: () => [
    ["0", 0],
    ["-1", -1],
    ["1.5", 1.5],
    ["1073741825", 1_073_741_825],
    ["NaN", NaN],
    ["a text", "1000"],
  ],
};

describe("RS5 a wrong argument rejects with RangeError, the message names it, and nothing is restored", () => {
  for (const argument of RESTORE_ARGUMENTS) {
    it(`${argument}: ${BAD[argument]("")
      .map(([what]) => what)
      .join(", ")}`, async () => {
      const setup = await backedUpStore();
      const before = tree(setup.dir);
      for (const [, value] of BAD[argument](setup.dir))
        await expectRestoreRefused(wrong(restoreOptions(setup), { [argument]: value }), argument);
      expect(tree(setup.dir)).toEqual(before);
    });
  }

  it("with two wrong arguments, the message names the first in the order of the SPEC", async () => {
    const setup = await backedUpStore();
    const { dir } = setup;
    const before = tree(dir);
    let pairs = 0;
    for (const [i, first] of RESTORE_ARGUMENTS.entries())
      for (const second of RESTORE_ARGUMENTS.slice(i + 1)) {
        const values = { [second]: BAD[second](dir)[0]?.[1], [first]: BAD[first](dir)[0]?.[1] };
        await expectRestoreRefused(wrong(restoreOptions(setup), values), first);
        pairs += 1;
      }
    expect(pairs).toBe(10);
    expect(tree(dir)).toEqual(before);
  });

  it("a wrong argument is found before the check for equal keys and before any look at the disk", async () => {
    const dir = join(tempDir(), "missing");
    const options = restoreOptions(
      { dir, backupPath: join(dir, "none.enc") },
      { backupKey: keyK() },
    );
    await expectRestoreRefused({ ...options, maxStoreBytes: 0 }, "maxStoreBytes");
    expectRestoreError(await restoreStoreBackup(options), "same-key");
  });

  it("maxStoreBytes 1073741824 is accepted", async () => {
    const setup = await backedUpStore();
    const value = await restoreOk(restoreOptions(setup, { maxStoreBytes: 1_073_741_824 }));
    expect(value).toStrictEqual({ bytes: setup.size });
  });

  it("maxStoreBytes 1 is accepted as an argument, so the backup is too large for it", async () => {
    const setup = await backedUpStore();
    const options = restoreOptions(setup, { maxStoreBytes: 1 });
    await expectNothingRestored(setup.dir, options, "backup-too-large");
  });
});

describe("RS6 the keys are read before the call returns its promise, and never changed", () => {
  it("keys that are overwritten right after the call do not change the result or the file", async () => {
    const setup = await backedUpStore();
    const options = restoreOptions(setup);
    const promise = restoreStoreBackup(options);
    options.backupKey.fill(0xe1);
    options.storeKey.fill(0xe2);
    expect(await promise).toStrictEqual({ ok: true, value: { bytes: setup.size } });
    const restored = readFileSync(newStorePath(setup.dir));
    expect(restored.equals(openBackup(setup.backupPath))).toBe(true);
  });

  it("wrong keys that are made right after the call still give the errors of the original values", async () => {
    const setup = await backedUpStore();
    for (const [name, right, error] of [
      ["backupKey", keyKB(), "backup-not-opened"],
      ["storeKey", keyK(), "wrong-store-key"],
    ] as const) {
      const options = restoreOptions(setup, { [name]: keyK2() });
      const promise = restoreStoreBackup(options);
      options[name].set(right);
      expectRestoreError(await promise, error);
    }
    expect(namesIn(setup.target)).toEqual([]);
  });

  it("the call changes neither key, whether it gives ok, gives an error or rejects", async () => {
    const setup = await backedUpStore();
    const options = restoreOptions(setup);
    const expectSameKeys = (storeKey = keyK()) => {
      expect(options.backupKey).toEqual(keyKB());
      expect(options.storeKey).toEqual(storeKey);
    };
    await restoreOk(options);
    expectSameKeys();
    await expectRestoreRefused({ ...options, maxStoreBytes: 0 }, "maxStoreBytes");
    expectSameKeys();
    options.storeKey.set(keyK2());
    const other = { ...options, storePath: join(setup.target, "two.db") };
    expectRestoreError(await restoreStoreBackup(other), "wrong-store-key");
    expectSameKeys(keyK2());
  });

  it("two keys with the same bytes, in one array or in two, give same-key", async () => {
    const setup = await backedUpStore();
    const one = keyK();
    for (const backupKey of [one, keyK(), Buffer.from(one)]) {
      const options = restoreOptions(setup, { storeKey: one, backupKey });
      await expectNothingRestored(setup.dir, options, "same-key");
    }
  });

  it("same-key is also the result when neither path exists, and nothing is created", async () => {
    const dir = tempDir();
    const options = restoreOptions(
      { dir, backupPath: join(dir, "backups", "none.enc") },
      { backupKey: keyK() },
    );
    await expectNothingRestored(dir, options, "same-key");
    expect(namesIn(dir)).toEqual([]);
  });

  it("keys that differ in the last bit only are two keys", async () => {
    const setup = await backedUpStore();
    const storeKey = keyKB();
    storeKey[31] = 8;
    await expectNothingRestored(setup.dir, restoreOptions(setup, { storeKey }), "wrong-store-key");
  });
});
