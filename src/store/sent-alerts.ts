// The repository of sent alerts (SPEC.md § Sent alerts, T109). One sealed list of keys in one row, bound to
// its revision; only the revision is plain text, because a key can hold ids, days and amounts. No call
// removes the row, so a revision that was replaced is never valid again. Nothing here logs, and no error
// carries a key, a revision or any part of the list.
import type { DatabaseSync } from "node:sqlite";
import { checkAlertKeys, checkNonNegativeSafeInteger, isAscendingStrings } from "./args.js";
import {
  fail,
  nextNumber,
  openJson,
  read,
  StorageFailure,
  storedNumber,
  type StoreState,
  write,
} from "./calls.js";
import { sealBlob, sentAlertsAad } from "./seal.js";
import type { SentAlertRepository } from "./types.js";

/** The `id` of the only row (a fixed row id, set by the schema). */
const ROW_ID = 1;

type StoredRow = { readonly revision: number; readonly document: unknown };

/** The row with its list still sealed, or null when nothing is saved. */
function storedRow(db: DatabaseSync): StoredRow | null {
  const row = db.prepare("SELECT revision, document FROM sent_alerts WHERE id = ?").get(ROW_ID);
  if (row === undefined) return null;
  return { revision: storedNumber(row.revision), document: row.document };
}

/** Opens and checks a stored list; anything but a valid list throws. */
function openList(key: Buffer, row: StoredRow): readonly string[] {
  const keys = openJson(key, row.document, sentAlertsAad(row.revision));
  if (!isAscendingStrings(keys)) throw new StorageFailure();
  return keys;
}

export function createSentAlertRepository(state: StoreState): SentAlertRepository {
  const key = state.sentAlertsKey;
  return {
    // eslint-disable-next-line @typescript-eslint/require-await -- async like the other calls
    async get() {
      return read(state, (db) => {
        const row = storedRow(db);
        if (row === null) return { ok: true, value: { revision: 0, keys: [] } };
        return { ok: true, value: { revision: row.revision, keys: openList(key, row) } };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async save(revision, keys) {
      checkNonNegativeSafeInteger(revision, "revision");
      checkAlertKeys(keys);
      // Built before the database is used, so a later change to `keys` cannot reach the store.
      const text = JSON.stringify([...keys]);
      // The revision is read under the write lock, so of two processes with the same one only one saves.
      return write(state, (db) => {
        const row = storedRow(db);
        if ((row === null ? 0 : row.revision) !== revision) return fail("revision-conflict");
        // Unlike a consent document, a list that cannot be read is never replaced: if it were lost, every
        // old alert would go out again. So the stored list must open first; its content is not used.
        if (row !== null) openList(key, row);
        const next = nextNumber(revision);
        const blob = sealBlob(key, Buffer.from(text, "utf8"), sentAlertsAad(next));
        db.prepare(
          "INSERT INTO sent_alerts (id, revision, document) VALUES (?, ?, ?) " +
            "ON CONFLICT(id) DO UPDATE SET " +
            "revision = excluded.revision, document = excluded.document",
        ).run(ROW_ID, next, blob);
        return { ok: true, value: next };
      });
    },
  };
}
