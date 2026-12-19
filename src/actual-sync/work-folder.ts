// The private folder for the unencrypted budget copy of one run (SPEC.md § The client › Work folder; ADR 0016).
// Failures are only ever a kind: no path and no system message leaves this file.
import {
  accessSync,
  closeSync,
  constants,
  lstatSync,
  openSync,
  realpathSync,
  statSync,
} from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { WorkFolder, WorkFolderError, WorkFolderOptions, WorkFolderResult } from "./types.js";

/** Any access for the group or other users. */
const ACCESS_FOR_OTHERS = 0o077;
const LOCK_NAME = "actual-lock";
/** SQLite's result code for a lock that someone else has, and the bits of an extended code that hold it. */
const SQLITE_BUSY = 5;
const SQLITE_PRIMARY_CODE = 0xff;

const failure = (error: WorkFolderError): WorkFolderResult<never> => ({ ok: false, error });

// ---- Paths, repository and access (rules 1 to 3) ----

/** Whether `path` is `dir` or below it. Both are resolved; whole path segments are compared. */
function isInside(dir: string, path: string): boolean {
  return relative(dir, path).split(sep)[0] !== "..";
}

/** The resolved work directory, or null when rule 1, 2 or 3 fails. Changes nothing on disk. */
function checkedWorkDir({ workDir, repoDir }: WorkFolderOptions): string | null {
  // Checked on the text as given: resolving it would hide the segment.
  if (!isAbsolute(workDir) || !isAbsolute(repoDir) || workDir.split(sep).includes("..")) {
    return null;
  }
  try {
    const resolved = realpathSync(workDir);
    if (isInside(realpathSync(repoDir), resolved)) return null;
    const stat = statSync(resolved);
    return stat.isDirectory() && (stat.mode & ACCESS_FOR_OTHERS) === 0 ? resolved : null;
  } catch {
    return null;
  }
}

// ---- Lock (rule 4) ----

/** Creates an empty lock file when nothing is there. Never opens an existing one, nor follows a link. */
function createLockFile(path: string): void {
  if (lstatSync(path, { throwIfNoEntry: false })) return;
  try {
    closeSync(openSync(path, "wx", 0o600));
  } catch (e) {
    // Another run that starts at the same moment made it first: it is checked like any existing one.
    if (!(e instanceof Error && "code" in e && e.code === "EEXIST")) throw e;
  }
}

/**
 * Throws unless the lock file is an empty regular file that this user can read and write. Only then is it the
 * app's own, and can SQLite lock it: a file that is only readable gives no exclusive lock and no error.
 * It is not opened, because closing it again would drop a lock that this process has on it.
 */
function requireUsableLockFile(path: string): void {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size !== 0) throw new Error("not a lock file");
  accessSync(path, constants.R_OK | constants.W_OK);
}

const isBusy = (e: unknown): boolean =>
  e instanceof Error &&
  "errcode" in e &&
  typeof e.errcode === "number" &&
  (e.errcode & SQLITE_PRIMARY_CODE) === SQLITE_BUSY;

/** The connections that have a lock. Node.js may close one that nothing refers to, which would free the lock. */
const held = new Set<DatabaseSync>();

function closeQuietly(db: DatabaseSync): void {
  try {
    db.close();
  } catch {
    // Nothing to do: the end of the program frees the lock as well.
  }
}

/** Gives up the lock; the only place that does. */
function release(lock: DatabaseSync): void {
  held.delete(lock);
  closeQuietly(lock);
}

/** Takes the lock of the work directory without waiting. The lock file stays empty. */
function takeLock(workDir: string): WorkFolderResult<DatabaseSync> {
  const path = join(workDir, LOCK_NAME);
  let db: DatabaseSync | undefined;
  try {
    createLockFile(path);
    requireUsableLockFile(path);
    db = new DatabaseSync(path, { timeout: 0 });
    // Keeps the journal off the disk; must come before the transaction.
    db.exec("PRAGMA journal_mode = MEMORY");
    db.exec("BEGIN EXCLUSIVE");
  } catch (e) {
    if (db) closeQuietly(db);
    return failure(isBusy(e) ? "busy" : "work-folder");
  }
  held.add(db);
  return { ok: true, value: db };
}

// ---- Opening ----

/** Locks the work directory, deletes what crashed runs left, and creates an empty private folder. */
export function openWorkFolder(options: WorkFolderOptions): WorkFolderResult<WorkFolder> {
  const workDir = checkedWorkDir(options);
  if (workDir === null) return failure("work-folder");
  const lock = takeLock(workDir);
  if (!lock.ok) return lock;
  // The new folder follows in the next step of T052.
  release(lock.value);
  return failure("work-folder");
}
