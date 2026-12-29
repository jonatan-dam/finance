// Helpers for the src/store Backup tests (T115; src/store/SPEC.md § Backup). Test code only; nothing here is
// the implementation. The test opens a backup itself, by the file format of the SPEC, and compares whole
// directories before and after a call. Every key, id and document is synthetic.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createDecipheriv } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type {
  Store,
  StoreBackup,
  StoreBackupError,
  StoreBackupOptions,
} from "../../src/store/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import { writeStoreBackup } from "../../src/store/index.js";
import { dumpStore, oneOfEach, readAll } from "./import-data.js";
import { listsOf, subkey } from "./pushed-lists.js";
import {
  docA,
  expectRejects,
  ID,
  keyK,
  keyK2,
  keySpellings,
  MARKERS,
  okOf,
  openOk,
  optionsFor,
  storePath,
  tempDir,
  userVersion,
  withRaw,
} from "./scenarios.js";

// ---- The example values (SPEC § Synthetic examples › Backup) ----

/** KB: the synthetic backup key of the examples. A fresh buffer on every call. */
export const keyKB = (): Uint8Array => new Uint8Array(32).fill(9);

/** `now` of example U1, the name of its backup, and the name of the temporary file of step 7. */
export const U1_NOW = "2026-03-10T04:05:06.789Z";
export const U1_NAME = "store-backup-20260310T040506Z.enc";
export const U1_TEMPORARY = ".store-backup-20260310T040506Z.tmp";

/** A backup is this many bytes larger than the store: header 16, nonce 12, tag 16. */
export const OVERHEAD = 44;

/** B = D + "/backups" of the examples. */
export const backupDirOf = (dir: string): string => join(dir, "backups");

/** U of the examples, for the store at `storePath(dir)`; fields can be overridden. */
export function backupOptions(
  dir: string,
  over: Partial<StoreBackupOptions> = {},
): StoreBackupOptions {
  return {
    storePath: storePath(dir),
    storeKey: keyK(),
    backupDir: backupDirOf(dir),
    backupKey: keyKB(),
    now: new Date(U1_NOW),
    busyTimeoutMs: 1_000,
    maxStoreBytes: 16_777_216,
    ...over,
  };
}

// ---- Stores ----

/** Distinctive synthetic ids, valid where they are used, so they are stored as plain text (ADR 0011). */
export const ID_MARKERS = {
  account: "acctmarker-v4k",
  bank: "bankmarker-j8p",
  loan: "loanmarker-q5d",
  scenario: "scnmarker-t2h",
} as const;

/** Writes data to every repository. In each of them a document, or the list, holds the document marker. */
export async function fillStore(store: Store): Promise<void> {
  const mark = MARKERS.document;
  okOf(await store.scenarios.create(ID, docA()));
  okOf(await store.scenarios.create(ID_MARKERS.scenario, { _synthetic: true, note: "first" }));
  okOf(await store.scenarios.update(ID_MARKERS.scenario, 1, { _synthetic: true, note: mark }));
  okOf(await listsOf(store).save(ID_MARKERS.account, `actual-${mark}`, [`r-${mark}`]));
  okOf(await store.imports.commit(ID_MARKERS.account, 0, oneOfEach(mark)));
  okOf(await store.consents.save(ID_MARKERS.bank, 0, { _synthetic: true, session: mark }));
  okOf(await store.sentAlerts.save(0, [`other:${mark}`]));
  okOf(await store.loanBalances.add(ID_MARKERS.loan, { _synthetic: true, note: mark }));
  okOf(await store.loanBalances.add(ID_MARKERS.loan, { _synthetic: true, note: "second" }));
  okOf(
    await store.investmentEntries.add([
      { _synthetic: true, note: mark },
      { _synthetic: true, note: "second" },
    ]),
  );
}

/** What every repository reads for the ids of `fillStore`. */
export async function readEverything(store: Store) {
  return {
    scenarios: okOf(await store.scenarios.list()),
    list: okOf(await listsOf(store).get(ID_MARKERS.account, `actual-${MARKERS.document}`)),
    imports: await readAll(store.imports, ID_MARKERS.account, [1]),
    bankIds: okOf(await store.consents.bankIds()),
    consent: okOf(await store.consents.get(ID_MARKERS.bank)),
    alerts: okOf(await store.sentAlerts.get()),
    loanBalances: okOf(await store.loanBalances.list(ID_MARKERS.loan)),
    investmentEntries: okOf(await store.investmentEntries.list()),
  };
}

export type BackupSetup = {
  /** D: the temporary directory that holds `store` and `backups`. */
  readonly dir: string;
  readonly storePath: string;
  readonly backupDir: string;
  /** N: the size of the store file in bytes. */
  readonly size: number;
};

/** Creates the empty backup directory of `dir` and describes the closed store there. */
export function withBackupDir(dir: string): BackupSetup {
  mkdirSync(backupDirOf(dir), { mode: 0o700 });
  const path = storePath(dir);
  return { dir, storePath: path, backupDir: backupDirOf(dir), size: statSync(path).size };
}

/** A closed store made with `openStore`, filled by `fill` (default: every repository), and an empty backup directory. */
export async function closedStore(
  fill: (store: Store) => Promise<unknown> = fillStore,
  key: Uint8Array = keyK(),
): Promise<BackupSetup> {
  const dir = tempDir();
  const store = await openOk(optionsFor(dir, { key }));
  await fill(store);
  store.close();
  return withBackupDir(dir);
}

// ---- Opening a backup by the SPEC (§ Backup › File format) ----

/** The ASCII text `finance-backup`, a zero byte and the format version 1. */
export const HEADER = Buffer.concat([
  Buffer.from("finance-backup", "ascii"),
  Buffer.from([0x00, 0x01]),
]);

/** The offsets of the parts of a backup of `length` bytes. */
export const partsOf = (length: number) => ({
  header: [0, 16] as const,
  nonce: [16, 28] as const,
  ciphertext: [28, length - 16] as const,
  tag: [length - 16, length] as const,
});

/**
 * The database in a backup, opened with `key` and with the first 16 bytes of the file as the associated data, or
 * null when it does not verify. It does not compare the header, so a changed header fails by the tag alone.
 */
export function decryptBackup(file: Uint8Array, key: Uint8Array): Buffer | null {
  const b = Buffer.from(file);
  if (b.length < OVERHEAD) return null;
  const { header, nonce, ciphertext, tag } = partsOf(b.length);
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      subkey(key, "finance-store/backup/v1"),
      b.subarray(...nonce),
      { authTagLength: 16 },
    );
    decipher.setAAD(b.subarray(...header));
    decipher.setAuthTag(b.subarray(...tag));
    return Buffer.concat([decipher.update(b.subarray(...ciphertext)), decipher.final()]);
  } catch {
    return null;
  }
}

/** The database in the backup at `path`; fails the test when the header is wrong or it does not open. */
export function openBackup(path: string, key: Uint8Array = keyKB()): Buffer {
  const file = readFileSync(path);
  expect(file.subarray(0, HEADER.length).toString("hex")).toBe(HEADER.toString("hex"));
  const database = decryptBackup(file, key);
  if (database === null) throw new Error("the backup does not open with the key");
  return database;
}

/** Writes an opened database to a new path, in a temporary directory of its own, and returns the path. */
export function writeDatabase(database: Uint8Array): string {
  const path = join(tempDir(), "restored.db");
  writeFileSync(path, database, { mode: 0o600 });
  return path;
}

/** Version, SQL of every table and index, and every row of a database file, for comparing two files. */
export function describeDatabase(path: string) {
  return {
    version: userVersion(path),
    schema: withRaw(
      path,
      (db) =>
        db
          .prepare("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name")
          .all()
          .map((r) => ({ ...r })),
      true,
    ),
    rows: dumpStore(path),
  };
}

// ---- Directories before and after a call ----

/**
 * One line for `dir` and for everything below it: path, kind, mode, and the content or the target of a link. "Unchanged"
 * in the criteria means that these lines are the same. It opens files, and closing a file drops the locks that this
 * process has on it, so it is not called while a connection of the test holds a lock.
 */
export function tree(dir: string): string[] {
  const lines: string[] = [];
  const visit = (path: string): void => {
    const st = lstatSync(path);
    const add = (kind: string, content = ""): void => {
      const mode = (st.mode & 0o7777).toString(8);
      lines.push(`${relative(dir, path) || "."} ${kind} ${mode} ${content}`);
    };
    if (st.isSymbolicLink()) add("link", readlinkSync(path));
    else if (st.isFile()) add("file", readFileSync(path).toString("base64"));
    else if (st.isDirectory()) {
      add("dir");
      for (const name of readdirSync(path).sort()) visit(join(path, name));
    } else add(st.isFIFO() ? "pipe" : "other");
  };
  visit(dir);
  return lines;
}

// ---- Results and errors (BU11) ----

const SECRET_TEXTS: readonly string[] = [
  ...Object.values(MARKERS),
  ...Object.values(ID_MARKERS),
  ...[keyK(), keyK2(), keyKB()].flatMap(keySpellings),
];

function expectNoSecret(text: string, keys: readonly Uint8Array[]): void {
  for (const secret of [...SECRET_TEXTS, ...keys.flatMap(keySpellings)])
    expect(text.includes(secret), "a marker or a key is in the text of an error").toBe(false);
}

type BackupResult = Awaited<ReturnType<typeof writeStoreBackup>>;

/** The result is `{ ok: false, error }` with exactly these fields, and its JSON holds no marker and no key (BU11). */
export function expectBackupError(
  result: BackupResult,
  error: StoreBackupError["kind"] | StoreBackupError,
  keys: readonly Uint8Array[] = [],
): void {
  const expected = typeof error === "string" ? { kind: error } : error;
  expect(result).toStrictEqual({ ok: false, error: expected });
  expectNoSecret(JSON.stringify(result), keys);
}

/** The call gives this error, and everything below `dir` is as it was before. */
export async function expectNoBackup(
  dir: string,
  options: StoreBackupOptions,
  error: StoreBackupError["kind"] | StoreBackupError,
): Promise<void> {
  const before = tree(dir);
  expectBackupError(await writeStoreBackup(options), error);
  expect(tree(dir)).toEqual(before);
}

/** The arguments in the order in which they are checked (SPEC § Backup › Arguments). */
export const ARGUMENTS = [
  "storePath",
  "backupDir",
  "storeKey",
  "backupKey",
  "now",
  "busyTimeoutMs",
  "maxStoreBytes",
] as const satisfies readonly (keyof StoreBackupOptions)[];

export type Argument = (typeof ARGUMENTS)[number];

/** The call rejects with a `RangeError` that names `argument`, no other argument, and no marker or key. */
export async function expectRefused(
  options: StoreBackupOptions,
  argument: Argument,
): Promise<void> {
  const { message } = await expectRejects(writeStoreBackup(options), RangeError);
  const named = ARGUMENTS.filter((a) => new RegExp(`\\b${a}\\b`).test(message));
  expect(named).toEqual([argument]);
  expectNoSecret(message, []);
}

/** Makes a backup, expects `ok`, and returns the value and the path of the file. */
export async function backupOk(
  options: StoreBackupOptions,
): Promise<StoreBackup & { readonly path: string }> {
  const value = okOf(await writeStoreBackup(options));
  return { ...value, path: join(options.backupDir, value.fileName) };
}

// ---- A transaction that was stopped in the middle (BU9) ----

/**
 * Copies the store at `from`, with its journal, to `to` while a transaction has written pages to the file but has not
 * committed; then rolls that transaction back. The copy is what a killed command leaves behind.
 */
export function copyMidTransaction(from: string, to: string): void {
  withRaw(from, (db) => {
    // Two pages of cache, so SQLite writes changed pages to the file before the commit.
    db.exec("PRAGMA cache_size = 2");
    db.exec("BEGIN IMMEDIATE");
    db.exec("UPDATE scenarios SET revision = revision + 1, document = zeroblob(20000)");
    copyFileSync(from, to);
    copyFileSync(`${from}-journal`, `${to}-journal`);
    db.exec("ROLLBACK");
  });
}

// ---- Another process that uses the store (BU9) ----

/** Time after which a child process of a test ends by itself, whatever happens to the test. */
const CHILD_LIMIT_MS = 60_000;

const CHILD_START = `
const { DatabaseSync } = require("node:sqlite");
const [path, ...ids] = process.argv.slice(1);
const db = new DatabaseSync(path);
setTimeout(() => process.exit(3), ${String(CHILD_LIMIT_MS)}).unref();
`;

const childArgs = (code: string, args: readonly string[]): string[] => [
  "--input-type=commonjs",
  "-e",
  CHILD_START + code,
  "--",
  ...args,
];

/** Starts a child process that runs `code` and waits until it has written its first line. */
async function startChild(code: string, args: readonly string[]): Promise<ChildProcess> {
  const child = spawn(process.execPath, childArgs(code, args), {
    stdio: ["pipe", "pipe", "ignore"],
  });
  await new Promise<void>((resolve, reject) => {
    child.stdout.once("data", () => {
      resolve();
    });
    child.once("error", reject);
    child.once("exit", (status) => {
      reject(new Error(`the child process ended early with status ${String(status)}`));
    });
  });
  return child;
}

/** Waits for the end of a child process and gives its exit status. */
async function ended(child: ChildProcess): Promise<number | null> {
  if (child.exitCode !== null || child.signalCode !== null) return child.exitCode;
  return new Promise((resolve) => {
    child.once("exit", resolve);
  });
}

/**
 * Runs `f` while another process commits one transaction after the other on the store at `path`. Each sets the
 * revision of both scenarios to the same new number, in two statements.
 */
export async function whileAnotherProcessWrites<T>(
  path: string,
  ids: readonly [string, string],
  f: () => Promise<T>,
): Promise<T> {
  const child = await startChild(
    `
db.exec("PRAGMA busy_timeout = ${String(CHILD_LIMIT_MS)}");
const update = db.prepare("UPDATE scenarios SET revision = ? WHERE id = ?");
let revision = 1;
const step = () => {
  revision += 1;
  db.exec("BEGIN IMMEDIATE");
  for (const id of ids) update.run(revision, id);
  db.exec("COMMIT");
  if (revision === 2) process.stdout.write("writing\\n");
  setImmediate(step);
};
process.stdin.on("end", () => { db.close(); process.exit(0); });
process.stdin.resume();
step();
`,
    [path, ...ids],
  );
  try {
    return await f();
  } finally {
    child.stdin?.end();
    expect(await ended(child), "exit status of the writing process").toBe(0);
  }
}

/** How long the other process of `whileAnotherProcessLocks` keeps its lock. */
const LOCK_MS = 400;

/**
 * Runs `f` while another process holds an exclusive lock on the store. After `LOCK_MS` that process commits a new
 * scenario row `id` and ends.
 */
export async function whileAnotherProcessLocks<T>(
  path: string,
  id: string,
  f: () => Promise<T>,
): Promise<T> {
  const child = await startChild(
    `
db.exec("BEGIN EXCLUSIVE");
db.prepare("INSERT INTO scenarios (id, revision, document) VALUES (?, 1, x'01')").run(ids[0]);
require("node:fs").writeSync(1, "locked\\n");
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${String(LOCK_MS)});
db.exec("COMMIT");
db.close();
`,
    [path, id],
  );
  try {
    return await f();
  } finally {
    expect(await ended(child), "exit status of the locking process").toBe(0);
  }
}

/** Whether another process can start a write transaction on the store now, without waiting for a lock. */
export function anotherProcessCanWrite(path: string): boolean {
  const { status, stdout } = spawnSync(
    process.execPath,
    childArgs(
      `
let answer = "free";
try { db.exec("BEGIN IMMEDIATE"); db.exec("ROLLBACK"); } catch { answer = "locked"; }
process.stdout.write(answer);
`,
      [path],
    ),
    { encoding: "utf8", timeout: CHILD_LIMIT_MS },
  );
  if (status !== 0 || !["free", "locked"].includes(stdout))
    throw new Error(`the child process failed with status ${String(status)}`);
  return stdout === "free";
}

/** Names of the entries of a directory, sorted; `[]` when it does not exist. */
export const namesIn = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).sort() : []);
