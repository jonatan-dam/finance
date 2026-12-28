// File helpers that the backup, the restore and the baseline share (SPEC.md § Backup, § Restore and § Scenarios ›
// Rules › Baseline). Internal to src/store. No result carries a path or a library message; nothing here logs.
import { closeSync, constants, fsyncSync, lstatSync, openSync, statSync } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";

/** Mode of a file that holds a store or a backup. */
export const FILE_MODE = 0o600;

/** Read chunk size in bytes (an I/O buffer size, not a financial value). */
const CHUNK_BYTES = 64 * 1024;

export const errorCode = (e: unknown): string | undefined => (e as NodeJS.ErrnoException).code;

/** Null when `path` is a directory, or a symbolic link to one; otherwise why nothing can be written there. */
export function directoryProblem(path: string): "directory-missing" | "write-failed" | null {
  try {
    return statSync(path).isDirectory() ? null : "directory-missing";
  } catch (e) {
    return errorCode(e) === "ENOENT" ? "directory-missing" : "write-failed";
  }
}

/** Whether anything has the name `path`, a symbolic link without a target included. */
export function isTaken(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (e) {
    if (errorCode(e) === "ENOENT") return false;
    throw e;
  }
}

/** Flushes the directory, so that a new name is on the disk too. Some file systems do not support it. */
export function flushDirectory(path: string): void {
  try {
    const fd = openSync(path, "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    // ignored (SPEC § Backup, step 8; § Restore, step 9): the file itself is complete and flushed
  }
}

/**
 * Reads until end of file or until more than `maxBytes` bytes were read, whichever comes first, so
 * at most `maxBytes + 1` bytes are kept. Buffers grow with the file, never to `maxBytes` up front.
 */
async function readUpTo(handle: FileHandle, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  while (total <= maxBytes) {
    const want = Math.min(CHUNK_BYTES, maxBytes + 1 - total);
    const chunk = Buffer.alloc(want);
    const { bytesRead } = await handle.read(chunk, 0, want, null);
    if (bytesRead === 0) break;
    chunks.push(chunk.subarray(0, bytesRead));
    total += bytesRead;
  }
  return Buffer.concat(chunks, total);
}

/**
 * The bytes of the regular file `path`, or why there are none. Read only: never follows a symbolic link as the
 * last path component, and never waits for a named pipe. The file is closed on return.
 */
export async function readRegularFile(
  path: string,
  maxBytes: number,
): Promise<Buffer | "missing" | "unreadable" | "too-large"> {
  let handle: FileHandle;
  try {
    // O_NONBLOCK: opening a named pipe must not wait for a writer (T076); `isFile()` refuses it below.
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    return errorCode(e) === "ENOENT" ? "missing" : "unreadable";
  }
  try {
    const st = await handle.stat();
    if (!st.isFile()) return "unreadable";
    if (st.size > maxBytes) return "too-large";
    const bytes = await readUpTo(handle, maxBytes);
    return bytes.length > maxBytes ? "too-large" : bytes;
  } catch {
    return "unreadable";
  } finally {
    try {
      await handle.close();
    } catch {
      // the result does not depend on close
    }
  }
}
