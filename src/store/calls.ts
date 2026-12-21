// Shared transaction helpers of the store repositories (SPEC.md § Scenarios › Rules › Repository
// calls; § Pushed lists › Calls). Each call is one SQLite transaction; every database or crypto
// failure becomes `{ kind: "storage" }` with no library message.
import type { DatabaseSync } from "node:sqlite";
import type { MoneyResult } from "../core/index.js";
import type { RepositoryError } from "./types.js";

/** Shared state of one open store; `closed` is set by `Store.close`. */
export type StoreState = {
  readonly db: DatabaseSync;
  readonly scenarioKey: Buffer;
  readonly pushedListKey: Buffer;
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

/** Runs `f` in a read; any error gives `storage`. */
export function read<T>(state: StoreState, f: (db: DatabaseSync) => R<T>): R<T> {
  if (state.closed) return fail("storage");
  try {
    return f(state.db);
  } catch {
    return fail("storage");
  }
}

/** Runs `f` inside `BEGIN IMMEDIATE … COMMIT`; an error result or a throw rolls back. */
export function write<T>(state: StoreState, f: (db: DatabaseSync) => R<T>): R<T> {
  if (state.closed) return fail("storage");
  const db = state.db;
  try {
    db.exec("BEGIN IMMEDIATE");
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
