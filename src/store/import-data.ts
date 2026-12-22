// The import repository (SPEC.md § Import data, ADR 0019, T065). Everything of one account shares one
// revision, and `commit` writes all its changes in one transaction or none. Every document is sealed with
// the subkey of its purpose and bound to its row; a record id is stored only sealed and as a keyed hash.
// Nothing here logs, and no error carries an id, a day, a number or a document.
import type { DatabaseSync } from "node:sqlite";
import { checkAccountId, checkNonNegativeSafeInteger, checkPositiveSafeInteger } from "./args.js";
import {
  fail,
  openJson,
  read,
  readTransaction,
  StorageFailure,
  type StoreState,
  write,
} from "./calls.js";
import { prepareChanges } from "./import-changes.js";
import {
  balanceAad,
  importEventAad,
  importRecordAad,
  importStateAad,
  rawResponseAad,
  recordKey,
  sealBlob,
} from "./seal.js";
import type { ImportDocument, ImportRepository } from "./types.js";

const utf8 = (text: string): Buffer => Buffer.from(text, "utf8");

/** A revision or number read from a row; anything but a safe integer of at least 1 throws. */
function storedNumber(n: unknown): number {
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 1) throw new StorageFailure();
  return n;
}

/** The number after `n`; above `Number.MAX_SAFE_INTEGER` it throws, which gives `storage`. */
function nextNumber(n: number): number {
  const next = n + 1;
  if (!Number.isSafeInteger(next)) throw new StorageFailure();
  return next;
}

/** The account's revision; 0 without a row. Does not open the state. */
function storedRevision(db: DatabaseSync, accountId: string): number {
  const row = db
    .prepare("SELECT revision FROM import_accounts WHERE account_id = ?")
    .get(accountId);
  return row === undefined ? 0 : storedNumber(row.revision);
}

/** The account's highest event number; 0 without events. */
function highestEvent(db: DatabaseSync, accountId: string): number {
  const row = db
    .prepare("SELECT max(number) AS highest FROM import_events WHERE account_id = ?")
    .get(accountId);
  const highest = row?.highest ?? null;
  return highest === null ? 0 : storedNumber(highest);
}

/** Opens a sealed record; anything but exactly the keys `id` (a non-empty string) and `document` throws. */
function openRecord(
  key: Buffer,
  accountId: string,
  rowKey: unknown,
  blob: unknown,
): ImportDocument {
  if (!(rowKey instanceof Uint8Array)) throw new StorageFailure();
  const value = openJson(key, blob, importRecordAad(accountId, rowKey));
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new StorageFailure();
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes("id") || !keys.includes("document"))
    throw new StorageFailure();
  const { id, document } = value as { id: unknown; document: unknown };
  if (typeof id !== "string" || id === "") throw new StorageFailure();
  return { id, document };
}

export function createImportRepository(state: StoreState): ImportRepository {
  const keys = state.importKeys;
  return {
    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async state(accountId) {
      checkAccountId(accountId);
      return read(state, (db) => {
        const row = db
          .prepare("SELECT revision, document FROM import_accounts WHERE account_id = ?")
          .get(accountId);
        if (row === undefined) return { ok: true, value: { revision: 0, state: null } };
        const revision = storedNumber(row.revision);
        const value = openJson(keys.state, row.document, importStateAad(accountId, revision));
        return { ok: true, value: { revision, state: value } };
      });
    },

    // Two queries, so one read transaction: the revision and the records then belong together, also when
    // another connection commits in between.
    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async records(accountId) {
      checkAccountId(accountId);
      return readTransaction(state, (db) => {
        const revision = storedRevision(db, accountId);
        const records = db
          .prepare("SELECT record_key, document FROM import_records WHERE account_id = ?")
          .all(accountId)
          .map((row) => openRecord(keys.record, accountId, row.record_key, row.document));
        // Sorted here, in code-unit order: SQLite cannot sort by a sealed id.
        records.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        return { ok: true, value: { revision, records } };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async raw(accountId, number) {
      checkAccountId(accountId);
      checkPositiveSafeInteger(number, "number");
      return read(state, (db) => {
        const row = db
          .prepare("SELECT document FROM raw_responses WHERE account_id = ? AND number = ?")
          .get(accountId, number);
        if (row === undefined) return fail("not-found");
        return {
          ok: true,
          value: openJson(keys.raw, row.document, rawResponseAad(accountId, number)),
        };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async events(accountId, after) {
      checkAccountId(accountId);
      checkNonNegativeSafeInteger(after, "after");
      return read(state, (db) => {
        const events = db
          .prepare(
            "SELECT number, document FROM import_events " +
              "WHERE account_id = ? AND number > ? ORDER BY number",
          )
          .all(accountId, after)
          .map((row) => {
            const number = storedNumber(row.number);
            const aad = importEventAad(accountId, number);
            return { number, document: openJson(keys.event, row.document, aad) };
          });
        return { ok: true, value: events };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async balances(accountId) {
      checkAccountId(accountId);
      return read(state, (db) => {
        const balances = db
          .prepare("SELECT day, document FROM balances WHERE account_id = ? ORDER BY day")
          .all(accountId)
          .map((row) => {
            const day = row.day;
            if (typeof day !== "string") throw new StorageFailure();
            return {
              day,
              document: openJson(keys.balance, row.document, balanceAad(accountId, day)),
            };
          });
        return { ok: true, value: balances };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async commit(accountId, revision, changes) {
      checkAccountId(accountId);
      checkNonNegativeSafeInteger(revision, "revision");
      const prepared = prepareChanges(changes);
      // The order is that of the SPEC (§ Import data › Commit). No stored document is opened, so an
      // unreadable one can be replaced. An error result or a throw rolls back everything.
      return write(state, (db) => {
        if (storedRevision(db, accountId) !== revision) return fail("revision-conflict");

        const deleteRaw = db.prepare(
          "DELETE FROM raw_responses WHERE account_id = ? AND number = ?",
        );
        for (const number of prepared.deleteRaws) deleteRaw.run(accountId, number);

        if (prepared.putRaw !== null) {
          const { number, text } = prepared.putRaw;
          const blob = sealBlob(keys.raw, utf8(text), rawResponseAad(accountId, number));
          const { changes: inserted } = db
            .prepare(
              "INSERT INTO raw_responses (account_id, number, document) VALUES (?, ?, ?) " +
                "ON CONFLICT(account_id, number) DO NOTHING",
            )
            .run(accountId, number, blob);
          if (inserted === 0) return fail("already-exists");
        }

        const insertRecord = db.prepare(
          "INSERT INTO import_records (account_id, record_key, document) VALUES (?, ?, ?) " +
            "ON CONFLICT(account_id, record_key) DO NOTHING",
        );
        for (const { id, text } of prepared.insertRecords) {
          const key = recordKey(keys.recordKey, accountId, id);
          const blob = sealBlob(keys.record, utf8(text), importRecordAad(accountId, key));
          if (insertRecord.run(accountId, key, blob).changes === 0) return fail("already-exists");
        }

        const updateRecord = db.prepare(
          "UPDATE import_records SET document = ? WHERE account_id = ? AND record_key = ?",
        );
        for (const { id, text } of prepared.updateRecords) {
          const key = recordKey(keys.recordKey, accountId, id);
          const blob = sealBlob(keys.record, utf8(text), importRecordAad(accountId, key));
          if (updateRecord.run(blob, accountId, key).changes === 0) return fail("not-found");
        }

        if (prepared.appendEvents.length > 0) {
          const insertEvent = db.prepare(
            "INSERT INTO import_events (account_id, number, document) VALUES (?, ?, ?)",
          );
          let number = highestEvent(db, accountId);
          for (const text of prepared.appendEvents) {
            number = nextNumber(number);
            const blob = sealBlob(keys.event, utf8(text), importEventAad(accountId, number));
            insertEvent.run(accountId, number, blob);
          }
        }

        if (prepared.putBalance !== null) {
          const { day, text } = prepared.putBalance;
          db.prepare(
            "INSERT INTO balances (account_id, day, document) VALUES (?, ?, ?) " +
              "ON CONFLICT(account_id, day) DO UPDATE SET document = excluded.document",
          ).run(accountId, day, sealBlob(keys.balance, utf8(text), balanceAad(accountId, day)));
        }

        const next = nextNumber(revision);
        db.prepare(
          "INSERT INTO import_accounts(account_id, revision, document) VALUES (?, ?, ?) " +
            "ON CONFLICT(account_id) DO UPDATE SET " +
            "revision = excluded.revision, document = excluded.document",
        ).run(
          accountId,
          next,
          sealBlob(keys.state, utf8(prepared.state), importStateAad(accountId, next)),
        );
        return { ok: true, value: next };
      });
    },
  };
}
