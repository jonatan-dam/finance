// T115 backup: every result that is not ok (src/store/SPEC.md § Backup › Steps; § Acceptance criteria › Backup BU7,
// BU8 (schema-too-new), BU10 and BU11). `expectNoBackup` compares everything in the temporary directory, the store
// and the backup directory included, before and after the call, and checks that the result has exactly the fields of
// StoreBackupError and holds no marker or key. Console is spied in every test.
import {
  chmodSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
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
  RUNS_AS_ROOT,
  withRaw,
} from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  backupOk,
  backupOptions,
  closedStore,
  expectBackupError,
  expectNoBackup,
  namesIn,
  openBackup,
  tree,
  U1_NAME,
  U1_TEMPORARY,
} from "../../tests/helpers/store-backup.js";
import type { StoreBackupError } from "./index.js";
import { writeStoreBackup } from "./index.js";

installGuards();

/** Runs SQL on the store file through a separate connection. */
const change = (path: string, sql: string): void => {
  withRaw(path, (db) => {
    db.exec(sql);
  });
};

/** Overwrites the root page of the table `scenarios` with zeros. */
function damage(path: string): void {
  const { page, size } = withRaw(
    path,
    (db) => ({
      page: db.prepare("SELECT rootpage FROM sqlite_master WHERE name = 'scenarios'").get()
        ?.rootpage as number,
      size: db.prepare("PRAGMA page_size").get()?.page_size as number,
    }),
    true,
  );
  expect(page).toBeGreaterThan(1);
  const fd = openSync(path, "r+");
  try {
    writeSync(fd, Buffer.alloc(size), 0, size, (page - 1) * size);
  } finally {
    closeSync(fd);
  }
}

describe("BU7 store-missing, and nothing is created", () => {
  it("nothing at storePath", async () => {
    const { dir } = await closedStore();
    const options = backupOptions(dir, { storePath: join(dir, "store", "other.db") });
    await expectNoBackup(dir, options, "store-missing");
  });

  it("a missing parent directory", async () => {
    const { dir } = await closedStore();
    const options = backupOptions(dir, { storePath: join(dir, "missing", "app.db") });
    await expectNoBackup(dir, options, "store-missing");
  });

  it("a symbolic link without a target", async () => {
    const { dir } = await closedStore();
    const link = join(dir, "store", "link.db");
    symlinkSync(join(dir, "store", "gone.db"), link);
    await expectNoBackup(dir, backupOptions(dir, { storePath: link }), "store-missing");
  });
});

describe("BU7 store-unreadable", () => {
  it("a directory at storePath", async () => {
    const { dir } = await closedStore();
    const options = backupOptions(dir, { storePath: join(dir, "store") });
    await expectNoBackup(dir, options, "store-unreadable");
  });

  it.skipIf(IS_WINDOWS)(
    "a named pipe at storePath, without waiting",
    async () => {
      const { dir } = await closedStore();
      const pipe = join(dir, "store", "pipe.db");
      await withUnwrittenPipe(pipe, () =>
        expectNoBackup(dir, backupOptions(dir, { storePath: pipe }), "store-unreadable"),
      );
    },
    PIPE_TEST_MS,
  );

  it("a file of synthetic text at storePath, short or longer than a page", async () => {
    const { dir, storePath } = await closedStore();
    for (const times of [1, 2_000]) {
      writeFileSync(storePath, `synthetic text ${MARKERS.document} `.repeat(times));
      await expectNoBackup(dir, backupOptions(dir), "store-unreadable");
    }
  });

  it("a storePath below a regular file (step 3, any other error)", async () => {
    const { dir, storePath } = await closedStore();
    const options = backupOptions(dir, { storePath: join(storePath, "app.db") });
    await expectNoBackup(dir, options, "store-unreadable");
  });
});

describe("BU7 not-a-store", () => {
  it("an empty file", async () => {
    const { dir, storePath } = await closedStore();
    writeFileSync(storePath, "");
    await expectNoBackup(dir, backupOptions(dir), "not-a-store");
  });

  for (const [what, sql] of [
    ["user_version 0 and a table", "CREATE TABLE other (x TEXT);"],
    ["user_version 0 and no table", "CREATE TABLE other (x TEXT); DROP TABLE other;"],
    ["user_version 1 and no store_meta", "CREATE TABLE other (x TEXT); PRAGMA user_version = 1;"],
  ] as const) {
    it(`a database with ${what}`, async () => {
      const { dir, storePath } = await closedStore();
      rmSync(storePath);
      change(storePath, sql);
      expect(readFileSync(storePath).length).toBeGreaterThan(0);
      await expectNoBackup(dir, backupOptions(dir), "not-a-store");
    });
  }

  it("a store without its key-check row", async () => {
    const { dir, storePath } = await closedStore();
    change(storePath, "DELETE FROM store_meta WHERE name = 'key-check'");
    await expectNoBackup(dir, backupOptions(dir), "not-a-store");
  });
});

describe("BU7 wrong-key, damaged and store-too-large", () => {
  it("another store key gives wrong-key", async () => {
    const { dir } = await closedStore();
    await expectNoBackup(dir, backupOptions(dir, { storeKey: keyK2() }), "wrong-key");
  });

  it("a key check that does not open with the store key gives wrong-key", async () => {
    const { dir, storePath } = await closedStore();
    change(storePath, "UPDATE store_meta SET value = x'01' WHERE name = 'key-check'");
    await expectNoBackup(dir, backupOptions(dir), "wrong-key");
  });

  it("a store whose root page of the table scenarios is zeros gives damaged", async () => {
    const { dir, storePath } = await closedStore();
    damage(storePath);
    await expectNoBackup(dir, backupOptions(dir), "damaged");
  });

  it("a store of N bytes gives store-too-large with maxStoreBytes N - 1, and ok with N", async () => {
    const { dir, size } = await closedStore();
    await expectNoBackup(dir, backupOptions(dir, { maxStoreBytes: size - 1 }), "store-too-large");
    const { bytes } = await backupOk(backupOptions(dir, { maxStoreBytes: size }));
    expect(bytes).toBe(size + 44);
  });
});

describe("BU8 a store of a newer schema version", () => {
  for (const [which, storeKey] of [
    ["the right store key", keyK()],
    ["another store key", keyK2()],
  ] as const) {
    it(`user_version 8 gives schema-too-new, found 8, supported 7, with ${which}, and no file`, async () => {
      const { dir, storePath } = await closedStore();
      change(storePath, "PRAGMA user_version = 8");
      await expectNoBackup(dir, backupOptions(dir, { storeKey }), {
        kind: "schema-too-new",
        found: 8,
        supported: 7,
      });
    });
  }
});

describe("BU10 the backup directory", () => {
  it("a missing directory gives directory-missing and is not created", async () => {
    const { dir } = await closedStore();
    const options = backupOptions(dir, { backupDir: join(dir, "not-mounted") });
    await expectNoBackup(dir, options, "directory-missing");
  });

  it("a regular file gives directory-missing and is unchanged", async () => {
    const { dir } = await closedStore();
    const file = join(dir, "file");
    writeFileSync(file, "synthetic");
    await expectNoBackup(dir, backupOptions(dir, { backupDir: file }), "directory-missing");
  });

  it("a symbolic link without a target gives directory-missing, and the target is not created", async () => {
    const { dir } = await closedStore();
    const link = join(dir, "link");
    symlinkSync(join(dir, "not-mounted"), link);
    await expectNoBackup(dir, backupOptions(dir, { backupDir: link }), "directory-missing");
  });

  it("a symbolic link to a directory works", async () => {
    const { dir, backupDir } = await closedStore();
    const link = join(dir, "link");
    symlinkSync(backupDir, link);
    await backupOk(backupOptions(dir, { backupDir: link }));
    expect(namesIn(backupDir)).toEqual([U1_NAME]);
    openBackup(join(backupDir, U1_NAME));
  });

  it.skipIf(IS_WINDOWS || RUNS_AS_ROOT)(
    "a directory without write permission gives write-failed",
    async () => {
      const { dir, backupDir } = await closedStore();
      chmodSync(backupDir, 0o500);
      await expectNoBackup(dir, backupOptions(dir), "write-failed");
    },
  );

  it("a backupDir below a regular file gives write-failed (step 2, any other error)", async () => {
    const { dir, storePath } = await closedStore();
    const options = backupOptions(dir, { backupDir: join(storePath, "backups") });
    await expectNoBackup(dir, options, "write-failed");
  });
});

describe("BU10 already-exists, and backupDir is unchanged", () => {
  const obstacles: readonly [string, string, (path: string) => void][] = [
    [
      "a file at the final name",
      U1_NAME,
      (path) => {
        writeFileSync(path, "synthetic file", { mode: 0o640 });
      },
    ],
    [
      "a directory at the final name",
      U1_NAME,
      (path) => {
        mkdirSync(path);
      },
    ],
    [
      "a symbolic link without a target at the final name",
      U1_NAME,
      (path) => {
        symlinkSync(`${path}.gone`, path);
      },
    ],
    [
      "a file at the temporary name",
      U1_TEMPORARY,
      (path) => {
        writeFileSync(path, "synthetic file", { mode: 0o640 });
      },
    ],
  ];
  for (const [what, name, make] of obstacles) {
    it(what, async () => {
      const { dir, backupDir } = await closedStore();
      make(join(backupDir, name));
      await expectNoBackup(dir, backupOptions(dir), "already-exists");
    });
  }

  it("of two calls with the same now, started together, one gives ok and the other already-exists; the one file opens", async () => {
    const { dir, backupDir, size } = await closedStore();
    const results = await Promise.all([
      writeStoreBackup(backupOptions(dir)),
      writeStoreBackup(backupOptions(dir)),
    ]);
    const written = results.filter((r) => r.ok);
    const refused = results.filter((r) => !r.ok);
    expect(written).toStrictEqual([{ ok: true, value: { fileName: U1_NAME, bytes: size + 44 } }]);
    expect(refused).toHaveLength(1);
    for (const r of refused) expectBackupError(r, "already-exists");
    expect(namesIn(backupDir)).toEqual([U1_NAME]);
    openBackup(join(backupDir, U1_NAME));
  });
});

describe("Steps: the first step that fails gives the result (SPEC § Backup › Steps)", () => {
  type Setup = Awaited<ReturnType<typeof closedStore>>;
  const cases: readonly [
    string,
    StoreBackupError["kind"] | StoreBackupError,
    (s: Setup) => Parameters<typeof backupOptions>[1],
  ][] = [
    [
      "a missing directory before a missing store",
      "directory-missing",
      ({ dir }) => ({ backupDir: join(dir, "gone"), storePath: join(dir, "gone.db") }),
    ],
    [
      "a newer schema before the size and the key",
      { kind: "schema-too-new", found: 8, supported: 7 },
      ({ storePath }) => {
        change(storePath, "PRAGMA user_version = 8");
        return { maxStoreBytes: 1, storeKey: keyK2() };
      },
    ],
    [
      "a database of version 0 before the size",
      "not-a-store",
      ({ storePath }) => {
        change(storePath, "PRAGMA user_version = 0");
        return { maxStoreBytes: 1 };
      },
    ],
    [
      "the size before a missing key check",
      "store-too-large",
      ({ storePath }) => {
        change(storePath, "DELETE FROM store_meta");
        return { maxStoreBytes: 1 };
      },
    ],
    [
      "the size before the key",
      "store-too-large",
      ({ size }) => ({ maxStoreBytes: size - 1, storeKey: keyK2() }),
    ],
    [
      "the key before the integrity check",
      "wrong-key",
      ({ storePath }) => {
        damage(storePath);
        return { storeKey: keyK2() };
      },
    ],
    [
      "the integrity check before a file at the final name",
      "damaged",
      ({ storePath, backupDir }) => {
        damage(storePath);
        writeFileSync(join(backupDir, U1_NAME), "synthetic");
        return {};
      },
    ],
  ];
  for (const [what, error, make] of cases) {
    it(what, async () => {
      const setup = await closedStore();
      const over = make(setup);
      await expectNoBackup(setup.dir, backupOptions(setup.dir, over), error);
    });
  }

  it("an error does not stop a later call: with the cause gone, the same call gives ok", async () => {
    const { dir, backupDir } = await closedStore();
    const inTheWay = join(backupDir, U1_TEMPORARY);
    writeFileSync(inTheWay, "synthetic");
    await expectNoBackup(dir, backupOptions(dir), "already-exists");
    rmSync(inTheWay);
    const store = tree(join(dir, "store"));
    openBackup((await backupOk(backupOptions(dir))).path);
    expect(tree(join(dir, "store"))).toEqual(store);
  });
});
