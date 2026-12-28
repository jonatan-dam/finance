// Helpers for the src/store Restore tests (T116; src/store/SPEC.md § Restore). Test code only; nothing here is the
// implementation. The test seals backups itself, by the file format of § Backup, and compares whole directories before
// and after a call. Every key, id and document is synthetic.
import { spawn } from "node:child_process";
import { createCipheriv, randomBytes } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type {
  Store,
  StoreRestore,
  StoreRestoreError,
  StoreRestoreOptions,
} from "../../src/store/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import { restoreStoreBackup } from "../../src/store/index.js";
import { makeVersion3Store } from "./consents.js";
import { makeVersion2Store } from "./import-data.js";
import { makeVersion1Store, subkey } from "./pushed-lists.js";
import {
  docA,
  expectNoLeak,
  expectRejects,
  ID,
  keyK,
  keyK2,
  okOf,
  tempDir,
  withRaw,
} from "./scenarios.js";
import { makeVersion4Store } from "./sent-alerts.js";
import {
  backupOk,
  backupOptions,
  type BackupSetup,
  closedStore,
  HEADER,
  ID_MARKERS,
  keyKB,
  tree,
} from "./store-backup.js";

// ---- A store, its backup, and a directory to restore to ----

export type RestoreSetup = BackupSetup & {
  /** F: the path of the backup that `writeStoreBackup` made. */
  readonly backupPath: string;
  /** D + "/restored": the directory of the new store, empty at first. */
  readonly target: string;
};

/** Q1 of the examples: the path of the new store. */
export const newStorePath = (dir: string): string => join(dir, "restored", "one.db");

/** Creates the directory `restored` and writes the backup of the closed store that `setup` describes. */
export async function withBackup(setup: BackupSetup): Promise<RestoreSetup> {
  const target = join(setup.dir, "restored");
  mkdirSync(target, { mode: 0o700 });
  const { path } = await backupOk(backupOptions(setup.dir));
  return { ...setup, backupPath: path, target };
}

/** A closed store filled by `fill` (default: every repository), its backup, and the directory `restored`. */
export const backedUpStore = async (
  fill?: (store: Store) => Promise<unknown>,
): Promise<RestoreSetup> => withBackup(await closedStore(fill));

/** R of the examples, for the backup of `setup`; fields can be overridden. */
export function restoreOptions(
  setup: Pick<RestoreSetup, "dir" | "backupPath">,
  over: Partial<StoreRestoreOptions> = {},
): StoreRestoreOptions {
  return {
    backupPath: setup.backupPath,
    storePath: newStorePath(setup.dir),
    backupKey: keyKB(),
    storeKey: keyK(),
    maxStoreBytes: 16_777_216,
    ...over,
  };
}

/** The scenario of every store of `OLDER_STORES`. */
export const OLD_SCENARIO = { id: ID, document: docA() };
const LIST = { accountId: "acc-001", actualAccountId: "act-001", ids: ["r1", "r2"] };

/** Per older schema version, what makes a store with a row in every table of that version. */
export const OLDER_STORES: readonly (readonly [number, (path: string) => void])[] = [
  [
    1,
    (path) => {
      makeVersion1Store(path, keyK(), OLD_SCENARIO);
    },
  ],
  [
    2,
    (path) => {
      makeVersion2Store(path, keyK(), OLD_SCENARIO, LIST);
    },
  ],
  [
    3,
    (path) => {
      makeVersion3Store(path, keyK(), OLD_SCENARIO, LIST);
    },
  ],
  [
    4,
    (path) => {
      makeVersion4Store(path, keyK(), OLD_SCENARIO, LIST);
    },
  ],
];

// ---- Contents, and backups sealed by the test (§ Backup › File format) ----

/** A backup of any bytes: header, nonce, ciphertext and tag, with the header as the associated data. */
export function sealedByTest(
  content: Uint8Array,
  key: Uint8Array = keyKB(),
  header: Uint8Array = HEADER,
): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", subkey(key, "finance-store/backup/v1"), nonce, {
    authTagLength: 16,
  });
  cipher.setAAD(header);
  const ciphertext = Buffer.concat([cipher.update(content), cipher.final()]);
  return Buffer.concat([header, nonce, ciphertext, cipher.getAuthTag()]);
}

/** The bytes of a new database file after `sql`. */
export function databaseOf(sql: string): Buffer {
  const path = join(tempDir(), "made.db");
  withRaw(path, (db) => {
    db.exec(sql);
  });
  return readFileSync(path);
}

/** The bytes of a copy of the database at `path` after `sql`. The file at `path` does not change. */
export function changedCopy(path: string, sql: string): Buffer {
  const copy = join(tempDir(), "copy.db");
  writeFileSync(copy, readFileSync(path));
  withRaw(copy, (db) => {
    db.exec(sql);
  });
  return readFileSync(copy);
}

/** The bytes of the database at `path` with zeros in the root page of the table `scenarios`. */
export function damagedCopy(path: string): Buffer {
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
  const copy = join(tempDir(), "damaged.db");
  writeFileSync(copy, readFileSync(path));
  const fd = openSync(copy, "r+");
  try {
    writeSync(fd, Buffer.alloc(size), 0, size, (page - 1) * size);
  } finally {
    closeSync(fd);
  }
  return readFileSync(copy);
}

/** A copy of `bytes` in which the byte at `offset` is changed by `xor`. */
export function flipped(bytes: Uint8Array, offset: number, xor = 0x01): Buffer {
  const changed = Buffer.from(bytes);
  changed.writeUInt8(changed.readUInt8(offset) ^ xor, offset);
  return changed;
}

// ---- Results and errors (RS12) ----

function expectNoSecret(text: string): void {
  expectNoLeak(text, [keyK(), keyK2(), keyKB()]);
  for (const marker of Object.values(ID_MARKERS)) expect(text).not.toContain(marker);
}

type RestoreResult = Awaited<ReturnType<typeof restoreStoreBackup>>;

/** An error of the SPEC; one that has only a `kind` can be given as that text. */
export type ExpectedError =
  StoreRestoreError | Exclude<StoreRestoreError["kind"], "format-too-new" | "schema-too-new">;

/** The result is `{ ok: false, error }` with exactly these fields, and its JSON holds no marker and no key. */
export function expectRestoreError(result: RestoreResult, error: ExpectedError): void {
  const expected = typeof error === "string" ? { kind: error } : error;
  expect(result).toStrictEqual({ ok: false, error: expected });
  expectNoSecret(JSON.stringify(result));
}

/**
 * The call gives this error, and everything below `dir` is as it was before: the store, the directory of the backup
 * and the directory of `storePath`. So no temporary file is left either.
 */
export async function expectNothingRestored(
  dir: string,
  options: StoreRestoreOptions,
  error: ExpectedError,
): Promise<void> {
  const before = tree(dir);
  expectRestoreError(await restoreStoreBackup(options), error);
  expect(tree(dir)).toEqual(before);
}

/** The arguments in the order in which they are checked (SPEC § Restore › Arguments). */
export const RESTORE_ARGUMENTS = [
  "backupPath",
  "storePath",
  "backupKey",
  "storeKey",
  "maxStoreBytes",
] as const satisfies readonly (keyof StoreRestoreOptions)[];

export type RestoreArgument = (typeof RESTORE_ARGUMENTS)[number];

/** The call rejects with a `RangeError` that names `argument`, no other argument, and no marker or key. */
export async function expectRestoreRefused(
  options: StoreRestoreOptions,
  argument: RestoreArgument,
): Promise<void> {
  const { message } = await expectRejects(restoreStoreBackup(options), RangeError);
  const named = RESTORE_ARGUMENTS.filter((a) => new RegExp(`\\b${a}\\b`).test(message));
  expect(named).toEqual([argument]);
  expectNoSecret(message);
}

/** Restores, and expects `ok`. */
export const restoreOk = async (options: StoreRestoreOptions): Promise<StoreRestore> =>
  okOf(await restoreStoreBackup(options));

// ---- Another process that wants the same path (RS11) ----

/** Time after which the other process ends by itself, whatever happens to the test. */
const CHILD_LIMIT_MS = 60_000;

/** The content of the file that the other process creates. */
export const RIVAL_CONTENT = '{"_synthetic":true,"from":"another process"}';

/**
 * When the other process tries to create the file: as soon as the directory holds any entry (the temporary file of
 * step 8, when it is quick enough), as soon as it holds the new store, or after a number of milliseconds.
 */
export type RivalStart = "any-entry" | "store" | number;

export type RivalReport = {
  /** Whether it created the file; false when the name was taken. */
  readonly created: boolean;
  /** The entry that it saw first, when that is not the store; the mode is null when the entry was gone again. */
  readonly seen: { readonly name: string; readonly mode: number | null } | null;
};

const RIVAL_CODE = `
const { lstatSync, readdirSync, writeFileSync } = require("node:fs");
const { basename, dirname, join } = require("node:path");
setTimeout(() => process.exit(3), ${String(CHILD_LIMIT_MS)}).unref();
const say = (value) => process.stdout.write(JSON.stringify(value) + "\\n");
const modeOf = (path) => {
  try { return lstatSync(path).mode & 0o7777; } catch { return null; }
};
const attempt = ({ path, start, content }) => {
  const dir = dirname(path);
  const store = basename(path);
  const begin = performance.now();
  let seen = null;
  for (;;) {
    const past = performance.now() - begin;
    if (past > ${String(CHILD_LIMIT_MS / 2)}) throw new Error("nothing to see");
    if (typeof start === "number") {
      if (past >= start) break;
      continue;
    }
    const names = readdirSync(dir);
    if (names.includes(store)) break;
    if (start === "any-entry" && names.length > 0) {
      seen = { name: names[0], mode: modeOf(join(dir, names[0])) };
      break;
    }
  }
  let created = true;
  try {
    writeFileSync(path, content, { flag: "wx" });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    created = false;
  }
  say({ created, seen });
};
require("node:readline").createInterface({ input: process.stdin })
  .on("line", (line) => { say("ready"); attempt(JSON.parse(line)); })
  .on("close", () => process.exit(0));
`;

export type Rival = {
  /** Runs `call` while the other process tries to create a file at `path`, in an empty directory. */
  race<T>(path: string, start: RivalStart, call: () => Promise<T>): Promise<[T, RivalReport]>;
};

/** Runs `f` with another process that creates files with flag `wx`, which never replaces a file. */
export async function withRival<T>(f: (rival: Rival) => Promise<T>): Promise<T> {
  const child = spawn(process.execPath, ["--input-type=commonjs", "-e", RIVAL_CODE], {
    stdio: ["pipe", "pipe", "ignore"],
  });
  const ended = new Promise<number | null>((resolve) => {
    child.once("exit", resolve);
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const next = async (): Promise<unknown> => {
    const line = await lines.next();
    if (line.done === true) throw new Error("the other process ended early");
    return JSON.parse(line.value) as unknown;
  };
  const rival: Rival = {
    async race(path, start, call) {
      child.stdin.write(`${JSON.stringify({ path, start, content: RIVAL_CONTENT })}\n`);
      expect(await next()).toBe("ready");
      const result = await call();
      return [result, (await next()) as RivalReport];
    },
  };
  try {
    return await f(rival);
  } finally {
    child.stdin.end();
    expect(await ended, "exit status of the other process").toBe(0);
  }
}
