// The secrets directory (SPEC.md § Resolving references › Rules › Directory). Read only.
import { realpathSync, statSync } from "node:fs";
import { isAbsolute, sep } from "node:path";
import type { MoneyResult } from "../core/index.js";
import type { SecretsDirError } from "./types.js";

/** Write permission for the group or for other users. */
const WRITABLE_BY_OTHERS = 0o022;

function fail(kind: SecretsDirError["kind"]): {
  readonly ok: false;
  readonly error: SecretsDirError;
} {
  return { ok: false, error: { kind } };
}

/** An absolute path with no `..` segment. `\` separates too, as in store's check of its paths. */
export function isPlainAbsolutePath(path: string): boolean {
  return isAbsolute(path) && !path.split(/[/\\]/).includes("..");
}

/** Whether `path` is `parent` or lies below it, by whole segments. Both are resolved paths. */
function isWithin(path: string, parent: string): boolean {
  return path === parent || path.startsWith(parent.endsWith(sep) ? parent : `${parent}${sep}`);
}

/**
 * The directory with every symbolic link resolved, when it may be used. Secrets are then read from the
 * resolved path, so a link that changes later cannot lead into the repository.
 */
export function checkDirectory(
  path: string | undefined,
  repoDir: string,
): MoneyResult<string, SecretsDirError> {
  if (path === undefined || path === "") return fail("not-configured");
  if (!isPlainAbsolutePath(path)) return fail("dir-invalid");
  try {
    const dir = realpathSync(path);
    const status = statSync(dir);
    if (!status.isDirectory()) return fail("dir-unreadable");
    // Its own try: a repository path that does not exist is not a missing secrets directory.
    let repo: string;
    try {
      repo = realpathSync(repoDir);
    } catch {
      return fail("dir-unreadable");
    }
    if (isWithin(dir, repo)) return fail("dir-in-repository");
    if ((status.mode & WRITABLE_BY_OTHERS) !== 0) return fail("dir-permissions");
    return { ok: true, value: dir };
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException;
    return fail(code === "ENOENT" ? "dir-not-found" : "dir-unreadable");
  }
}
