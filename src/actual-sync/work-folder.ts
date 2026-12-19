// The private folder for the unencrypted budget copy of one run (SPEC.md § The client › Work folder; ADR 0016).
// Failures are only ever a kind: no path and no system message leaves this file.
import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import type { WorkFolder, WorkFolderError, WorkFolderOptions, WorkFolderResult } from "./types.js";

/** Any access for the group or other users. */
const ACCESS_FOR_OTHERS = 0o077;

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

// ---- Opening ----

/** Locks the work directory, deletes what crashed runs left, and creates an empty private folder. */
export function openWorkFolder(options: WorkFolderOptions): WorkFolderResult<WorkFolder> {
  const workDir = checkedWorkDir(options);
  if (workDir === null) return failure("work-folder");
  // The lock and the new folder follow in the next steps of T052.
  return failure("work-folder");
}
