// Schema of the store database (SPEC.md § Schema, ADR 0011). Forward-only migrations; each runs in
// one transaction together with the `user_version` update.
import type { DatabaseSync } from "node:sqlite";
import { KEY_CHECK_AAD, KEY_CHECK_PLAINTEXT, sealBlob } from "./seal.js";

/** Highest schema version this code knows (a format version, not a financial value). */
export const SUPPORTED_SCHEMA_VERSION = 7;

/** Schema version written by migration 1. */
const MIGRATION_1_VERSION = 1;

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

const MIGRATION_3_SQL = `
CREATE TABLE import_accounts (
  account_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
CREATE TABLE import_records (
  account_id TEXT NOT NULL, record_key BLOB NOT NULL, document BLOB NOT NULL,
  PRIMARY KEY (account_id, record_key)
) WITHOUT ROWID;
CREATE TABLE raw_responses (
  account_id TEXT NOT NULL, number INTEGER NOT NULL CHECK (number >= 1), document BLOB NOT NULL,
  PRIMARY KEY (account_id, number)
);
CREATE TABLE import_events (
  account_id TEXT NOT NULL, number INTEGER NOT NULL CHECK (number >= 1), document BLOB NOT NULL,
  PRIMARY KEY (account_id, number)
) WITHOUT ROWID;
CREATE TABLE balances (
  account_id TEXT NOT NULL, day TEXT NOT NULL, document BLOB NOT NULL,
  PRIMARY KEY (account_id, day)
) WITHOUT ROWID;
`;

const MIGRATION_4_SQL = `
CREATE TABLE bank_consents (
  bank_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
`;

const MIGRATION_5_SQL = `
CREATE TABLE sent_alerts (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
`;

const MIGRATION_6_SQL = `
CREATE TABLE loan_balances (
  loan_id TEXT NOT NULL, number INTEGER NOT NULL CHECK (number >= 1), document BLOB NOT NULL,
  PRIMARY KEY (loan_id, number)
) WITHOUT ROWID;
`;

const MIGRATION_7_SQL = `
CREATE TABLE investment_entries (
  number INTEGER PRIMARY KEY CHECK (number >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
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
 * Runs `sql`, the migration from version `from` to the next one, inside `BEGIN IMMEDIATE`. If another
 * connection migrated meanwhile (version no longer `from`), it commits nothing and returns. Rolls back
 * and rethrows on any error.
 */
function migrate(db: DatabaseSync, from: number, sql: string): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (readUserVersion(db) !== from) {
      db.exec("ROLLBACK");
      return;
    }
    db.exec(sql);
    db.exec(`PRAGMA user_version = ${String(from + 1)}`);
    db.exec("COMMIT");
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  }
}

/** Migration 2, from version 1 (T061): the table `pushed_lists`. */
export function runMigration2(db: DatabaseSync): void {
  migrate(db, 1, MIGRATION_2_SQL);
}

/** Migration 3, from version 2 (T065): the five tables of the import data. */
export function runMigration3(db: DatabaseSync): void {
  migrate(db, 2, MIGRATION_3_SQL);
}

/** Migration 4, from version 3 (T071): the table `bank_consents`. */
export function runMigration4(db: DatabaseSync): void {
  migrate(db, 3, MIGRATION_4_SQL);
}

/** Migration 5, from version 4 (T109): the table `sent_alerts`. */
export function runMigration5(db: DatabaseSync): void {
  migrate(db, 4, MIGRATION_5_SQL);
}

/** Migration 6, from version 5 (T128): the table `loan_balances`. */
export function runMigration6(db: DatabaseSync): void {
  migrate(db, 5, MIGRATION_6_SQL);
}

/** Migration 7, from version 6 (T137): the table `investment_entries`. */
export function runMigration7(db: DatabaseSync): void {
  migrate(db, 6, MIGRATION_7_SQL);
}
