// Argument checks of the withholding-table functions (SPEC.md § Withholding tables › Rules ›
// Arguments). Order: dir (load, fetch), then source fields in type order, then options (fetch).
import { isAbsolute, join } from "node:path";
import type { FetchTablesOptions, PinnedTablesSource, TablesError } from "./types.js";

/**
 * Input sanity range of an income year, the same range as config `tax.income_year` (SPEC). Kept here
 * because config does not export its bounds and store may import only `src/config/index.ts`. Not a
 * rate, limit or tax value.
 */
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

/** 64 lowercase hex digits (SPEC). */
const SHA256_HEX = /^[0-9a-f]{64}$/;

/** Path of the stored zip for `year` inside `dir`: `<dir>/withholding-tables-<year>.zip`. Pure; does not touch disk. */
export function withholdingTablesPath(dir: string, year: number): string {
  return join(dir, `withholding-tables-${String(year)}.zip`);
}

/** `invalid-dir` unless `dir` is absolute with no `..` segment. */
export function checkDir(dir: string): TablesError | null {
  if (typeof dir !== "string" || !isAbsolute(dir)) return { kind: "invalid-dir" };
  if (dir.split(/[/\\]/).includes("..")) return { kind: "invalid-dir" };
  return null;
}

function isPositiveSafeInteger(n: unknown): boolean {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0;
}

function isHttpsUrlWithoutUserInfo(s: unknown): boolean {
  if (typeof s !== "string") return false;
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.username === "" && url.password === "";
}

function isSafeEntryName(s: unknown): boolean {
  return typeof s === "string" && s.length > 0 && !/[/\\\0]/.test(s);
}

function isSha256Hex(s: unknown): boolean {
  return typeof s === "string" && SHA256_HEX.test(s);
}

/** `invalid-source` naming the first bad field in type order, or null. */
export function checkSource(source: PinnedTablesSource): TablesError | null {
  const checks: readonly [keyof PinnedTablesSource, (v: unknown) => boolean][] = [
    [
      "year",
      (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= MIN_YEAR && v <= MAX_YEAR,
    ],
    ["url", isHttpsUrlWithoutUserInfo],
    ["zipSha256", isSha256Hex],
    ["zipBytes", isPositiveSafeInteger],
    ["entryName", isSafeEntryName],
    ["entrySha256", isSha256Hex],
    ["entryBytes", isPositiveSafeInteger],
  ];
  for (const [field, ok] of checks)
    if (!ok(source[field])) return { kind: "invalid-source", field };
  return null;
}

/** Throws `RangeError` for a bad `timeoutMs` or `maxRedirects` (programmer errors). */
export function checkOptions(options: FetchTablesOptions): void {
  if (!isPositiveSafeInteger(options.timeoutMs))
    throw new RangeError("timeoutMs must be a positive safe integer");
  const max = options.maxRedirects;
  if (!(typeof max === "number" && Number.isSafeInteger(max) && max >= 0))
    throw new RangeError("maxRedirects must be a non-negative safe integer");
}
