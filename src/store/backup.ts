// `writeStoreBackup` (SPEC.md § Backup, T115, ADR 0022): one sealed copy of the whole store file. The store
// is opened through SQLite only: closing another descriptor of the file would drop the locks that SQLite
// holds on it in this process. No error carries a path, key or library message; nothing here logs.
import { timingSafeEqual } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  lstatSync,
  openSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { MoneyResult } from "../core/index.js";
import {
  checkAbsolutePath,
  checkBackupTime,
  checkBusyTimeout,
  checkKey,
  checkMaxStoreBytes,
} from "./args.js";
import { KEY_CHECK_NAME, readUserVersion, SUPPORTED_SCHEMA_VERSION } from "./schema.js";
import { deriveBackupSubkey, deriveSubkeys, KEY_BYTES, opensKeyCheck, sealBackup } from "./seal.js";
import type { StoreBackup, StoreBackupError, StoreBackupOptions } from "./types.js";

/** Mode of the backup file. */
const FILE_MODE = 0o600;

type SimpleKind = Exclude<StoreBackupError["kind"], "schema-too-new">;
type Failure = { readonly ok: false; readonly error: StoreBackupError };

function fail(kind: SimpleKind): Failure {
  return { ok: false, error: { kind } };
}

/** Cache pages above the size of the store, so that SQLite never drops a page of it from the cache. */
const SPARE_CACHE_PAGES = 100;

/** How SQLite's integrity check reports a page that it could not read. */
const UNREAD_PAGE = /failed to get page|unable to get the page/;

/** Primary result code of SQLite for a malformed database; the low byte of an extended code. */
const SQLITE_CORRUPT = 11;

function isCorrupt(e: unknown): boolean {
  return ((e as { errcode?: number }).errcode ?? 0) % 256 === SQLITE_CORRUPT;
}

const errorCode = (e: unknown): string | undefined => (e as NodeJS.ErrnoException).code;

/** Step 2: null when `path` is a directory, or a symbolic link to one. */
function checkDirectory(path: string): Failure | null {
  try {
    return statSync(path).isDirectory() ? null : fail("directory-missing");
  } catch (e) {
    return fail(errorCode(e) === "ENOENT" ? "directory-missing" : "write-failed");
  }
}

/** Step 3: null when `path` is a regular file, or a symbolic link to one. Opens nothing. */
function checkStoreFile(path: string): Failure | null {
  try {
    return statSync(path).isFile() ? null : fail("store-unreadable");
  } catch (e) {
    return fail(errorCode(e) === "ENOENT" ? "store-missing" : "store-unreadable");
  }
}

/** The size of the database, as the current transaction sees it. */
function databaseSize(db: DatabaseSync): { readonly pages: number; readonly bytes: number } {
  return db
    .prepare(
      "SELECT page_count AS pages, page_count * page_size AS bytes FROM pragma_page_count, pragma_page_size",
    )
    .get() as { pages: number; bytes: number };
}

/** The value of the `key-check` row, or undefined when the row or its table is missing. */
function readKeyCheck(db: DatabaseSync): unknown {
  const table = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'store_meta'")
    .get();
  if (table === undefined) return undefined;
  return db.prepare("SELECT value FROM store_meta WHERE name = ?").get(KEY_CHECK_NAME)?.value;
}

/** The findings of SQLite's integrity check: only "ok" when there is no fault. */
function integrityFindings(db: DatabaseSync): readonly string[] {
  const rows = db.prepare("PRAGMA integrity_check").all();
  return rows.map((row) => String(row.integrity_check));
}

function isSound(findings: readonly string[]): boolean {
  return findings.length === 1 && findings[0] === "ok";
}

/**
 * Reads the pages of the store that are in use into the cache of `db`, and returns null when all of them can be
 * read and are sound. `serialize()` copies a page that it cannot read as zeros, without an error, and in the last
 * page of a long document the check of the copy does not see that. After this it takes those pages from the
 * cache, so it reads none of them from the disk again. Throws on an SQLite error.
 */
function loadSoundPages(db: DatabaseSync, pages: number): Failure | null {
  db.exec(`PRAGMA cache_size = ${String(pages + SPARE_CACHE_PAGES)}`);
  let findings: readonly string[];
  try {
    findings = integrityFindings(db);
  } catch (e) {
    if (isCorrupt(e)) return fail("damaged");
    throw e;
  }
  if (isSound(findings)) return null;
  // If SQLite ever words this in another way, the result is `damaged`: still no backup.
  return fail(findings.some((f) => UNREAD_PAGE.test(f)) ? "store-unreadable" : "damaged");
}

/** Steps 4.1 to 4.4, inside the read transaction of `db`. Throws on an SQLite error. */
function copyInTransaction(
  db: DatabaseSync,
  keyCheckSubkey: Buffer,
  maxStoreBytes: number,
): MoneyResult<Uint8Array, StoreBackupError> {
  const found = readUserVersion(db);
  if (found < 1) return fail("not-a-store");
  if (found > SUPPORTED_SCHEMA_VERSION)
    return {
      ok: false,
      error: { kind: "schema-too-new", found, supported: SUPPORTED_SCHEMA_VERSION },
    };
  const size = databaseSize(db);
  if (size.bytes > maxStoreBytes) return fail("store-too-large");
  const keyCheck = readKeyCheck(db);
  if (keyCheck === undefined) return fail("not-a-store");
  if (!opensKeyCheck(keyCheckSubkey, keyCheck)) return fail("wrong-key");
  return loadSoundPages(db, size.pages) ?? { ok: true, value: db.serialize() };
}

/** Steps 4 and 5: one state of the store, as the bytes of its database. The connection is closed on return. */
function copyStore(
  path: string,
  storeKey: Uint8Array,
  busyTimeoutMs: number,
  maxStoreBytes: number,
): MoneyResult<Uint8Array, StoreBackupError> {
  const { keyCheck } = deriveSubkeys(storeKey);
  try {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      // Checked by the caller as an integer that SQLite takes; PRAGMA takes no bound parameter.
      db.exec(`PRAGMA busy_timeout = ${String(busyTimeoutMs)}`);
      // The first read takes the lock, and all reads up to `close` see the same state.
      db.exec("BEGIN");
      return copyInTransaction(db, keyCheck, maxStoreBytes);
    } finally {
      db.close();
    }
  } catch {
    return fail("store-unreadable");
  }
}

/** Step 6: whether SQLite finds no fault in the copy. It is read in memory and not changed. */
function isIntact(database: Uint8Array): boolean {
  try {
    const db = new DatabaseSync(":memory:");
    try {
      db.deserialize(database);
      return isSound(integrityFindings(db));
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}

/** Whether anything has the name `path`, a symbolic link without a target included. */
function isTaken(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (e) {
    if (errorCode(e) === "ENOENT") return false;
    throw e;
  }
}

/** Flushes the directory, so that the new name is on the disk too. Some file systems do not support it. */
function flushDirectory(path: string): void {
  try {
    const fd = openSync(path, "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    // ignored (SPEC step 8): the backup itself is complete and flushed
  }
}

/** Seals `database` into the new, empty file `fd`, flushes and closes it. Returns the size in bytes. */
function writeSealed(fd: number, backupSubkey: Buffer, database: Uint8Array): number {
  try {
    let bytes = 0;
    for (const part of sealBackup(backupSubkey, database)) {
      // With a descriptor, `writeFileSync` writes on from the current position, and all of the part.
      writeFileSync(fd, part);
      bytes += part.length;
    }
    fsyncSync(fd);
    return bytes;
  } finally {
    closeSync(fd);
  }
}

/** Steps 7 to 9: writes `<name>.enc` in `dir` through a temporary file. Never replaces a file. */
function writeBackupFile(
  dir: string,
  name: string,
  backupSubkey: Buffer,
  database: Uint8Array,
): MoneyResult<StoreBackup, StoreBackupError> {
  const fileName = `${name}.enc`;
  const path = join(dir, fileName);
  const temporary = join(dir, `.${name}.tmp`);
  let fd: number;
  try {
    fd = openSync(temporary, "wx", FILE_MODE);
  } catch (e) {
    return fail(errorCode(e) === "EEXIST" ? "already-exists" : "write-failed");
  }
  // From here on the temporary file is this call's own, so an error removes it.
  let failure: Failure;
  try {
    const bytes = writeSealed(fd, backupSubkey, database);
    if (!isTaken(path)) {
      renameSync(temporary, path);
      flushDirectory(dir);
      return { ok: true, value: { fileName, bytes } };
    }
    failure = fail("already-exists");
  } catch {
    failure = fail("write-failed");
  }
  try {
    rmSync(temporary, { force: true });
  } catch {
    // the result already says why there is no backup
  }
  return failure;
}

/** The name of the backup of `now` without an extension: UTC, cut to whole seconds. */
function backupName(now: Date): string {
  const [seconds = ""] = now.toISOString().split(".");
  return `store-backup-${seconds.replace(/[-:]/g, "")}Z`;
}

/** Writes one encrypted copy of the store file to `backupDir`. Never changes the store or an existing backup. */
// eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
export async function writeStoreBackup(
  options: StoreBackupOptions,
): Promise<MoneyResult<StoreBackup, StoreBackupError>> {
  const { storePath, storeKey, backupDir, backupKey, now, busyTimeoutMs, maxStoreBytes } = options;
  checkAbsolutePath(storePath, "storePath");
  checkAbsolutePath(backupDir, "backupDir");
  checkKey(storeKey, KEY_BYTES, "storeKey");
  checkKey(backupKey, KEY_BYTES, "backupKey");
  checkBackupTime(now);
  checkBusyTimeout(busyTimeoutMs);
  checkMaxStoreBytes(maxStoreBytes);

  // Nothing below waits, so the caller can overwrite its keys as soon as it has the promise.
  if (timingSafeEqual(storeKey, backupKey)) return fail("same-key");
  const unusable = checkDirectory(backupDir) ?? checkStoreFile(storePath);
  if (unusable !== null) return unusable;
  const copy = copyStore(storePath, storeKey, busyTimeoutMs, maxStoreBytes);
  if (!copy.ok) return copy;
  if (!isIntact(copy.value)) return fail("damaged");
  return writeBackupFile(backupDir, backupName(now), deriveBackupSubkey(backupKey), copy.value);
}
