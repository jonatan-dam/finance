// `createAccessLinkFile` (SPEC.md § Access link file, T032). The link is a secret until it is used, so
// neither it nor the path appears in an error, and nothing here logs.
import { randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { MoneyResult } from "../core/index.js";
import { checkAbsolutePath } from "./args.js";
import type { AccessLinkFile, AccessLinkFileError } from "./types.js";

/** Modes of a directory and a file that `write` creates (SPEC). */
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

/** One access link (SPEC rule 1). Without the `m` flag, `$` matches only at the very end. */
const ACCESS_LINK = /^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/login\?token=[A-Za-z0-9_-]{43}$/;

/** More bytes than any link file has, so a longer file is never taken for one. */
const READ_BYTES = 128;

type Outcome = MoneyResult<null, AccessLinkFileError>;

const DONE: Outcome = { ok: true, value: null };

function fail(kind: AccessLinkFileError["kind"]): Outcome {
  return { ok: false, error: { kind } };
}

const errorCode = (e: unknown): string | undefined => (e as NodeJS.ErrnoException).code;

/**
 * The first bytes of the regular file at `path`, or null when something else is there. Throws the
 * file-system error when it cannot be read. Never follows a symbolic link and never blocks on a pipe.
 */
function readStart(path: string): string | null {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!fstatSync(fd).isFile()) return null;
    const bytes = Buffer.alloc(READ_BYTES);
    let length = 0;
    while (length < READ_BYTES) {
      const count = readSync(fd, bytes, length, READ_BYTES - length, null);
      if (count === 0) break;
      length += count;
    }
    // One character per byte, so the decoding cannot turn other bytes into a link.
    return bytes.toString("latin1", 0, length);
  } finally {
    closeSync(fd);
  }
}

/** SPEC rule 2: nothing at the path, or a regular file with exactly one access link and a line break. */
function isReplaceable(path: string): boolean {
  try {
    const content = readStart(path);
    return content?.endsWith("\n") === true && ACCESS_LINK.test(content.slice(0, -1));
  } catch (e) {
    return errorCode(e) === "ENOENT";
  }
}

/** Writes through a new temporary file in the same directory; throws on any file-system error. */
function replaceFile(path: string, content: string): void {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true, mode: DIR_MODE });
  const temporary = join(dir, `.access-link.${randomUUID()}.tmp`);
  const fd = openSync(temporary, "wx", FILE_MODE);
  try {
    try {
      writeFileSync(fd, content);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, path);
  } catch (e) {
    rmSync(temporary, { force: true });
    throw e;
  }
}

/** Returns the access-link file at `path` (absolute, no `..` segment); touches no disk until called. */
export function createAccessLinkFile(options: { readonly path: string }): AccessLinkFile {
  checkAbsolutePath(options.path, "path");
  const { path } = options;
  /** The whole content of the last successful write. */
  let written: string | null = null;

  return {
    write(link) {
      if (!ACCESS_LINK.test(link)) throw new RangeError("link must be an access link");
      if (!isReplaceable(path)) return fail("not-replaceable");
      const content = `${link}\n`;
      try {
        replaceFile(path, content);
      } catch {
        return fail("io-failed");
      }
      written = content;
      return DONE;
    },
    remove() {
      if (written === null) return DONE;
      try {
        if (readStart(path) === written) unlinkSync(path);
        return DONE;
      } catch (e) {
        // ENOENT: the file is gone already. ELOOP: a symbolic link, which is not this object's file.
        return ["ENOENT", "ELOOP"].includes(errorCode(e) ?? "") ? DONE : fail("io-failed");
      }
    },
  };
}
