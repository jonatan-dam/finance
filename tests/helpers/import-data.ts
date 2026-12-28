// Helpers for the src/store Import data tests (T065; src/store/SPEC.md § Import data and § Encryption).
// Test code only; nothing here is the implementation. The test seals and opens blobs itself, by the
// SPEC's format, so it can build a version-2 store and blobs that the store must refuse. Every id, key
// and document is synthetic.
import { createHmac } from "node:crypto";
import type { SQLInputValue } from "node:sqlite";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { ImportChanges, ImportRepository } from "../../src/store/index.js";
import { makeVersion1Store, openForTest, sealForTest, sealList, subkey } from "./pushed-lists.js";
import { MARKERS, tableNames, withRaw } from "./scenarios.js";

// ---- Schema (§ Schema, § Pushed lists, § Import data) ----

export const MIGRATION_2_SQL = `
CREATE TABLE pushed_lists (account_id TEXT PRIMARY KEY, document BLOB NOT NULL) WITHOUT ROWID;
`;

export const MIGRATION_3_SQL = `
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

/** The five tables of migration 3, sorted by name. */
export const IMPORT_TABLES = [
  "balances",
  "import_accounts",
  "import_events",
  "import_records",
  "raw_responses",
] as const;

export type ImportTable = (typeof IMPORT_TABLES)[number];

/** Every table of a version-7 store (migrations 1 to 7), sorted by name. */
export const ALL_TABLES = [
  ...IMPORT_TABLES,
  "bank_consents",
  "investment_entries",
  "loan_balances",
  "pushed_lists",
  "scenarios",
  "sent_alerts",
  "store_meta",
].sort();

/**
 * A version-2 store at `path`, made by the test: a version-1 store with one scenario, the table of
 * migration 2 with one pushed list, and any `extraSql`; `user_version` 2.
 */
export function makeVersion2Store(
  path: string,
  key: Uint8Array,
  scenario: { readonly id: string; readonly document: unknown },
  list: {
    readonly accountId: string;
    readonly actualAccountId: string;
    readonly ids: readonly string[];
  },
  extraSql = "",
): void {
  makeVersion1Store(path, key, scenario, MIGRATION_2_SQL);
  withRaw(path, (db) => {
    db.prepare("INSERT INTO pushed_lists (account_id, document) VALUES (?, ?)").run(
      list.accountId,
      sealList(
        key,
        list.accountId,
        JSON.stringify({ actualAccountId: list.actualAccountId, ids: list.ids }),
      ),
    );
    if (extraSql !== "") db.exec(extraSql);
    db.exec("PRAGMA user_version = 2");
  });
}

// ---- Sealing by the SPEC (§ Import data, Encryption) ----

/** The keyed hash of a record id: HMAC-SHA256 of `accountId + "\0" + id` with its own subkey. */
export function recordKey(key: Uint8Array, accountId: string, id: string): Buffer {
  return createHmac("sha256", subkey(key, "finance-store/record-key/v1"))
    .update(`${accountId}\0${id}`, "utf8")
    .digest();
}

/** Subkey info and first part of the associated data, per table. */
const SEAL: Record<ImportTable, { readonly info: string; readonly label: string }> = {
  import_accounts: { info: "finance-store/import-state/v1", label: "import-state" },
  import_records: { info: "finance-store/import-record/v1", label: "import-record" },
  raw_responses: { info: "finance-store/raw-response/v1", label: "raw-response" },
  import_events: { info: "finance-store/import-event/v1", label: "import-event" },
  balances: { info: "finance-store/balance/v1", label: "balance" },
};

/** The last part of the associated data: revision, record key in hex, number or day. */
export type Place = string | number | Uint8Array;

const aad = (table: ImportTable, accountId: string, place: Place): string =>
  `${SEAL[table].label}\0${accountId}\0${
    place instanceof Uint8Array ? Buffer.from(place).toString("hex") : String(place)
  }`;

/** A blob sealed by the test for one row of `table`, holding exactly `text`. */
export const sealFor = (
  key: Uint8Array,
  table: ImportTable,
  accountId: string,
  place: Place,
  text: string,
): Buffer => sealForTest(subkey(key, SEAL[table].info), text, aad(table, accountId, place));

/** The plain text of a stored blob, opened by the test; null when it does not open. */
export const openFor = (
  key: Uint8Array,
  table: ImportTable,
  accountId: string,
  place: Place,
  blob: Uint8Array,
): string | null => openForTest(subkey(key, SEAL[table].info), blob, aad(table, accountId, place));

// ---- Raw rows ----

/** The column that says where a row belongs, next to the account id. */
const PLACE_COLUMN = {
  import_accounts: "revision",
  import_records: "record_key",
  raw_responses: "number",
  import_events: "number",
  balances: "day",
} as const satisfies Record<ImportTable, string>;

export type ImportRow = {
  readonly accountId: string;
  readonly place: Place;
  readonly blob: Buffer;
};

/** Every row of one import table, by account and place, read through a separate connection. */
export function importRows(path: string, table: ImportTable): ImportRow[] {
  const column = PLACE_COLUMN[table];
  return withRaw(
    path,
    (db) =>
      db
        .prepare(
          `SELECT account_id, ${column} AS place, document FROM ${table} ORDER BY account_id, ${column}`,
        )
        .all()
        .map((r) => ({
          accountId: r.account_id as string,
          place: r.place as Place,
          blob: Buffer.from(r.document as Uint8Array),
        })),
    true,
  );
}

/** The only row of `accountId` in one import table. */
export function onlyRow(path: string, table: ImportTable, accountId: string): ImportRow {
  const rows = importRows(path, table).filter((r) => r.accountId === accountId);
  const [row] = rows;
  if (row === undefined || rows.length !== 1)
    throw new Error(`${table} has ${String(rows.length)} rows for ${accountId}, expected 1`);
  return row;
}

/** Adds one row to an import table through a separate connection. */
export function addRow(path: string, table: ImportTable, row: ImportRow): void {
  withRaw(path, (db) => {
    db.prepare(
      `INSERT INTO ${table} (account_id, ${PLACE_COLUMN[table]}, document) VALUES (?, ?, ?)`,
    ).run(row.accountId, row.place, row.blob);
  });
}

/** Replaces the blob, and if given the place, of the only row of `accountId` in one import table. */
export function changeRow(
  path: string,
  table: ImportTable,
  accountId: string,
  to: { readonly blob?: Uint8Array; readonly place?: Place },
): void {
  const row = onlyRow(path, table, accountId);
  withRaw(path, (db) => {
    db.prepare(
      `UPDATE ${table} SET ${PLACE_COLUMN[table]} = ?, document = ? WHERE account_id = ?`,
    ).run(to.place ?? row.place, to.blob ?? row.blob, accountId);
  });
}

const cell = (v: SQLInputValue | undefined): string =>
  v instanceof Uint8Array ? `x'${Buffer.from(v).toString("hex")}'` : JSON.stringify(v);

/** Every row of every table in the file (of any version) as text, for comparing before and after a call. */
export function dumpStore(path: string): string[] {
  const tables = tableNames(path);
  return withRaw(
    path,
    (db) =>
      tables.flatMap((table) =>
        db
          .prepare(`SELECT * FROM ${table}`)
          .all()
          .map((row) => `${table}: ${Object.values(row).map(cell).join(" | ")}`)
          .sort(),
      ),
    true,
  );
}

// ---- Commits and reads ----

/** The result of every read of one account, for comparing before and after a call. */
export async function readAll(
  m: ImportRepository,
  accountId: string,
  rawNumbers: readonly number[] = [1, 2, 3],
) {
  const raws: unknown[] = [];
  for (const n of rawNumbers) raws.push(await m.raw(accountId, n));
  return {
    state: await m.state(accountId),
    records: await m.records(accountId),
    raws,
    events: await m.events(accountId, 0),
    balances: await m.balances(accountId),
  };
}

/**
 * Changes that put exactly one row in each import table when committed to an account without rows
 * (revision 0): record `r1`, raw response 1, event 1 and the balance of 2026-03-10.
 */
export function oneOfEach(note = "synthetic"): ImportChanges {
  return {
    state: { _synthetic: true, state: note },
    putRaw: { number: 1, document: { _synthetic: true, raw: note } },
    insertRecords: [{ id: "r1", document: { _synthetic: true, record: note } }],
    appendEvents: [{ _synthetic: true, event: note }],
    putBalance: { day: "2026-03-10", document: { _synthetic: true, balance: note } },
  };
}

/** The read that opens the rows of each import table. */
export const READ_OF: Record<
  ImportTable,
  (
    m: ImportRepository,
    accountId: string,
    rawNumber?: number,
  ) => ReturnType<ImportRepository["raw"]>
> = {
  import_accounts: (m, a) => m.state(a),
  import_records: (m, a) => m.records(a),
  raw_responses: (m, a, n = 1) => m.raw(a, n),
  import_events: (m, a) => m.events(a, 0),
  balances: (m, a) => m.balances(a),
};

/** Synthetic marker strings that no message, error or file may hold. */
export const ALL_MARKERS: readonly string[] = Object.values(MARKERS);
