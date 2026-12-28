// `restoreStoreBackup` (SPEC.md § Restore, T116, ADR 0022): a store file from a backup, only where nothing exists.
// The whole backup is checked in memory before anything gets the name of the store. No error carries a path, key or
// library message; nothing here logs.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { closeSync, fsyncSync, linkSync, openSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { MoneyResult } from "../core/index.js";
import { checkAbsolutePath, checkKey, checkMaxStoreBytes } from "./args.js";
import { integrityFindings, isSound, readKeyCheck } from "./database.js";
import {
  directoryProblem,
  errorCode,
  FILE_MODE,
  flushDirectory,
  isTaken,
  readRegularFile,
} from "./files.js";
import { readUserVersion, SUPPORTED_SCHEMA_VERSION } from "./schema.js";
import {
  BACKUP_FORMAT_VERSION,
  BACKUP_OVERHEAD_BYTES,
  backupFormat,
  deriveBackupSubkey,
  deriveSubkeys,
  KEY_BYTES,
  openBackup,
  opensKeyCheck,
} from "./seal.js";
import type { StoreRestore, StoreRestoreError, StoreRestoreOptions } from "./types.js";

type SimpleKind = Exclude<StoreRestoreError["kind"], "format-too-new" | "schema-too-new">;
type Failure = { readonly ok: false; readonly error: StoreRestoreError };

function fail(kind: SimpleKind): Failure {
  return { ok: false, error: { kind } };
}

/** What SQLite adds to the path of a database for the names of its journals. */
const JOURNAL_SUFFIXES = ["-journal", "-wal", "-shm"] as const;

/** Random bytes in the name of the temporary file. */
const TEMPORARY_NAME_BYTES = 8;

/** Steps 2 and 3: null when `storePath` can get a new store. Opens nothing. */
function checkTarget(storePath: string): Failure | null {
  const noDirectory = directoryProblem(dirname(storePath));
  if (noDirectory !== null) return fail(noDirectory);
  try {
    if (isTaken(storePath)) return fail("already-exists");
    if (JOURNAL_SUFFIXES.some((suffix) => isTaken(`${storePath}${suffix}`)))
      return fail("journal-exists");
    return null;
  } catch {
    return fail("write-failed");
  }
}

/** Steps 4 to 6: the database in the backup file. Nothing of it is used before the tag has verified. */
async function readBackup(
  path: string,
  backupSubkey: Buffer,
  maxStoreBytes: number,
): Promise<MoneyResult<Buffer, StoreRestoreError>> {
  const file = await readRegularFile(path, maxStoreBytes + BACKUP_OVERHEAD_BYTES);
  if (typeof file === "string") return fail(`backup-${file}`);
  const found = backupFormat(file);
  if (found === null) return fail("not-a-backup");
  if (found > BACKUP_FORMAT_VERSION)
    return {
      ok: false,
      error: { kind: "format-too-new", found, supported: BACKUP_FORMAT_VERSION },
    };
  const database = openBackup(backupSubkey, file);
  return database === null ? fail("backup-not-opened") : { ok: true, value: database };
}

/** The `user_version` of `database`, loaded into the empty `db`, or null when SQLite cannot read it. */
function loadVersion(db: DatabaseSync, database: Buffer): number | null {
  try {
    db.deserialize(database);
    return readUserVersion(db);
  } catch {
    return null;
  }
}

/** Steps 7.2 and 7.3, for a database of a version that this code knows. */
function checkStore(db: DatabaseSync, keyCheckSubkey: Buffer): Failure | null {
  try {
    const keyCheck = readKeyCheck(db);
    if (keyCheck === undefined) return fail("not-a-store");
    if (!opensKeyCheck(keyCheckSubkey, keyCheck)) return fail("wrong-store-key");
    return isSound(integrityFindings(db)) ? null : fail("damaged");
  } catch {
    return fail("damaged");
  }
}

/** Step 7: null when `database` is a sound store of `storeKey`. It is read in memory and not changed. */
function checkContent(database: Buffer, keyCheckSubkey: Buffer): Failure | null {
  if (database.length === 0) return fail("not-a-store");
  try {
    const db = new DatabaseSync(":memory:");
    try {
      const found = loadVersion(db, database);
      if (found === null || found < 1) return fail("not-a-store");
      if (found > SUPPORTED_SCHEMA_VERSION)
        return {
          ok: false,
          error: { kind: "schema-too-new", found, supported: SUPPORTED_SCHEMA_VERSION },
        };
      return checkStore(db, keyCheckSubkey);
    } finally {
      db.close();
    }
  } catch {
    // SQLite itself failed to open or close the database in memory: nothing is restored unchecked
    return fail("damaged");
  }
}

/** Writes `database` into the new, empty file `fd`, flushes and closes it. */
function writeAndClose(fd: number, database: Buffer): void {
  try {
    writeFileSync(fd, database);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Removes the temporary file of this call. An error is ignored: it does not change the result. */
function removeTemporary(path: string): void {
  try {
    rmSync(path, { force: true });
  } catch {
    // the store is complete, or the result already says why there is none
  }
}

/** Steps 8 to 10: writes `database` to `storePath` through a temporary file. Never replaces a file. */
function writeStoreFile(
  storePath: string,
  database: Buffer,
): MoneyResult<StoreRestore, StoreRestoreError> {
  const dir = dirname(storePath);
  const random = randomBytes(TEMPORARY_NAME_BYTES).toString("hex");
  const temporary = join(dir, `.store-restore-${random}.tmp`);
  let fd: number;
  try {
    fd = openSync(temporary, "wx", FILE_MODE);
  } catch {
    return fail("write-failed");
  }
  // From here on the temporary file is this call's own, so it is removed in every case.
  try {
    writeAndClose(fd, database);
    // A link and not a rename: it fails when anything has the name by now, so no file is ever replaced.
    linkSync(temporary, storePath);
  } catch (e) {
    removeTemporary(temporary);
    return fail(errorCode(e) === "EEXIST" ? "already-exists" : "write-failed");
  }
  removeTemporary(temporary);
  flushDirectory(dir);
  return { ok: true, value: { bytes: database.length } };
}

/** Makes the store file `storePath` from a backup. Never replaces a file and never changes the backup. */
export async function restoreStoreBackup(
  options: StoreRestoreOptions,
): Promise<MoneyResult<StoreRestore, StoreRestoreError>> {
  const { backupPath, storePath, backupKey, storeKey, maxStoreBytes } = options;
  checkAbsolutePath(backupPath, "backupPath");
  checkAbsolutePath(storePath, "storePath");
  checkKey(backupKey, KEY_BYTES, "backupKey");
  checkKey(storeKey, KEY_BYTES, "storeKey");
  checkMaxStoreBytes(maxStoreBytes);

  if (timingSafeEqual(backupKey, storeKey)) return fail("same-key");
  // Both keys are used up before the first wait, so the caller can overwrite them once it has the promise.
  const backupSubkey = deriveBackupSubkey(backupKey);
  const { keyCheck } = deriveSubkeys(storeKey);

  const unusable = checkTarget(storePath);
  if (unusable !== null) return unusable;
  const backup = await readBackup(backupPath, backupSubkey, maxStoreBytes);
  if (!backup.ok) return backup;
  return checkContent(backup.value, keyCheck) ?? writeStoreFile(storePath, backup.value);
}
