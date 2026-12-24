// Helpers for the src/store Consents tests (T071; src/store/SPEC.md § Consents and § Encryption). Test code
// only; nothing here is the implementation. The test seals and opens blobs itself, by the SPEC's format, so
// it can build a version-3 store and blobs that the store must refuse. Every id, key and document is
// synthetic.
import {
  addRow,
  type ImportTable,
  makeVersion2Store,
  MIGRATION_3_SQL,
  oneOfEach,
  type Place,
  recordKey,
  sealFor,
} from "./import-data.js";
import { openForTest, sealForTest, subkey } from "./pushed-lists.js";
import { withRaw } from "./scenarios.js";

// ---- Schema (§ Consents, migration 4) ----

export const MIGRATION_4_SQL = `
CREATE TABLE bank_consents (
  bank_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
`;

/** The account whose import data `makeVersion3Store` writes: one row in each import table. */
export const IMPORT_ACCOUNT = "acc-001";

/**
 * A version-3 store at `path`, made by the test: a version-2 store with one scenario and one pushed list,
 * the tables of migration 3 with the rows of `oneOfEach()` for `IMPORT_ACCOUNT`, and any `extraSql`;
 * `user_version` 3.
 */
export function makeVersion3Store(
  path: string,
  key: Uint8Array,
  scenario: Parameters<typeof makeVersion2Store>[2],
  list: Parameters<typeof makeVersion2Store>[3],
  extraSql = "",
): void {
  makeVersion2Store(path, key, scenario, list, MIGRATION_3_SQL + extraSql);
  const c = oneOfEach();
  const add = (table: ImportTable, place: Place, value: unknown): void => {
    const blob = sealFor(key, table, IMPORT_ACCOUNT, place, JSON.stringify(value));
    addRow(path, table, { accountId: IMPORT_ACCOUNT, place, blob });
  };
  add("import_accounts", 1, c.state);
  for (const r of c.insertRecords ?? [])
    add("import_records", recordKey(key, IMPORT_ACCOUNT, r.id), r);
  if (c.putRaw !== undefined) add("raw_responses", c.putRaw.number, c.putRaw.document);
  for (const [i, event] of (c.appendEvents ?? []).entries()) add("import_events", i + 1, event);
  if (c.putBalance !== undefined) add("balances", c.putBalance.day, c.putBalance.document);
  withRaw(path, (db) => {
    db.exec("PRAGMA user_version = 3");
  });
}

// ---- Sealing by the SPEC (§ Consents, Encryption) ----

const INFO = "finance-store/bank-consent/v1";

const aad = (bankId: string, revision: number): string =>
  `bank-consent\0${bankId}\0${String(revision)}`;

/** A blob sealed by the test for one row, holding exactly `text`. */
export const sealConsent = (
  key: Uint8Array,
  bankId: string,
  revision: number,
  text: string,
): Buffer => sealForTest(subkey(key, INFO), text, aad(bankId, revision));

/** The plain text of a stored blob, opened by the test; null when it does not open. */
export const openConsent = (
  key: Uint8Array,
  bankId: string,
  revision: number,
  blob: Uint8Array,
): string | null => openForTest(subkey(key, INFO), blob, aad(bankId, revision));

// ---- Raw rows ----

export type ConsentRow = {
  readonly bankId: string;
  readonly revision: number;
  readonly blob: Buffer;
};

/** Every row of `bank_consents`, ascending by bank id, read through a separate connection. */
export function consentRows(path: string): ConsentRow[] {
  return withRaw(
    path,
    (db) =>
      db
        .prepare("SELECT bank_id, revision, document FROM bank_consents ORDER BY bank_id")
        .all()
        .map((r) => ({
          bankId: r.bank_id as string,
          revision: r.revision as number,
          blob: Buffer.from(r.document as Uint8Array),
        })),
    true,
  );
}

/** The stored row of one bank. */
export function consentRow(path: string, bankId: string): ConsentRow {
  const row = consentRows(path).find((r) => r.bankId === bankId);
  if (row === undefined) throw new Error(`no consent row for ${bankId}`);
  return row;
}

/** Writes (or replaces) one row through a separate connection. */
export function putConsentRow(path: string, row: ConsentRow): void {
  withRaw(path, (db) => {
    db.prepare(
      "INSERT OR REPLACE INTO bank_consents (bank_id, revision, document) VALUES (?, ?, ?)",
    ).run(row.bankId, row.revision, row.blob);
  });
}
