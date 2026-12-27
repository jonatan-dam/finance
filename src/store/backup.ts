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

/** The size of the database in bytes, as the current transaction sees it. */
function databaseBytes(db: DatabaseSync): number {
  const row = db
    .prepare("SELECT page_count * page_size AS bytes FROM pragma_page_count, pragma_page_size")
    .get() as { bytes: number };
  return row.bytes;
}

/** The value of the `key-check` row, or undefined when the row or its table is missing. */
function readKeyCheck(db: DatabaseSync): unknown {
  const table = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'store_meta'")
    .get();
  if (table === undefined) return undefined;
  return db.prepare("SELECT value FROM store_meta WHERE name = ?").get(KEY_CHECK_NAME)?.value;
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
  if (databaseBytes(db) > maxStoreBytes) return fail("store-too-large");
  const keyCheck = readKeyCheck(db);
  if (keyCheck === undefined) return fail("not-a-store");
  if (!opensKeyCheck(keyCheckSubkey, keyCheck)) return fail("wrong-key");
  return { ok: true, value: db.serialize() };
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
      const rows = db.prepare("PRAGMA integrity_check").all();
      return rows.length === 1 && rows[0]?.integrity_check === "ok";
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
