// The repository of investment entries (SPEC.md § Investment entries, T137). One sealed document per entry, bound
// to its number, in one series for all funds; only the number is plain text. No call changes or removes an entry,
// so the numbers are 1, 2, 3, … without gaps. Nothing here logs, and no error carries a number, a count, a
// position or any part of a document.
import type { DatabaseSync } from "node:sqlite";
import { serialiseDocuments } from "./args.js";
import {
  nextNumber,
  openJson,
  read,
  StorageFailure,
  storedNumber,
  type StoreState,
  write,
} from "./calls.js";
import { investmentEntryAad, sealBlob } from "./seal.js";
import type { InvestmentEntryRepository } from "./types.js";

/** The highest entry number; 0 without entries. Does not open a document. */
function highestNumber(db: DatabaseSync): number {
  const row = db.prepare("SELECT max(number) AS highest FROM investment_entries").get();
  const highest = row?.highest ?? null;
  return highest === null ? 0 : storedNumber(highest);
}

export function createInvestmentEntryRepository(state: StoreState): InvestmentEntryRepository {
  const key = state.investmentEntryKey;
  return {
    // eslint-disable-next-line @typescript-eslint/require-await -- async like every repository call
    async list() {
      return read(state, (db) => {
        // An entry that is missing or cannot be read could be the one that counts, so none is ever skipped:
        // the whole call fails instead.
        const documents = db
          .prepare("SELECT number, document FROM investment_entries ORDER BY number")
          .all()
          .map((row, index) => {
            const number = storedNumber(row.number);
            if (number !== index + 1) throw new StorageFailure();
            return openJson(key, row.document, investmentEntryAad(number));
          });
        return { ok: true, value: documents };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async add(documents) {
      // Serialised before the database is used, so a later change to `documents` cannot reach the store.
      const texts = serialiseDocuments(documents);
      // One write for the whole call, so all entries are stored or none. The highest number is read under the write
      // lock, so two callers that add at the same time get different numbers. No stored entry is opened: nothing is
      // replaced, so one that cannot be read is not lost. A plain INSERT, so that a number that is in use would fail
      // and never overwrite an entry. An empty array takes the same path: it too needs an open store and the lock.
      return write(state, (db) => {
        const insert = db.prepare(
          "INSERT INTO investment_entries (number, document) VALUES (?, ?)",
        );
        let number = highestNumber(db);
        for (const text of texts) {
          number = nextNumber(number);
          insert.run(number, sealBlob(key, Buffer.from(text, "utf8"), investmentEntryAad(number)));
        }
        return { ok: true, value: null };
      });
    },
  };
}
