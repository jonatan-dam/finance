// Helpers for the src/store Sent alerts tests (T109; src/store/SPEC.md § Sent alerts and § Encryption). Test
// code only; nothing here is the implementation. The test seals and opens blobs itself, by the SPEC's format,
// so it can build a version-4 store and rows that the store must refuse. Every key of an alert, id and data
// key is synthetic.
import { makeVersion3Store, MIGRATION_4_SQL, sealConsent } from "./consents.js";
import { openForTest, sealForTest, subkey } from "./pushed-lists.js";
import { withRaw } from "./scenarios.js";

// ---- Schema (§ Sent alerts, migration 5) ----

export const MIGRATION_5_SQL = `
CREATE TABLE sent_alerts (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
`;

/** The bank and the document of the consent that `makeVersion4Store` writes, at revision 1. */
export const CONSENT_BANK = "bank-b";
export const consentDocument = () => ({ _synthetic: true, sessions: ["synthetic-session"] });

/**
 * A version-4 store at `path`, made by the test: a version-3 store with one scenario, one pushed list and
 * one row in each import table, the table of migration 4 with one consent, and any `extraSql`;
 * `user_version` 4.
 */
export function makeVersion4Store(
  path: string,
  key: Uint8Array,
  scenario: Parameters<typeof makeVersion3Store>[2],
  list: Parameters<typeof makeVersion3Store>[3],
  extraSql = "",
): void {
  makeVersion3Store(path, key, scenario, list, MIGRATION_4_SQL + extraSql);
  withRaw(path, (db) => {
    db.prepare("INSERT INTO bank_consents (bank_id, revision, document) VALUES (?, 1, ?)").run(
      CONSENT_BANK,
      sealConsent(key, CONSENT_BANK, 1, JSON.stringify(consentDocument())),
    );
    db.exec("PRAGMA user_version = 4");
  });
}

// ---- Sealing by the SPEC (§ Sent alerts, Encryption) ----

const INFO = "finance-store/sent-alerts/v1";

/** The associated data of the list: `"sent-alerts\0" + revision`. */
export const alertsAad = (revision: number): string => `sent-alerts\0${String(revision)}`;

/** A blob sealed by the test for the row with `revision`, holding exactly `text`. */
export const sealAlerts = (key: Uint8Array, revision: number, text: string): Buffer =>
  sealForTest(subkey(key, INFO), text, alertsAad(revision));

/** The plain text of a stored blob, opened by the test; null when it does not open. */
export const openAlerts = (key: Uint8Array, revision: number, blob: Uint8Array): string | null =>
  openForTest(subkey(key, INFO), blob, alertsAad(revision));

// ---- Raw rows ----

export type AlertRow = { readonly id: number; readonly revision: number; readonly blob: Buffer };

/** Every row of `sent_alerts`, read through a separate connection. */
export function alertRows(path: string): AlertRow[] {
  return withRaw(
    path,
    (db) =>
      db
        .prepare("SELECT id, revision, document FROM sent_alerts ORDER BY id")
        .all()
        .map((r) => ({
          id: r.id as number,
          revision: r.revision as number,
          blob: Buffer.from(r.document as Uint8Array),
        })),
    true,
  );
}

/** The only row of `sent_alerts`, which has the id 1. */
export function alertRow(path: string): AlertRow {
  const rows = alertRows(path);
  const [row] = rows;
  if (row?.id !== 1 || rows.length !== 1)
    throw new Error(`sent_alerts has ${String(rows.length)} rows, expected one with id 1`);
  return row;
}

/** Writes (or replaces) the row through a separate connection. */
export function putAlertRow(
  path: string,
  row: { readonly revision: number; readonly blob: Uint8Array },
): void {
  withRaw(path, (db) => {
    db.prepare("INSERT OR REPLACE INTO sent_alerts (id, revision, document) VALUES (1, ?, ?)").run(
      row.revision,
      row.blob,
    );
  });
}
