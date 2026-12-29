// T116 restore: every result that is not ok (src/store/SPEC.md § Restore › Steps; § Acceptance criteria › Restore RS4
// (schema-too-new), RS7, RS8, RS9, RS10 and RS12). `expectNothingRestored` compares everything in the temporary
// directory before and after the call, the backup and the directory of `storePath` included, and checks that the result
// has exactly the fields of StoreRestoreError and holds no marker or key. Console is spied in every test.
import { chmodSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { PIPE_TEST_MS, withUnwrittenPipe } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  installGuards,
  IS_WINDOWS,
  keyK,
  keyK2,
  MARKERS,
  modeOf,
  RUNS_AS_ROOT,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  HEADER,
  keyKB,
  namesIn,
  openBackup,
  OVERHEAD,
  partsOf,
  tree,
} from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backedUpStore,
  changedCopy,
  damagedCopy,
  databaseOf,
  expectNothingRestored,
  expectRestoreError,
  type ExpectedError,
  flipped,
  newStorePath,
  restoreOk,
  restoreOptions,
  type RestoreSetup,
  sealedByTest,
} from "../../tests/helpers/store-restore.js";
import type { StoreRestoreOptions } from "./index.js";
import { restoreStoreBackup } from "./index.js";

installGuards();

const SCHEMA_8: ExpectedError = { kind: "schema-too-new", found: 8, supported: 7 };

/** Writes `bytes` to a new backup file beside the good one, and gives its path. */
function backupFile(setup: RestoreSetup, bytes: string | Uint8Array): string {
  const path = join(setup.backupDir, "changed.enc");
  writeFileSync(path, bytes);
  return path;
}

/** The call for a backup file with these bytes gives this error, with nothing restored. */
async function expectFileRefused(
  setup: RestoreSetup,
  bytes: string | Uint8Array,
  error: ExpectedError,
  over: Partial<StoreRestoreOptions> = {},
): Promise<void> {
  const backupPath = backupFile(setup, bytes);
  await expectNothingRestored(setup.dir, restoreOptions(setup, { backupPath, ...over }), error);
}

describe("RS7 the directory of storePath", () => {
  it("a missing directory gives directory-missing and is not created", async () => {
    const setup = await backedUpStore();
    const options = restoreOptions(setup, { storePath: join(setup.dir, "not-mounted", "app.db") });
    await expectNothingRestored(setup.dir, options, "directory-missing");
  });

  it("a regular file as the directory gives directory-missing", async () => {
    const setup = await backedUpStore();
    const file = join(setup.dir, "file");
    writeFileSync(file, "synthetic");
    const options = restoreOptions(setup, { storePath: join(file, "app.db") });
    await expectNothingRestored(setup.dir, options, "directory-missing");
  });

  it("a symbolic link without a target gives directory-missing, and the target is not created", async () => {
    const setup = await backedUpStore();
    const link = join(setup.dir, "link");
    symlinkSync(join(setup.dir, "not-mounted"), link);
    const options = restoreOptions(setup, { storePath: join(link, "app.db") });
    await expectNothingRestored(setup.dir, options, "directory-missing");
  });

  it("a symbolic link to a directory works", async () => {
    const setup = await backedUpStore();
    const link = join(setup.dir, "link");
    symlinkSync(setup.target, link);
    await restoreOk(restoreOptions(setup, { storePath: join(link, "one.db") }));
    expect(namesIn(setup.target)).toEqual(["one.db"]);
    const restored = readFileSync(newStorePath(setup.dir));
    expect(restored.equals(openBackup(setup.backupPath))).toBe(true);
  });

  it.skipIf(IS_WINDOWS || RUNS_AS_ROOT)(
    "a directory without write permission gives write-failed",
    async () => {
      const setup = await backedUpStore();
      chmodSync(setup.target, 0o500);
      await expectNothingRestored(setup.dir, restoreOptions(setup), "write-failed");
    },
  );

  it("a directory below a regular file gives write-failed (step 2, any other error)", async () => {
    const setup = await backedUpStore();
    const options = restoreOptions(setup, { storePath: join(setup.storePath, "folder", "app.db") });
    await expectNothingRestored(setup.dir, options, "write-failed");
  });
});

describe("RS7 anything at storePath gives already-exists and stays as it is", () => {
  it("a store", async () => {
    const setup = await backedUpStore();
    const options = restoreOptions(setup, { storePath: setup.storePath });
    await expectNothingRestored(setup.dir, options, "already-exists");
  });

  const obstacles: readonly [string, (path: string, setup: RestoreSetup) => void][] = [
    [
      "an empty file",
      (path) => {
        writeFileSync(path, "", { mode: 0o640 });
      },
    ],
    [
      "a directory",
      (path) => {
        mkdirSync(path);
      },
    ],
    [
      "a symbolic link to a store",
      (path, { storePath }) => {
        symlinkSync(storePath, path);
      },
    ],
    [
      "a symbolic link without a target",
      (path) => {
        symlinkSync(`${path}.gone`, path);
      },
    ],
  ];
  for (const [what, make] of obstacles) {
    it(what, async () => {
      const setup = await backedUpStore();
      make(newStorePath(setup.dir), setup);
      await expectNothingRestored(setup.dir, restoreOptions(setup), "already-exists");
    });
  }

  it.skipIf(IS_WINDOWS)(
    "a named pipe, without waiting",
    async () => {
      const setup = await backedUpStore();
      await withUnwrittenPipe(newStorePath(setup.dir), () =>
        expectNothingRestored(setup.dir, restoreOptions(setup), "already-exists"),
      );
    },
    PIPE_TEST_MS,
  );
});

describe("RS7 a journal without its store gives journal-exists and stays as it is", () => {
  for (const suffix of ["-journal", "-wal", "-shm"]) {
    it(`an empty file at storePath followed by ${suffix}`, async () => {
      const setup = await backedUpStore();
      writeFileSync(`${newStorePath(setup.dir)}${suffix}`, "");
      await expectNothingRestored(setup.dir, restoreOptions(setup), "journal-exists");
    });
  }

  it("a symbolic link without a target at such a name (step 3, looked at in the same way)", async () => {
    const setup = await backedUpStore();
    symlinkSync(join(setup.dir, "gone"), `${newStorePath(setup.dir)}-journal`);
    await expectNothingRestored(setup.dir, restoreOptions(setup), "journal-exists");
  });
});

describe("RS8 the backup file cannot be read", () => {
  it("nothing at backupPath, or a missing parent directory, gives backup-missing", async () => {
    const setup = await backedUpStore();
    for (const backupPath of [
      join(setup.backupDir, "none.enc"),
      join(setup.dir, "not-mounted", "one.enc"),
    ])
      await expectNothingRestored(
        setup.dir,
        restoreOptions(setup, { backupPath }),
        "backup-missing",
      );
  });

  it("a directory gives backup-unreadable", async () => {
    const setup = await backedUpStore();
    const options = restoreOptions(setup, { backupPath: setup.backupDir });
    await expectNothingRestored(setup.dir, options, "backup-unreadable");
  });

  it("a symbolic link to a good backup gives backup-unreadable", async () => {
    const setup = await backedUpStore();
    const link = join(setup.backupDir, "link.enc");
    symlinkSync(setup.backupPath, link);
    const options = restoreOptions(setup, { backupPath: link });
    await expectNothingRestored(setup.dir, options, "backup-unreadable");
  });

  it("a symbolic link as the directory of the backup is followed", async () => {
    const setup = await backedUpStore();
    const link = join(setup.dir, "link");
    symlinkSync(setup.backupDir, link);
    const [name = ""] = namesIn(setup.backupDir);
    const value = await restoreOk(restoreOptions(setup, { backupPath: join(link, name) }));
    expect(value).toStrictEqual({ bytes: setup.size });
  });

  it("a backupPath below a regular file gives backup-unreadable (step 4, any other error)", async () => {
    const setup = await backedUpStore();
    const options = restoreOptions(setup, { backupPath: join(setup.backupPath, "one.enc") });
    await expectNothingRestored(setup.dir, options, "backup-unreadable");
  });

  it.skipIf(IS_WINDOWS)(
    "a named pipe gives backup-unreadable, without waiting",
    async () => {
      const setup = await backedUpStore();
      const pipe = join(setup.backupDir, "pipe.enc");
      await withUnwrittenPipe(pipe, () =>
        expectNothingRestored(
          setup.dir,
          restoreOptions(setup, { backupPath: pipe }),
          "backup-unreadable",
        ),
      );
    },
    PIPE_TEST_MS,
  );

  it.skipIf(IS_WINDOWS || RUNS_AS_ROOT)(
    "a file without read permission gives backup-unreadable",
    async () => {
      const setup = await backedUpStore();
      const before = tree(setup.dir);
      chmodSync(setup.backupPath, 0o000);
      expectRestoreError(await restoreStoreBackup(restoreOptions(setup)), "backup-unreadable");
      expect(modeOf(setup.backupPath)).toBe(0o000);
      // The comparison reads every file, so the permission comes back first.
      chmodSync(setup.backupPath, 0o600);
      expect(tree(setup.dir)).toEqual(before);
    },
  );
});

describe("RS8 the size of the backup file", () => {
  it("a store of N bytes gives backup-too-large with maxStoreBytes N - 1, and ok with N", async () => {
    const setup = await backedUpStore();
    const { dir, size } = setup;
    const tooSmall = restoreOptions(setup, { maxStoreBytes: size - 1 });
    await expectNothingRestored(dir, tooSmall, "backup-too-large");
    const value = await restoreOk(restoreOptions(setup, { maxStoreBytes: size }));
    expect(value).toStrictEqual({ bytes: size });
  });

  it("with maxStoreBytes 1, a file of 45 bytes is read and one of 46 bytes gives backup-too-large", async () => {
    const setup = await backedUpStore();
    const over = { maxStoreBytes: 1 };
    await expectFileRefused(setup, "x".repeat(OVERHEAD + 1), "not-a-backup", over);
    await expectFileRefused(setup, "x".repeat(OVERHEAD + 2), "backup-too-large", over);
  });
});

describe("RS9 not-a-backup", () => {
  it("an empty file, the first 15 bytes of a backup, and synthetic text of 100 bytes", async () => {
    const setup = await backedUpStore();
    const good = readFileSync(setup.backupPath);
    for (const bytes of ["", good.subarray(0, 15), `synthetic ${MARKERS.document}`.padEnd(100)])
      await expectFileRefused(setup, bytes, "not-a-backup");
  });

  it("a store file that is not sealed", async () => {
    const setup = await backedUpStore();
    const options = restoreOptions(setup, { backupPath: setup.storePath });
    await expectNothingRestored(setup.dir, options, "not-a-backup");
  });

  it("a backup with another byte at any of the first 15 places", async () => {
    const setup = await backedUpStore();
    const good = readFileSync(setup.backupPath);
    for (let at = 0; at < 15; at += 1)
      await expectFileRefused(setup, flipped(good, at), "not-a-backup");
  });

  it("the format version 0, also when the file was sealed with that header", async () => {
    const setup = await backedUpStore();
    const good = readFileSync(setup.backupPath);
    await expectFileRefused(setup, flipped(good, 15), "not-a-backup");
    const sealed = sealedByTest(openBackup(setup.backupPath), keyKB(), flipped(HEADER, 15));
    await expectFileRefused(setup, sealed, "not-a-backup");
  });
});

describe("RS9 format-too-new", () => {
  for (const found of [2, 255]) {
    it(`the format version ${String(found)}: changed in a good backup, sealed with that header, or with nothing after the header`, async () => {
      const setup = await backedUpStore();
      const header = flipped(HEADER, 15, 0x01 ^ found);
      const good = readFileSync(setup.backupPath);
      const files = [
        flipped(good, 15, 0x01 ^ found),
        sealedByTest(openBackup(setup.backupPath), keyKB(), header),
        header,
      ];
      for (const bytes of files) {
        expect(bytes[15]).toBe(found);
        await expectFileRefused(setup, bytes, { kind: "format-too-new", found, supported: 1 });
      }
    });
  }
});

describe("RS9 backup-not-opened", () => {
  it("the first 16, 43 and 44 bytes of a backup, one without its last byte and one with one byte more", async () => {
    const setup = await backedUpStore();
    const good = readFileSync(setup.backupPath);
    for (const bytes of [
      good.subarray(0, 16),
      good.subarray(0, 43),
      good.subarray(0, 44),
      good.subarray(0, -1),
      Buffer.concat([good, Buffer.from([0])]),
    ])
      await expectFileRefused(setup, bytes, "backup-not-opened");
  });

  it("a flipped byte at the start or the end of the nonce, the ciphertext and the tag", async () => {
    const setup = await backedUpStore();
    const good = readFileSync(setup.backupPath);
    const { nonce, ciphertext, tag } = partsOf(good.length);
    for (const [from, to] of [nonce, ciphertext, tag])
      for (const at of [from, to - 1])
        await expectFileRefused(setup, flipped(good, at), "backup-not-opened");
  });

  it("a good backup with another backup key", async () => {
    const setup = await backedUpStore();
    const options = restoreOptions(setup, { backupKey: keyK2() });
    await expectNothingRestored(setup.dir, options, "backup-not-opened");
  });
});

describe("RS10 not-a-store: contents sealed by the test", () => {
  const contents: readonly [string, (setup: RestoreSetup) => string | Uint8Array][] = [
    ["no bytes", () => ""],
    ["synthetic text, shorter than a page", () => `synthetic text ${MARKERS.document}`],
    [
      "synthetic text, longer than a page",
      () => `synthetic text ${MARKERS.document} `.repeat(2_000),
    ],
    [
      "a database with user_version 0 and a table",
      () => databaseOf("CREATE TABLE other (x TEXT);"),
    ],
    [
      "a database with user_version 0 and no table",
      () => databaseOf("CREATE TABLE other (x TEXT); DROP TABLE other;"),
    ],
    [
      "a store with its key-check row but user_version 0 (step 7.1)",
      ({ storePath }) => changedCopy(storePath, "PRAGMA user_version = 0"),
    ],
    [
      "a store with its key-check row but user_version -1 (step 7.1)",
      ({ storePath }) => changedCopy(storePath, "PRAGMA user_version = -1"),
    ],
    [
      "a database with user_version 1 and no store_meta",
      () => databaseOf("CREATE TABLE other (x TEXT); PRAGMA user_version = 1;"),
    ],
    [
      "a store without its key-check row",
      ({ storePath }) => changedCopy(storePath, "DELETE FROM store_meta WHERE name = 'key-check'"),
    ],
  ];
  for (const [what, make] of contents) {
    it(what, async () => {
      const setup = await backedUpStore();
      await expectFileRefused(setup, sealedByTest(Buffer.from(make(setup))), "not-a-store");
    });
  }
});

describe("RS10 damaged and wrong-store-key", () => {
  it("a store whose root page of the table scenarios is zeros gives damaged", async () => {
    const setup = await backedUpStore();
    await expectFileRefused(setup, sealedByTest(damagedCopy(setup.storePath)), "damaged");
  });

  it("a store in which the integrity check reports a row gives damaged (step 7.3)", async () => {
    const setup = await backedUpStore();
    const content = changedCopy(
      setup.storePath,
      "PRAGMA ignore_check_constraints = ON; UPDATE scenarios SET revision = 0;",
    );
    await expectFileRefused(setup, sealedByTest(content), "damaged");
  });

  it("a good backup with another store key gives wrong-store-key", async () => {
    const setup = await backedUpStore();
    const options = restoreOptions(setup, { storeKey: keyK2() });
    await expectNothingRestored(setup.dir, options, "wrong-store-key");
  });

  it("a key check that does not open with the store key gives wrong-store-key", async () => {
    const setup = await backedUpStore();
    const content = changedCopy(
      setup.storePath,
      "UPDATE store_meta SET value = x'01' WHERE name = 'key-check'",
    );
    await expectFileRefused(setup, sealedByTest(content), "wrong-store-key");
  });
});

describe("RS4 a database of a newer schema version", () => {
  for (const [which, storeKey] of [
    ["the right store key", keyK()],
    ["another store key", keyK2()],
  ] as const) {
    it(`user_version 8 gives schema-too-new, found 8, supported 7, with ${which}`, async () => {
      const setup = await backedUpStore();
      const content = changedCopy(setup.storePath, "PRAGMA user_version = 8");
      await expectFileRefused(setup, sealedByTest(content), SCHEMA_8, { storeKey });
    });
  }
});

describe("Steps: the first step that fails gives the result (SPEC § Restore › Steps)", () => {
  /** What is wrong in two steps at once: the error of the earlier one, and the options. */
  const cases: readonly [
    string,
    ExpectedError,
    (setup: RestoreSetup) => Partial<StoreRestoreOptions>,
  ][] = [
    [
      "a missing directory before a missing backup",
      "directory-missing",
      ({ dir }) => ({
        storePath: join(dir, "gone", "app.db"),
        backupPath: join(dir, "gone.enc"),
      }),
    ],
    [
      "a store at storePath before its journal",
      "already-exists",
      ({ dir }) => {
        writeFileSync(newStorePath(dir), "synthetic");
        writeFileSync(`${newStorePath(dir)}-journal`, "synthetic");
        return {};
      },
    ],
    [
      "a store at storePath before a missing backup",
      "already-exists",
      ({ dir, storePath }) => ({ storePath, backupPath: join(dir, "gone.enc") }),
    ],
    [
      "a journal before a missing backup",
      "journal-exists",
      ({ dir }) => {
        writeFileSync(`${newStorePath(dir)}-wal`, "");
        return { backupPath: join(dir, "gone.enc") };
      },
    ],
    [
      "the size before the header",
      "backup-too-large",
      (setup) => ({ backupPath: backupFile(setup, "synthetic ".repeat(10)), maxStoreBytes: 1 }),
    ],
    [
      "the format version before the backup key",
      { kind: "format-too-new", found: 2, supported: 1 },
      (setup) => ({
        backupPath: backupFile(setup, flipped(readFileSync(setup.backupPath), 15, 0x01 ^ 0x02)),
        backupKey: keyK2(),
      }),
    ],
    [
      "the backup key before the store key",
      "backup-not-opened",
      () => ({ backupKey: keyK2(), storeKey: new Uint8Array(32).fill(6) }),
    ],
    [
      "a missing key check before the integrity check",
      "not-a-store",
      (setup) => {
        const path = backupFile(setup, damagedCopy(setup.storePath));
        const content = changedCopy(path, "DELETE FROM store_meta");
        return { backupPath: backupFile(setup, sealedByTest(content)) };
      },
    ],
    [
      "the store key before the integrity check",
      "wrong-store-key",
      (setup) => ({
        backupPath: backupFile(setup, sealedByTest(damagedCopy(setup.storePath))),
        storeKey: keyK2(),
      }),
    ],
  ];
  for (const [what, error, make] of cases) {
    it(what, async () => {
      const setup = await backedUpStore();
      const options = restoreOptions(setup, make(setup));
      await expectNothingRestored(setup.dir, options, error);
    });
  }

  it.skipIf(IS_WINDOWS || RUNS_AS_ROOT)(
    "the integrity check before the write to a directory without write permission",
    async () => {
      const setup = await backedUpStore();
      chmodSync(setup.target, 0o500);
      await expectFileRefused(setup, sealedByTest(damagedCopy(setup.storePath)), "damaged");
    },
  );

  it("an error does not stop a later call: with the cause gone, the same call gives ok", async () => {
    const setup = await backedUpStore();
    const journal = `${newStorePath(setup.dir)}-journal`;
    writeFileSync(journal, "synthetic");
    await expectNothingRestored(setup.dir, restoreOptions(setup), "journal-exists");
    rmSync(journal);
    expect(await restoreOk(restoreOptions(setup))).toStrictEqual({ bytes: setup.size });
    expect(namesIn(setup.target)).toEqual(["one.db"]);
  });
});
