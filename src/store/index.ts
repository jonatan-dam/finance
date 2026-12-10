// Public API of src/store (SPEC.md). Withholding tables (T009): interface stubs until the implement phase.
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs; removed with the stubs */
import type { FetchTablesOptions, PinnedTablesSource, TablesResult } from "./types.js";

export type {
  FetchLike,
  FetchTablesOptions,
  PinnedTablesSource,
  TablesError,
  TablesPart,
  TablesResult,
} from "./types.js";

/** Path of the stored zip for `year` inside `dir`: `<dir>/withholding-tables-<year>.zip`. Pure; does not touch disk. */
export function withholdingTablesPath(_dir: string, _year: number): string {
  throw new Error("not implemented");
}

/** Checks zip bytes against `source` (sizes, both checksums, single entry) and returns the entry as text. Pure. */
export function verifyWithholdingZip(
  _bytes: Uint8Array,
  _source: PinnedTablesSource,
): TablesResult<string> {
  throw new Error("not implemented");
}

/** Reads the stored zip for `source.year` from `dir`, verifies it and returns the entry as text; no network, never writes. */
export function loadWithholdingTables(
  _dir: string,
  _source: PinnedTablesSource,
): Promise<TablesResult<string>> {
  throw new Error("not implemented");
}

/** Downloads, verifies and stores the zip for `source.year` in `dir`, unless a valid copy is already there. */
export function fetchWithholdingTables(
  _dir: string,
  _source: PinnedTablesSource,
  _options: FetchTablesOptions,
): Promise<
  TablesResult<{ readonly status: "fetched" | "already-present"; readonly path: string }>
> {
  throw new Error("not implemented");
}
