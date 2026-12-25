// `createBaselineSource` (SPEC.md § Scenarios › Rules › Baseline, T015). Read only: never creates,
// writes, renames, deletes or changes the mode of anything, and never follows a symbolic link as
// the last path component. Nothing is cached between calls; nothing here logs.
import { constants } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import type { MoneyResult } from "../core/index.js";
import { checkAbsolutePath, checkPositiveSafeInteger } from "./args.js";
import type { BaselineReadError, BaselineSource, BaselineSourceOptions } from "./types.js";

type Read = MoneyResult<unknown, BaselineReadError>;

/** UTF-8 byte-order mark. */
const BOM = [0xef, 0xbb, 0xbf] as const;

function fail(kind: BaselineReadError["kind"]): Read {
  return { ok: false, error: { kind } };
}

/** Read chunk size in bytes (an I/O buffer size, not a financial value). */
const CHUNK_BYTES = 64 * 1024;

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

function parse(bytes: Buffer): Read {
  const hasBom =
    bytes.length >= 3 && bytes[0] === BOM[0] && bytes[1] === BOM[1] && bytes[2] === BOM[2];
  const body = hasBom ? bytes.subarray(BOM.length) : bytes;
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body);
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return fail("invalid-json");
  }
}

async function readBaseline(path: string, maxBytes: number): Promise<Read> {
  let handle: FileHandle;
  try {
    // O_NONBLOCK: opening a named pipe must not wait for a writer (T076); `isFile()` refuses it below.
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    return fail((e as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable");
  }
  let bytes: Buffer;
  try {
    const st = await handle.stat();
    if (!st.isFile() || st.size > maxBytes) return fail("unreadable");
    bytes = await readUpTo(handle, maxBytes);
    if (bytes.length > maxBytes) return fail("unreadable");
  } catch {
    return fail("unreadable");
  } finally {
    try {
      await handle.close();
    } catch {
      // the result does not depend on close
    }
  }
  return parse(bytes);
}

/** Returns a read-only baseline source for a plain JSON file; touches no disk until called. */
export function createBaselineSource(options: BaselineSourceOptions): BaselineSource {
  checkAbsolutePath(options.path, "path");
  checkPositiveSafeInteger(options.maxBytes, "maxBytes");
  const { path, maxBytes } = options;
  return () => readBaseline(path, maxBytes);
}
