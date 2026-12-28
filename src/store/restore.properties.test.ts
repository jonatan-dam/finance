// T116 restore: property tests (src/store/SPEC.md § Invariants › Restore (property tests, T116)). A store that is backed
// up and restored lists the same scenarios; a changed or shortened backup restores nothing; and a call that fails
// changes nothing, while no call changes a file that it did not create. Deterministic: the fixed seed of
// tests/helpers/scenarios.ts.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docOfBytes,
  fileSha,
  installGuards,
  keyK,
  keyK2,
  okOf,
  openOk,
  optionsFor,
  removeTempDirs,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tree } from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backedUpStore,
  type ExpectedError,
  expectNothingRestored,
  expectRestoreRefused,
  flipped,
  newStorePath,
  restoreOk,
  restoreOptions,
  type RestoreSetup,
} from "../../tests/helpers/store-restore.js";
import type { StoreRestoreOptions } from "./index.js";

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

/** Every kind was covered by at least one run. */
function expectAllSeen(seen: Readonly<Record<string, number>>): void {
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
}

describe("Invariant: a store that is backed up and restored lists the same scenarios, and the backup stays the same", () => {
  /** The size cap of `optionsFor`, which `backedUpStore` uses. */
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
            const setup = await backedUpStore(async (store) => {
              for (const s of list) okOf(await store.scenarios.create(s.id, s.document));
            });
            const sha = fileSha(setup.backupPath);
            await restoreOk(restoreOptions(setup));
            expect(fileSha(setup.backupPath)).toBe(sha);
            const lists = [];
            for (const path of [setup.storePath, newStorePath(setup.dir)]) {
              const store = await openOk({ ...optionsFor(setup.dir), path });
              lists.push(okOf(await store.scenarios.list()));
              store.close();
            }
            expect(lists[0]).toHaveLength(list.length);
            expect(lists[1]).toStrictEqual(lists[0]);
            seen[list.length === 0 ? "empty" : "some"] += 1;
            if (list.some((s) => Buffer.byteLength(JSON.stringify(s.document)) === MAX_BYTES))
              seen.largest += 1;
          }),
        ),
        { examples: [[[]]] },
      );
      expectAllSeen(seen);
    },
    SLOW,
  );
});

describe("Invariant: a changed or shortened backup restores nothing", () => {
  /** The error of a backup in which the byte at `offset` has this other value (steps 5 and 6). */
  const errorOf = (offset: number, value: number): ExpectedError => {
    if (offset < 15 || (offset === 15 && value === 0)) return "not-a-backup";
    if (offset === 15) return { kind: "format-too-new", found: value, supported: 1 };
    return "backup-not-opened";
  };

  /** Writes a changed backup, expects the error with nothing restored, and removes the file again. */
  async function expectChangedRefused(
    setup: RestoreSetup,
    bytes: Uint8Array,
    error: ExpectedError,
  ): Promise<void> {
    const backupPath = join(setup.dir, "changed.enc");
    writeFileSync(backupPath, bytes);
    await expectNothingRestored(setup.dir, restoreOptions(setup, { backupPath }), error);
    rmSync(backupPath);
  }

  it(
    "for any one byte changed to any other value: not-a-backup, format-too-new or backup-not-opened",
    async () => {
      const setup = await backedUpStore();
      const file = readFileSync(setup.backupPath);
      const at = fc.oneof(
        fc.integer({ min: 0, max: 14 }),
        fc.constant(15),
        fc.integer({ min: 16, max: file.length - 1 }),
        fc.integer({ min: file.length - 16, max: file.length - 1 }),
      );
      const seen = { "not-a-backup": 0, "format-too-new": 0, "backup-not-opened": 0 };
      await fc.assert(
        fc.asyncProperty(at, fc.integer({ min: 1, max: 255 }), async (offset, xor) => {
          const changed = flipped(file, offset, xor);
          const error = errorOf(offset, changed.readUInt8(offset));
          await expectChangedRefused(setup, changed, error);
          seen[(typeof error === "string" ? error : error.kind) as keyof typeof seen] += 1;
        }),
        // The format version 0, which one value in 255 gives.
        { examples: [[15, 1]] },
      );
      expectAllSeen(seen);
    },
    SLOW,
  );

  it(
    "for any number of bytes cut off at the end: not-a-backup below 16 bytes, else backup-not-opened",
    async () => {
      const setup = await backedUpStore();
      const file = readFileSync(setup.backupPath);
      const left = fc.oneof(
        fc.integer({ min: 0, max: 15 }),
        fc.integer({ min: 16, max: 44 }),
        fc.integer({ min: 0, max: file.length - 1 }),
      );
      const seen = { "not-a-backup": 0, "backup-not-opened": 0 };
      await fc.assert(
        fc.asyncProperty(left, async (length) => {
          const error = length < 16 ? "not-a-backup" : "backup-not-opened";
          await expectChangedRefused(setup, file.subarray(0, length), error);
          seen[error] += 1;
        }),
        { examples: [[0], [15], [16], [file.length - 1]] },
      );
      expectAllSeen(seen);
    },
    SLOW,
  );
});

describe("Invariant: a call that fails changes nothing, and no call changes a file that it did not create", () => {
  const STORES = ["one.db", "two.db", "three.db"] as const;
  const JOURNALS = ["-journal", "-wal", "-shm"] as const;

  /** What is wrong with a call, and the error that it then gives when nothing is in the way. */
  const FAULTS: Record<
    string,
    {
      readonly over: (setup: RestoreSetup) => Partial<StoreRestoreOptions>;
      readonly error: ExpectedError;
    }
  > = {
    "no backup": {
      over: ({ dir }) => ({ backupPath: join(dir, "gone.enc") }),
      error: "backup-missing",
    },
    "too large": { over: () => ({ maxStoreBytes: 1 }), error: "backup-too-large" },
    "not a backup": {
      over: ({ storePath }) => ({ backupPath: storePath }),
      error: "not-a-backup",
    },
    "wrong backup key": { over: () => ({ backupKey: keyK2() }), error: "backup-not-opened" },
    "wrong store key": { over: () => ({ storeKey: keyK2() }), error: "wrong-store-key" },
  };
  const call = fc.record({
    name: fc.constantFrom(...STORES),
    fault: fc.oneof(
      { weight: 3, arbitrary: fc.constant(null) },
      {
        weight: 2,
        arbitrary: fc.constantFrom("bad argument", "same key", ...Object.keys(FAULTS)),
      },
    ),
  });
  const files = fc.uniqueArray(
    fc.oneof(
      fc.constantFrom(...STORES),
      fc
        .tuple(fc.constantFrom(...STORES), fc.constantFrom(...JOURNALS))
        .map(([name, suffix]) => `${name}${suffix}`),
      fc.constantFrom("note.txt", ".store-restore-0123456789abcdef.tmp", "other.db-journal"),
    ),
    { maxLength: 4 },
  );

  it(
    "for any files in the directory of storePath and any sequence of calls, right and wrong ones",
    async () => {
      const seen = { restored: 0, taken: 0, journal: 0, failed: 0, sameKey: 0, rejected: 0 };
      await fc.assert(
        fc.asyncProperty(files, fc.array(call, { minLength: 1, maxLength: 8 }), (existing, calls) =>
          cleanly(async () => {
            const setup = await backedUpStore(async () => {
              // an empty store: only the files matter
            });
            const { dir, target } = setup;
            const names = new Set<string>(existing);
            for (const name of existing) writeFileSync(join(target, name), `synthetic ${name}`);
            for (const { name, fault } of calls) {
              const known = fault === null ? undefined : FAULTS[fault];
              const options = restoreOptions(setup, {
                storePath: join(target, name),
                ...known?.over(setup),
              });
              if (fault === "bad argument") {
                const before = tree(dir);
                await expectRestoreRefused({ ...options, maxStoreBytes: 0 }, "maxStoreBytes");
                expect(tree(dir)).toEqual(before);
                seen.rejected += 1;
              } else if (fault === "same key") {
                await expectNothingRestored(dir, { ...options, backupKey: keyK() }, "same-key");
                seen.sameKey += 1;
              } else if (names.has(name)) {
                await expectNothingRestored(dir, options, "already-exists");
                seen.taken += 1;
              } else if (JOURNALS.some((suffix) => names.has(`${name}${suffix}`))) {
                await expectNothingRestored(dir, options, "journal-exists");
                seen.journal += 1;
              } else if (known !== undefined) {
                await expectNothingRestored(dir, options, known.error);
                seen.failed += 1;
              } else {
                const before = tree(dir);
                await restoreOk(options);
                names.add(name);
                const isNew = (line: string) => line.startsWith(`restored/${name} `);
                const after = tree(dir);
                expect(after.filter(isNew)).toHaveLength(1);
                expect(after.filter((line) => !isNew(line))).toEqual(before);
                seen.restored += 1;
              }
            }
          }),
        ),
      );
      expectAllSeen(seen);
    },
    SLOW,
  );
});
