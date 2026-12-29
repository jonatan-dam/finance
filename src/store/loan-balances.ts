// The repository of entered loan balances (SPEC.md § Loan balances, T128). One sealed document per entry, bound
// to its loan id and number; only those two are plain text, because the document holds a day and an amount. No
// call changes or removes an entry, so the numbers of a loan are 1, 2, 3, … without gaps. Nothing here logs,
// and no error carries a loan id, a number or any part of a document.
import type { DatabaseSync } from "node:sqlite";
import { checkLoanId, serialiseDocument } from "./args.js";
import {
  nextNumber,
  openJson,
  read,
  StorageFailure,
  storedNumber,
  type StoreState,
  write,
} from "./calls.js";
import { loanBalanceAad, sealBlob } from "./seal.js";
import type { LoanBalanceRepository } from "./types.js";

/** The loan's highest entry number; 0 without entries. Does not open a document. */
function highestNumber(db: DatabaseSync, loanId: string): number {
  const row = db
    .prepare("SELECT max(number) AS highest FROM loan_balances WHERE loan_id = ?")
    .get(loanId);
  const highest = row?.highest ?? null;
  return highest === null ? 0 : storedNumber(highest);
}

export function createLoanBalanceRepository(state: StoreState): LoanBalanceRepository {
  const key = state.loanBalanceKey;
  return {
    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async list(loanId) {
      checkLoanId(loanId);
      return read(state, (db) => {
        // An entry that is missing or cannot be read could be the one that counts, so none is ever skipped:
        // the whole call fails instead.
        const documents = db
          .prepare("SELECT number, document FROM loan_balances WHERE loan_id = ? ORDER BY number")
          .all(loanId)
          .map((row, index) => {
            const number = storedNumber(row.number);
            if (number !== index + 1) throw new StorageFailure();
            return openJson(key, row.document, loanBalanceAad(loanId, number));
          });
        return { ok: true, value: documents };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async add(loanId, document) {
      checkLoanId(loanId);
      // Serialised before the database is used, so a later change to `document` cannot reach the store.
      const text = serialiseDocument(document);
      // The highest number is read under the write lock, so two callers that add at the same time get different
      // numbers. No stored entry is opened: nothing is replaced, so one that cannot be read is not lost. A plain
      // INSERT, so that a number that is in use would fail and never overwrite an entry.
      return write(state, (db) => {
        const number = nextNumber(highestNumber(db, loanId));
        const blob = sealBlob(key, Buffer.from(text, "utf8"), loanBalanceAad(loanId, number));
        db.prepare("INSERT INTO loan_balances (loan_id, number, document) VALUES (?, ?, ?)").run(
          loanId,
          number,
          blob,
        );
        return { ok: true, value: null };
      });
    },
  };
}
