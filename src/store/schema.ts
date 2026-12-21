// Schema of the store database (SPEC.md § Schema, ADR 0011). Forward-only migrations; each runs in
// one transaction together with the `user_version` update.
import type { DatabaseSync } from "node:sqlite";
import { KEY_CHECK_AAD, KEY_CHECK_PLAINTEXT, sealBlob } from "./seal.js";

/** Highest schema version this code knows (a format version, not a financial value). */
export const SUPPORTED_SCHEMA_VERSION = 2;

/** Schema version written by migration 1. */
const MIGRATION_1_VERSION = 1;
/** Schema version written by migration 2 (T061, § Pushed lists). */
const MIGRATION_2_VERSION = 2;

/** `store_meta` name of the sealed key check. */
export const KEY_CHECK_NAME = "key-check";

const MIGRATION_1_SQL = `
CREATE TABLE store_meta (name TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID;
CREATE TABLE scenarios (
  id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
`;

const MIGRATION_2_SQL = `
CREATE TABLE pushed_lists (account_id TEXT PRIMARY KEY, document BLOB NOT NULL) WITHOUT ROWID;
`;

export function readUserVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number } | undefined;
  return row?.user_version ?? 0;
}

export function countTables(db: DatabaseSync): number {
  const row = db.prepare("SELECT count(*) AS n FROM sqlite_master").get() as { n: number };
  return row.n;
}

/**
 * Runs migration 1 on an empty database inside `BEGIN IMMEDIATE`. If another connection migrated
 * meanwhile (version no longer 0 or tables present), it commits nothing and returns. Rolls back and
 * rethrows on any error.
 */
export function runMigration1(db: DatabaseSync, keyCheckSubkey: Buffer): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (readUserVersion(db) !== 0 || countTables(db) !== 0) {
      db.exec("ROLLBACK");
      return;
    }
    db.exec(MIGRATION_1_SQL);
    const blob = sealBlob(keyCheckSubkey, Buffer.from(KEY_CHECK_PLAINTEXT, "utf8"), KEY_CHECK_AAD);
    db.prepare("INSERT INTO store_meta (name, value) VALUES (?, ?)").run(KEY_CHECK_NAME, blob);
    db.exec(`PRAGMA user_version = ${String(MIGRATION_1_VERSION)}`);
    db.exec("COMMIT");
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  }
}

/**
 * Runs migration 2 (the table `pushed_lists`) on a version-1 database inside `BEGIN IMMEDIATE`. If
 * another connection migrated meanwhile (version no longer 1), it commits nothing and returns. Rolls
 * back and rethrows on any error.
 */
export function runMigration2(db: DatabaseSync): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (readUserVersion(db) !== MIGRATION_1_VERSION) {
      db.exec("ROLLBACK");
      return;
    }
    db.exec(MIGRATION_2_SQL);
    db.exec(`PRAGMA user_version = ${String(MIGRATION_2_VERSION)}`);
    db.exec("COMMIT");
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  }
}
