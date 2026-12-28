// Checks of a store database that the backup and the restore share (SPEC.md § Backup and § Restore). Internal to
// src/store. They only read, and throw on an SQLite error; the caller turns that into its own result.
import type { DatabaseSync } from "node:sqlite";
import { KEY_CHECK_NAME } from "./schema.js";

/** The value of the `key-check` row, or undefined when the row or its table is missing. */
export function readKeyCheck(db: DatabaseSync): unknown {
  const table = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'store_meta'")
    .get();
  if (table === undefined) return undefined;
  return db.prepare("SELECT value FROM store_meta WHERE name = ?").get(KEY_CHECK_NAME)?.value;
}

/** The findings of SQLite's integrity check: only "ok" when there is no fault. */
export function integrityFindings(db: DatabaseSync): readonly string[] {
  const rows = db.prepare("PRAGMA integrity_check").all();
  return rows.map((row) => String(row.integrity_check));
}

export function isSound(findings: readonly string[]): boolean {
  return findings.length === 1 && findings[0] === "ok";
}
