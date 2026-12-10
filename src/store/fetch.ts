// fetchWithholdingTables (SPEC.md § Withholding tables › Rules › Fetch): skip when a valid copy is
// present; otherwise download, verify in memory, and only then write atomically (temporary file in
// dir, flushed, renamed over the target). A failed fetch leaves the target and dir as they were.
import { randomUUID } from "node:crypto";
import { mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { checkDir, checkOptions, checkSource, withholdingTablesPath } from "./args.js";
import { download } from "./download.js";
import { loadVerified } from "./load.js";
import type { FetchTablesOptions, PinnedTablesSource, TablesResult } from "./types.js";
import { verifyChecked } from "./verify.js";

/** Mode of a directory the fetch creates, and of the stored file (SPEC). */
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

/** Writes `bytes` to `target` through a temporary file in `dir`; false on any file-system error. */
async function writeAtomically(
  dir: string,
  target: string,
  year: number,
  bytes: Uint8Array,
): Promise<boolean> {
  const tmp = join(dir, `.withholding-tables-${String(year)}.${randomUUID()}.tmp`);
  let created = false;
  let renamed = false;
  try {
    await mkdir(dir, { recursive: true, mode: DIR_MODE });
    const handle = await open(tmp, "wx", FILE_MODE);
    created = true;
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(tmp, target);
    renamed = true;
    return true;
  } catch {
    // The error message is dropped; the caller reports write-failed with the target path.
    return false;
  } finally {
    if (created && !renamed) await rm(tmp, { force: true }).catch(() => undefined);
  }
}

/** Downloads, verifies and stores the zip for `source.year` in `dir`, unless a valid copy is already there. */
export async function fetchWithholdingTables(
  dir: string,
  source: PinnedTablesSource,
  options: FetchTablesOptions,
): Promise<
  TablesResult<{ readonly status: "fetched" | "already-present"; readonly path: string }>
> {
  const invalid = checkDir(dir) ?? checkSource(source);
  if (invalid !== null) return { ok: false, error: invalid };
  checkOptions(options);

  const path = withholdingTablesPath(dir, source.year);
  if ((await loadVerified(path, source)).ok)
    return { ok: true, value: { status: "already-present", path } };

  const downloaded = await download(source, options);
  if (!downloaded.ok) return downloaded;
  const verified = verifyChecked(downloaded.bytes, source);
  if (!verified.ok) return verified;

  if (!(await writeAtomically(dir, path, source.year, downloaded.bytes)))
    return { ok: false, error: { kind: "write-failed", year: source.year, path } };
  return { ok: true, value: { status: "fetched", path } };
}
