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

// ---- Scenarios and baseline (T015; SPEC.md § Scenarios › Rules › Arguments) ----
// Every message names the argument only, never its value.

/** Allowed scenario id (SPEC): lower-case letters, digits and `-`, 1–64 characters. */
const SCENARIO_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Throws `RangeError` unless `path` is an absolute path with no `..` segment. */
export function checkAbsolutePath(path: unknown, name: string): void {
  if (typeof path !== "string" || !isAbsolute(path) || path.split(/[/\\]/).includes(".."))
    throw new RangeError(`${name} must be an absolute path without '..' segments`);
}

/** Throws `RangeError` unless `key` is a `Uint8Array` of `bytes` bytes. The message names the argument `name`. */
export function checkKey(key: unknown, bytes: number, name = "key"): void {
  if (!(key instanceof Uint8Array) || key.length !== bytes)
    throw new RangeError(`${name} must be a Uint8Array of ${String(bytes)} bytes`);
}

export function checkNonNegativeSafeInteger(n: unknown, name: string): void {
  if (!(typeof n === "number" && Number.isSafeInteger(n) && n >= 0))
    throw new RangeError(`${name} must be a non-negative safe integer`);
}

/**
 * Largest `PRAGMA busy_timeout` that SQLite takes, in milliseconds. SQLite ignores a larger one without
 * an error, so the store would not wait for a lock at all. A technical constant of SQLite, not config
 * and not a fact (T076).
 */
const MAX_BUSY_TIMEOUT_MS = 2_147_483_647;

/** Throws `RangeError` unless `n` is an integer from 0 to `MAX_BUSY_TIMEOUT_MS`. */
export function checkBusyTimeout(n: unknown): void {
  if (!(typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= MAX_BUSY_TIMEOUT_MS))
    throw new RangeError(
      `busyTimeoutMs must be an integer from 0 to ${String(MAX_BUSY_TIMEOUT_MS)}`,
    );
}

/**
 * Largest store that a backup copies and a restore writes, in bytes (1 GiB), because it is held in memory
 * (§ Backup, T115; § Restore, T116). A technical constant, not config and not a fact.
 */
const MAX_STORE_BYTES = 1_073_741_824;

/** Throws `RangeError` unless `n` is an integer from 1 to `MAX_STORE_BYTES`. */
export function checkMaxStoreBytes(n: unknown): void {
  if (!(typeof n === "number" && Number.isSafeInteger(n) && n >= 1 && n <= MAX_STORE_BYTES))
    throw new RangeError(`maxStoreBytes must be an integer from 1 to ${String(MAX_STORE_BYTES)}`);
}

/** UTC years that the name of a backup can show in four digits (§ Backup). Technical bounds, not facts. */
const MIN_BACKUP_YEAR = 1970;
const MAX_BACKUP_YEAR = 9999;

/** Throws `RangeError` unless `now` is a valid `Date` in the UTC years 1970 to 9999. */
export function checkBackupTime(now: unknown): void {
  // An invalid date has the year NaN, which fails both comparisons.
  const year = now instanceof Date ? now.getUTCFullYear() : NaN;
  if (!(year >= MIN_BACKUP_YEAR && year <= MAX_BACKUP_YEAR))
    throw new RangeError(
      `now must be a valid Date in the UTC years ${String(MIN_BACKUP_YEAR)} to ${String(MAX_BACKUP_YEAR)}`,
    );
}

export function checkPositiveSafeInteger(n: unknown, name: string): void {
  if (!isPositiveSafeInteger(n)) throw new RangeError(`${name} must be a positive safe integer`);
}

export function checkScenarioId(id: unknown): void {
  if (typeof id !== "string" || !SCENARIO_ID.test(id))
    throw new RangeError("id must match ^[a-z0-9][a-z0-9-]{0,63}$");
}

export function checkRevision(revision: unknown): void {
  if (!isPositiveSafeInteger(revision))
    throw new RangeError("revision must be a safe integer of at least 1");
}

/** Account, bank and loan ids as in `src/config/SPEC.md` § Validation rules (T061, T065, T071, T128). */
const CONFIG_ID = /^[a-z0-9][a-z0-9-]*$/;

export function checkAccountId(accountId: unknown): asserts accountId is string {
  if (typeof accountId !== "string" || !CONFIG_ID.test(accountId))
    throw new RangeError("accountId must match ^[a-z0-9][a-z0-9-]*$");
}

export function checkBankId(bankId: unknown): asserts bankId is string {
  if (typeof bankId !== "string" || !CONFIG_ID.test(bankId))
    throw new RangeError("bankId must match ^[a-z0-9][a-z0-9-]*$");
}

export function checkLoanId(loanId: unknown): asserts loanId is string {
  // The type comes first: the pattern alone would accept a list that holds one valid id.
  if (typeof loanId !== "string" || !CONFIG_ID.test(loanId))
    throw new RangeError("loanId must match ^[a-z0-9][a-z0-9-]*$");
}

/** Throws `RangeError` unless `id` is a non-empty string without a lone surrogate (§ Import data). */
export function checkRecordId(id: unknown, name: string): asserts id is string {
  if (typeof id !== "string" || id === "" || !id.isWellFormed())
    throw new RangeError(`${name} must be a non-empty, well-formed string`);
}

/**
 * An array of strings in strictly ascending code-unit order (sorted, no repeats). Also used on stored lists
 * (§ Pushed lists, § Sent alerts). A hole reads as `undefined`, so it is refused.
 */
export function isAscendingStrings(list: unknown): list is readonly string[] {
  if (!Array.isArray(list)) return false;
  let previous: string | null = null;
  for (const item of list as readonly unknown[]) {
    if (typeof item !== "string") return false;
    if (previous !== null && !(previous < item)) return false;
    previous = item;
  }
  return true;
}

/** Throws `RangeError` unless `keys` is a valid list of alert keys (§ Sent alerts, T109). */
export function checkAlertKeys(keys: unknown): asserts keys is readonly string[] {
  if (!isAscendingStrings(keys))
    throw new RangeError("keys must be an array of strings in strictly ascending order");
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Throws `RangeError` unless `day` is a real calendar date as `YYYY-MM-DD` (§ Import data). The date is
 * written back and compared, because `Date` turns 30 February into a day in March.
 */
export function checkDay(day: unknown, name: string): asserts day is string {
  if (typeof day === "string" && DAY.test(day)) {
    const date = new Date(`${day}T00:00:00Z`);
    if (!Number.isNaN(date.getTime()) && date.toISOString().slice(0, day.length) === day) return;
  }
  throw new RangeError(`${name} must be a calendar date as YYYY-MM-DD`);
}

/**
 * `JSON.stringify(document)`, or a new `TypeError` with a fixed message if that throws or gives
 * `undefined`. The native error is never rethrown: its message can name property keys. `name` is the
 * argument that the message names.
 */
export function serialiseDocument(document: unknown, name = "document"): string {
  let text: string | undefined;
  try {
    text = JSON.stringify(document);
  } catch {
    text = undefined;
  }
  if (text === undefined) throw new TypeError(`${name} must be serialisable as JSON`);
  return text;
}

/**
 * The JSON text of each element of `documents`, in order (§ Investment entries, T137). Throws `TypeError` unless it
 * is an array of which every element can be written. The message never says which element was refused.
 */
export function serialiseDocuments(documents: unknown): string[] {
  if (!Array.isArray(documents)) throw new TypeError("documents must be an array");
  // Not `documents.map`, which skips a hole: here a hole reads as `undefined`, so it is refused.
  return Array.from(documents as readonly unknown[], (document) =>
    serialiseDocument(document, "documents"),
  );
}
