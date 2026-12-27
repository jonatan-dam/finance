// T115 backup: the arguments (src/store/SPEC.md § Backup › Arguments and step 1; § Acceptance criteria › Backup BU5,
// BU6 and BU11). `expectRefused` checks that a message names one argument only and holds no marker or key; "nothing
// changes" is checked over everything in the temporary directory. Console is spied in every test.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, keyK, keyK2, MARKERS, tempDir } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Argument,
  ARGUMENTS,
  backupOk,
  backupOptions,
  closedStore,
  decryptBackup,
  expectBackupError,
  expectRefused,
  keyKB,
  namesIn,
  openBackup,
  tree,
  U1_NAME,
} from "../../tests/helpers/store-backup.js";
import type { StoreBackupOptions } from "./index.js";
import { writeStoreBackup } from "./index.js";

installGuards();

/** The options with one or more values that the types do not allow. */
const wrong = (options: StoreBackupOptions, values: Partial<Record<Argument, unknown>>) =>
  ({ ...options, ...values }) as StoreBackupOptions;

const FIRST_REFUSED_TIME = Date.parse("9999-12-31T23:59:59.999Z") + 1;

const badKeys: readonly [string, unknown][] = [
  ["31 bytes", new Uint8Array(31).fill(7)],
  ["33 bytes", new Uint8Array(33).fill(7)],
  ["a list of 32 numbers", Array.from(keyK())],
  ["a text of 32 characters", MARKERS.document.padEnd(32, "x")],
  ["an ArrayBuffer of 32 bytes", new ArrayBuffer(32)],
  ["32 numbers of two bytes", new Uint16Array(32).fill(7)],
  ["undefined", undefined],
];

/** Per argument, the values that BU5 names and a few more of the same kind. `dir` is an existing directory. */
const BAD: Record<Argument, (dir: string) => readonly [string, unknown][]> = {
  storePath: (dir) => [
    ["a relative path", `${MARKERS.path}/store/app.db`],
    ["an empty path", ""],
    ["a path with a .. segment", `${dir}/store/../store/app.db`],
  ],
  backupDir: (dir) => [
    ["a relative path", `${MARKERS.path}/backups`],
    ["an empty path", ""],
    ["a path with a .. segment", `${dir}/store/../backups`],
    ["a path that ends with ..", `${dir}/backups/folder/..`],
  ],
  storeKey: () => badKeys,
  backupKey: () => badKeys,
  now: () => [
    ["an invalid Date", new Date(NaN)],
    ["a text", "2026-03-10T04:05:06.789Z"],
    ["a number", 1_000],
    ["undefined", undefined],
    ["one millisecond before 1970", new Date(-1)],
    ["the first millisecond of the year 10000", new Date(FIRST_REFUSED_TIME)],
  ],
  busyTimeoutMs: () => [
    ["-1", -1],
    ["1.5", 1.5],
    ["2147483648", 2_147_483_648],
    ["NaN", NaN],
    ["a text", "1000"],
  ],
  maxStoreBytes: () => [
    ["0", 0],
    ["-1", -1],
    ["1.5", 1.5],
    ["1073741825", 1_073_741_825],
    ["NaN", NaN],
    ["a text", "1000"],
  ],
};

describe("BU5 a wrong argument rejects with RangeError, the message names it, and nothing changes", () => {
  for (const argument of ARGUMENTS) {
    it(`${argument}: ${BAD[argument]("")
      .map(([what]) => what)
      .join(", ")}`, async () => {
      const { dir } = await closedStore();
      const before = tree(dir);
      for (const [, value] of BAD[argument](dir))
        await expectRefused(wrong(backupOptions(dir), { [argument]: value }), argument);
      expect(tree(dir)).toEqual(before);
    });
  }

  it("with two wrong arguments, the message names the first in the order of the SPEC", async () => {
    const { dir } = await closedStore();
    const before = tree(dir);
    let pairs = 0;
    for (const [i, first] of ARGUMENTS.entries())
      for (const second of ARGUMENTS.slice(i + 1)) {
        const values = { [second]: BAD[second](dir)[0]?.[1], [first]: BAD[first](dir)[0]?.[1] };
        await expectRefused(wrong(backupOptions(dir), values), first);
        pairs += 1;
      }
    expect(pairs).toBe(21);
    expect(tree(dir)).toEqual(before);
  });

  it("a wrong argument is found before the check for equal keys and before any look at the disk", async () => {
    const options = backupOptions(join(tempDir(), "missing"), { backupKey: keyK() });
    await expectRefused({ ...options, maxStoreBytes: 0 }, "maxStoreBytes");
    expectBackupError(await writeStoreBackup(options), "same-key");
  });

  it("the first and the last millisecond of the years 1970 to 9999 are accepted", async () => {
    const { dir } = await closedStore();
    const nameAt = async (time: number) =>
      (await backupOk(backupOptions(dir, { now: new Date(time) }))).fileName;
    expect(await nameAt(0)).toBe("store-backup-19700101T000000Z.enc");
    expect(await nameAt(FIRST_REFUSED_TIME - 1)).toBe("store-backup-99991231T235959Z.enc");
  });

  for (const [argument, value] of [
    ["busyTimeoutMs", 0],
    ["busyTimeoutMs", 2_147_483_647],
    ["maxStoreBytes", 1_073_741_824],
  ] as const) {
    it(`${argument} ${String(value)} is accepted`, async () => {
      const { dir } = await closedStore();
      openBackup((await backupOk(backupOptions(dir, { [argument]: value }))).path);
    });
  }

  it("maxStoreBytes 1 is accepted as an argument, so the store is too large for it", async () => {
    const { dir } = await closedStore();
    expectBackupError(
      await writeStoreBackup(backupOptions(dir, { maxStoreBytes: 1 })),
      "store-too-large",
    );
  });
});

describe("BU6 the arguments are read before the call returns its promise, and never changed", () => {
  it("keys that are overwritten and a time that is set right after the call do not change the result or the file", async () => {
    const { dir, backupDir, size } = await closedStore();
    const options = backupOptions(dir);
    const promise = writeStoreBackup(options);
    options.storeKey.fill(0xe1);
    options.backupKey.fill(0xe2);
    options.now.setTime(Date.parse("2031-01-01T00:00:00.000Z"));
    expect(await promise).toStrictEqual({
      ok: true,
      value: { fileName: U1_NAME, bytes: size + 44 },
    });
    expect(namesIn(backupDir)).toEqual([U1_NAME]);
    openBackup(join(backupDir, U1_NAME), keyKB());
  });

  it("the call changes neither key, whether it gives ok, gives an error or rejects", async () => {
    const { dir } = await closedStore();
    const options = backupOptions(dir);
    const expectSameKeys = (storeKey = keyK()) => {
      expect(options.storeKey).toEqual(storeKey);
      expect(options.backupKey).toEqual(keyKB());
    };
    await backupOk(options);
    expectSameKeys();
    await expectRefused({ ...options, busyTimeoutMs: -1 }, "busyTimeoutMs");
    expectSameKeys();
    options.storeKey.set(keyK2());
    expectBackupError(await writeStoreBackup(options), "wrong-key");
    expectSameKeys(keyK2());
  });

  it("two keys with the same bytes, in one array or in two, give same-key and no file", async () => {
    const { dir } = await closedStore();
    const before = tree(dir);
    const one = keyK();
    for (const backupKey of [one, keyK(), Buffer.from(one)])
      expectBackupError(
        await writeStoreBackup(backupOptions(dir, { storeKey: one, backupKey })),
        "same-key",
      );
    expect(tree(dir)).toEqual(before);
  });

  it("same-key is also the result when neither directory exists, and none is created", async () => {
    const dir = tempDir();
    const options = backupOptions(dir, { backupKey: keyK() });
    expectBackupError(await writeStoreBackup(options), "same-key");
    expect(namesIn(dir)).toEqual([]);
  });

  it("keys that differ in the last bit only are two keys, and each opens only its own part", async () => {
    const { dir } = await closedStore();
    const backupKey = keyK();
    backupKey[31] = 6;
    const { path } = await backupOk(backupOptions(dir, { backupKey }));
    const file = openBackup(path, backupKey);
    expect(file.length).toBeGreaterThan(0);
    expect(decryptBackup(file, keyK())).toBeNull();
  });
});
