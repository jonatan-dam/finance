// Shared transaction helpers of the store repositories (SPEC.md § Scenarios › Rules › Repository
// calls; § Pushed lists › Calls). Each call is one SQLite transaction; every database or crypto
// failure becomes `{ kind: "storage" }` with no library message.
import type { DatabaseSync } from "node:sqlite";
import type { MoneyResult } from "../core/index.js";
import { type ImportSubkeys, openBlob } from "./seal.js";
import type { RepositoryError } from "./types.js";

/** Shared state of one open store; `closed` is set by `Store.close`. */
export type StoreState = {
  readonly db: DatabaseSync;
  readonly scenarioKey: Buffer;
  readonly pushedListKey: Buffer;
  readonly importKeys: ImportSubkeys;
  readonly consentKey: Buffer;
  readonly sentAlertsKey: Buffer;
  readonly loanBalanceKey: Buffer;
  readonly investmentEntryKey: Buffer;
  readonly maxScenarioBytes: number;
  closed: boolean;
};

export type R<T> = MoneyResult<T, RepositoryError>;

type Failure = { readonly ok: false; readonly error: RepositoryError };

/** A fresh error result on every call. */
export function fail(kind: RepositoryError["kind"]): Failure {
  return { ok: false, error: { kind } };
}

/** Thrown inside a call to end it with `storage` (never leaves the store). */
export class StorageFailure extends Error {}

/** A revision or number read from a row; anything but a safe integer of at least 1 throws. */
export function storedNumber(n: unknown): number {
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 1) throw new StorageFailure();
  return n;
}

/** The number after `n`; above `Number.MAX_SAFE_INTEGER` it throws, which gives `storage`. */
export function nextNumber(n: number): number {
  const next = n + 1;
  if (!Number.isSafeInteger(next)) throw new StorageFailure();
  return next;
}

/**
 * The JSON value of a sealed document. A blob that is not bytes or does not open, or a text that is not
 * UTF-8 or not JSON, throws `StorageFailure`; the cases are not distinguished.
 */
export function openJson(key: Buffer, blob: unknown, aad: Buffer): unknown {
  if (!(blob instanceof Uint8Array)) throw new StorageFailure();
  const plain = openBlob(key, blob, aad);
  if (plain === null) throw new StorageFailure();
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain)) as unknown;
  } catch {
    throw new StorageFailure();
  } finally {
    plain.fill(0);
  }
}

/** Runs `f`, which makes a single query, in a read; any error gives `storage`. */
export function read<T>(state: StoreState, f: (db: DatabaseSync) => R<T>): R<T> {
  if (state.closed) return fail("storage");
  try {
    return f(state.db);
  } catch {
    return fail("storage");
  }
}

/** Runs `f` inside `begin … COMMIT`; an error result or a throw rolls back. */
function transaction<T>(
  state: StoreState,
  begin: "BEGIN" | "BEGIN IMMEDIATE",
  f: (db: DatabaseSync) => R<T>,
): R<T> {
  if (state.closed) return fail("storage");
  const db = state.db;
  try {
    db.exec(begin);
    const result = f(db);
    db.exec(result.ok ? "COMMIT" : "ROLLBACK");
    return result;
  } catch {
    try {
      if (db.isOpen && db.isTransaction) db.exec("ROLLBACK");
    } catch {
      // nothing more to undo; the call already fails with storage
    }
    return fail("storage");
  }
}

/** Runs `f` in one read transaction, so that all its queries see the same state of the file. */
export function readTransaction<T>(state: StoreState, f: (db: DatabaseSync) => R<T>): R<T> {
  return transaction(state, "BEGIN", f);
}

/** Runs `f` in one write transaction, which takes the write lock before `f` reads anything. */
export function write<T>(state: StoreState, f: (db: DatabaseSync) => R<T>): R<T> {
  return transaction(state, "BEGIN IMMEDIATE", f);
}
