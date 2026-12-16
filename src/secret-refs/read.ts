// Reading one secret file (SPEC.md § Resolving references › Rules › Secret file). Read only, no cache.
import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import type { MoneyResult } from "../core/index.js";
import type { SecretError } from "./types.js";

/** Largest secret file (a technical limit, not a financial value). */
const MAX_SECRET_BYTES = 65_536;

/** Any access for other users, or write permission for the group. */
const FORBIDDEN_MODE = 0o027;

/** The form of config's secret references. Without the `m` flag, `$` matches only at the very end. */
const REFERENCE = /^secret:([a-z0-9][a-z0-9-]*)$/;

const BYTE_ORDER_MARK = "\ufeff";

type NamedKind = Exclude<SecretError["kind"], "invalid-ref">;

/** The secret's name, or null when `ref` does not have the form of a reference. */
export function nameIn(ref: string): string | null {
  return REFERENCE.exec(ref)?.[1] ?? null;
}

/** At most MAX_SECRET_BYTES + 1 bytes, so that a file that grows is caught too. */
function readBytes(fd: number): Buffer {
  const bytes = Buffer.alloc(MAX_SECRET_BYTES + 1);
  let length = 0;
  while (length < bytes.length) {
    const count = readSync(fd, bytes, length, bytes.length - length, null);
    if (count === 0) break;
    length += count;
  }
  return bytes.subarray(0, length);
}

/** The content of the file, or the rule that it breaks. The checks are on the open file, not on its path. */
function readChecked(path: string): Buffer | NamedKind {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable";
  }
  try {
    const status = fstatSync(fd);
    if (!status.isFile()) return "unreadable";
    if ((status.mode & FORBIDDEN_MODE) !== 0) return "permissions";
    if (status.size > MAX_SECRET_BYTES) return "too-large";
    const bytes = readBytes(fd);
    return bytes.length > MAX_SECRET_BYTES ? "too-large" : bytes;
  } catch {
    return "unreadable";
  } finally {
    closeSync(fd);
  }
}

/** The text of valid UTF-8 with no byte-order mark and no NUL, else null. */
function decode(bytes: Buffer): string | null {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return text.startsWith(BYTE_ORDER_MARK) || text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

/** The secret `name` in `dir` as text, without one trailing line break. */
export function readSecret(dir: string, name: string): MoneyResult<string, SecretError> {
  const fail = (kind: NamedKind): MoneyResult<string, SecretError> => ({
    ok: false,
    error: { kind, name },
  });
  const bytes = readChecked(join(dir, name));
  if (typeof bytes === "string") return fail(bytes);
  const text = decode(bytes);
  if (text === null) return fail("invalid-text");
  const value = text.replace(/\r?\n$/, "");
  return value === "" ? fail("empty") : { ok: true, value };
}
