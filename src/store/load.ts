// loadWithholdingTables (SPEC.md § Withholding tables › Rules › Load). Reads only: never creates,
// changes or deletes a file or directory, and never calls the network.
import { readFile } from "node:fs/promises";
import { checkDir, checkSource, withholdingTablesPath } from "./args.js";
import type { PinnedTablesSource, TablesResult } from "./types.js";
import { verifyChecked } from "./verify.js";

function errorCode(e: unknown): unknown {
  return typeof e === "object" && e !== null && "code" in e ? e.code : undefined;
}

/** Reads and verifies the zip at `path` for an already validated source. */
export async function loadVerified(
  path: string,
  source: PinnedTablesSource,
): Promise<TablesResult<string>> {
  let bytes: Buffer;
  try {
    bytes = await readFile(path);
  } catch (e) {
    // The error message is dropped; only the kind, year and path are returned.
    const kind = errorCode(e) === "ENOENT" ? "missing" : "unreadable";
    return { ok: false, error: { kind, year: source.year, path } };
  }
  return verifyChecked(bytes, source);
}

/** Reads the stored zip for `source.year` from `dir`, verifies it and returns the entry as text; no network, never writes. */
export async function loadWithholdingTables(
  dir: string,
  source: PinnedTablesSource,
): Promise<TablesResult<string>> {
  const invalid = checkDir(dir) ?? checkSource(source);
  if (invalid !== null) return { ok: false, error: invalid };
  return loadVerified(withholdingTablesPath(dir, source.year), source);
}
