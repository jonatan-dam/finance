// T115 backup: property tests (src/store/SPEC.md § Invariants › Backup (property tests, T115)). The copy has the rows
// of any store; a changed or shortened file does not open; the names sort in the order of time; and a call that
// fails changes nothing, while no call changes a file that it did not create. Deterministic: the fixed seed of
// tests/helpers/scenarios.ts.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docOfBytes,
  installGuards,
  keyK,
  keyK2,
  okOf,
  removeTempDirs,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backupDirOf,
  backupOk,
  backupOptions,
  closedStore,
  decryptBackup,
  describeDatabase,
  expectBackupError,
  expectRefused,
  keyKB,
  openBackup,
  tree,
  writeDatabase,
} from "../../tests/helpers/store-backup.js";
import type { StoreBackupError } from "./index.js";
import { writeStoreBackup } from "./index.js";

installGuards();

/** Property runs open and write real files; they get an explicit time limit (as in T059). */
const SLOW = 120_000;

/** Runs `f` and removes the temporary directories, also when a property run fails. */
async function cleanly(f: () => Promise<void>): Promise<void> {
  try {
    await f();
  } finally {
    removeTempDirs();
  }
}

describe("Invariant: the opened backup has exactly the rows of the store, and the store file stays the same", () => {
  /** The size cap of `optionsFor`, which `closedStore` uses. */
  const MAX_BYTES = 65_536;
  const id = fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,63}$/);
  const document = fc.oneof(
    { weight: 6, arbitrary: fc.jsonValue() },
    { weight: 1, arbitrary: fc.integer({ min: 60, max: MAX_BYTES }).map((n) => docOfBytes(n)) },
    { weight: 1, arbitrary: fc.constant(docOfBytes(MAX_BYTES)) },
  );
  const scenarios = fc.uniqueArray(fc.record({ id, document }), {
    maxLength: 8,
    selector: (s) => s.id,
  });

  it(
    "for any set of scenarios with any JSON documents, the empty set and the largest document included",
    async () => {
      const seen = { empty: 0, some: 0, largest: 0 };
      await fc.assert(
        fc.asyncProperty(scenarios, (list) =>
          cleanly(async () => {
            const { dir, storePath } = await closedStore(async (store) => {
              for (const s of list) okOf(await store.scenarios.create(s.id, s.document));
            });
            const before = tree(join(dir, "store"));
            const { path } = await backupOk(backupOptions(dir));
            expect(tree(join(dir, "store"))).toEqual(before);
            const copy = describeDatabase(writeDatabase(openBackup(path)));
            expect(copy).toEqual(describeDatabase(storePath));
            expect(copy.rows.filter((row) => row.startsWith("scenarios: "))).toHaveLength(
              list.length,
            );
            seen[list.length === 0 ? "empty" : "some"] += 1;
            if (list.some((s) => Buffer.byteLength(JSON.stringify(s.document)) === MAX_BYTES))
              seen.largest += 1;
          }),
        ),
        { examples: [[[]]] },
      );
      for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
    },
    SLOW,
  );
});

describe("Invariant: a changed or shortened backup does not open", () => {
  it(
    "for any one byte changed to any other value, and for any number of bytes cut off at the end",
    async () => {
      const { dir } = await closedStore();
      const file = readFileSync((await backupOk(backupOptions(dir))).path);
      expect(decryptBackup(file, keyKB())).not.toBeNull();
      const at = fc.oneof(
        fc.integer({ min: 0, max: 27 }),
        fc.integer({ min: 0, max: file.length - 1 }),
        fc.integer({ min: file.length - 16, max: file.length - 1 }),
      );
      fc.assert(
        fc.property(at, fc.integer({ min: 1, max: 255 }), (offset, xor) => {
          const changed = Buffer.from(file);
          changed.writeUInt8(changed.readUInt8(offset) ^ xor, offset);
          expect(decryptBackup(changed, keyKB())).toBeNull();
        }),
      );
      const cut = fc.oneof(
        fc.integer({ min: 1, max: 44 }),
        fc.integer({ min: 1, max: file.length }),
      );
      fc.assert(
        fc.property(cut, (bytes) => {
          expect(decryptBackup(file.subarray(0, file.length - bytes), keyKB())).toBeNull();
        }),
      );
    },
    SLOW,
  );
});

describe("Invariant: the file names sort in the order of time", () => {
  /** The last allowed millisecond: the end of the year 9999. */
  const LAST = Date.parse("9999-12-31T23:59:59.999Z");
  const time = fc.oneof(
    fc.integer({ min: 0, max: LAST }),
    fc.integer({ min: 0, max: 4_102_444_800_000 }),
    fc.constantFrom(0, LAST),
  );
  /** Two times anywhere, or close to each other. */
  const twoTimes = fc
    .oneof(
      fc.tuple(time, time),
      fc
        .tuple(time, fc.integer({ min: 1, max: 100_000 }))
        .map(([a, step]): [number, number] => [a, a + step > LAST ? a - step : a + step]),
    )
    .filter(([a, b]) => Math.floor(a / 1_000) !== Math.floor(b / 1_000));

  it(
    "for any two allowed times in different seconds, the earlier one gives the smaller name",
    async () => {
      await fc.assert(
        fc.asyncProperty(twoTimes, ([a, b]) =>
          cleanly(async () => {
            const { dir } = await closedStore(async () => {
              // an empty store: only the names matter
            });
            const nameAt = async (t: number) =>
              (await backupOk(backupOptions(dir, { now: new Date(t) }))).fileName;
            const earlier = await nameAt(Math.min(a, b));
            const later = await nameAt(Math.max(a, b));
            expect(earlier < later).toBe(true);
          }),
        ),
      );
    },
    SLOW,
  );
});

describe("Invariant: a call that fails changes nothing, and no call changes a file that it did not create", () => {
  const SECONDS = 4;
  const stamp = (second: number): string => `20260310T04050${String(second)}Z`;
  const finalName = (second: number): string => `store-backup-${stamp(second)}.enc`;
  const temporaryName = (second: number): string => `.store-backup-${stamp(second)}.tmp`;

  type Options = Parameters<typeof backupOptions>[1];
  /** What is wrong with a call, and the error that it then gives; `null` is a call with nothing wrong. */
  const FAULTS: Record<
    string,
    { readonly over: (dir: string) => Options; readonly error: StoreBackupError["kind"] }
  > = {
    "same key": { over: () => ({ backupKey: keyK() }), error: "same-key" },
    "wrong key": { over: () => ({ storeKey: keyK2() }), error: "wrong-key" },
    "too large": { over: () => ({ maxStoreBytes: 1 }), error: "store-too-large" },
    "no store": {
      over: (dir) => ({ storePath: join(dir, "store", "gone.db") }),
      error: "store-missing",
    },
    "no directory": {
      over: (dir) => ({ backupDir: join(dir, "gone") }),
      error: "directory-missing",
    },
  };
  const call = fc.record({
    second: fc.integer({ min: 0, max: SECONDS - 1 }),
    fault: fc.oneof(
      { weight: 3, arbitrary: fc.constant(null) },
      { weight: 2, arbitrary: fc.constantFrom("bad argument", ...Object.keys(FAULTS)) },
    ),
  });
  const files = fc.uniqueArray(
    fc.oneof(
      fc.integer({ min: 0, max: SECONDS - 1 }).map(finalName),
      fc.integer({ min: 0, max: SECONDS - 1 }).map(temporaryName),
      fc.constantFrom("note.txt", "store-backup-.enc", "app.db"),
    ),
    { maxLength: 4 },
  );

  it(
    "for any files in backupDir and any sequence of calls, right and wrong ones",
    async () => {
      const seen = { written: 0, taken: 0, failed: 0, rejected: 0 };
      await fc.assert(
        fc.asyncProperty(files, fc.array(call, { minLength: 1, maxLength: 8 }), (existing, calls) =>
          cleanly(async () => {
            const { dir } = await closedStore(async () => {
              // an empty store: only the files matter
            });
            const names = new Set(existing);
            for (const name of existing)
              writeFileSync(join(backupDirOf(dir), name), `synthetic ${name}`);
            for (const { second, fault } of calls) {
              const before = tree(dir);
              const now = new Date(Date.UTC(2026, 2, 10, 4, 5, second));
              const name = finalName(second);
              if (fault === null && !names.has(name) && !names.has(temporaryName(second))) {
                expect((await backupOk(backupOptions(dir, { now }))).fileName).toBe(name);
                names.add(name);
                const isNew = (line: string) => line.startsWith(`backups/${name} `);
                const after = tree(dir);
                expect(after.filter(isNew)).toHaveLength(1);
                expect(after.filter((line) => !isNew(line))).toEqual(before);
                seen.written += 1;
                continue;
              }
              const known = fault === null ? undefined : FAULTS[fault];
              if (fault === null) {
                expectBackupError(
                  await writeStoreBackup(backupOptions(dir, { now })),
                  "already-exists",
                );
                seen.taken += 1;
              } else if (known === undefined) {
                await expectRefused(
                  backupOptions(dir, { now, busyTimeoutMs: -1 }),
                  "busyTimeoutMs",
                );
                seen.rejected += 1;
              } else {
                const options = backupOptions(dir, { now, ...known.over(dir) });
                expectBackupError(await writeStoreBackup(options), known.error);
                seen.failed += 1;
              }
              expect(tree(dir)).toEqual(before);
            }
          }),
        ),
      );
      for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
    },
    SLOW,
  );
});
