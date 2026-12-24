// The consent repository (SPEC.md § Consents, ADR 0020, T071). One sealed document per bank, bound to its
// bank id and revision; only those two are plain text, because the document holds secret session ids. No
// call removes a row, so a revision that was replaced is never valid again. Nothing here logs, and no
// error carries a bank id, a revision or any part of a document.
import type { DatabaseSync } from "node:sqlite";
import { checkBankId, checkNonNegativeSafeInteger, serialiseDocument } from "./args.js";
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
import { consentAad, sealBlob } from "./seal.js";
import type { ConsentRepository } from "./types.js";

/** The bank's revision; 0 without a row. Does not open the document. */
function storedRevision(db: DatabaseSync, bankId: string): number {
  const row = db.prepare("SELECT revision FROM bank_consents WHERE bank_id = ?").get(bankId);
  return row === undefined ? 0 : storedNumber(row.revision);
}

export function createConsentRepository(state: StoreState): ConsentRepository {
  const key = state.consentKey;
  return {
    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async get(bankId) {
      checkBankId(bankId);
      return read(state, (db) => {
        const row = db
          .prepare("SELECT revision, document FROM bank_consents WHERE bank_id = ?")
          .get(bankId);
        if (row === undefined) return { ok: true, value: { revision: 0, document: null } };
        const revision = storedNumber(row.revision);
        const document = openJson(key, row.document, consentAad(bankId, revision));
        return { ok: true, value: { revision, document } };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async save(bankId, revision, document) {
      checkBankId(bankId);
      checkNonNegativeSafeInteger(revision, "revision");
      const text = serialiseDocument(document);
      // The revision is read under the write lock, so of two processes with the same one only one saves.
      // The old document is not opened, so an unreadable one can be replaced.
      return write(state, (db) => {
        if (storedRevision(db, bankId) !== revision) return fail("revision-conflict");
        const next = nextNumber(revision);
        const blob = sealBlob(key, Buffer.from(text, "utf8"), consentAad(bankId, next));
        db.prepare(
          "INSERT INTO bank_consents (bank_id, revision, document) VALUES (?, ?, ?) " +
            "ON CONFLICT(bank_id) DO UPDATE SET " +
            "revision = excluded.revision, document = excluded.document",
        ).run(bankId, next, blob);
        return { ok: true, value: next };
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
    async bankIds() {
      return read(state, (db) => {
        // Bank ids are ASCII, so SQLite's byte order is code-unit order.
        const ids = db
          .prepare("SELECT bank_id FROM bank_consents ORDER BY bank_id")
          .all()
          .map((row) => {
            if (typeof row.bank_id !== "string") throw new StorageFailure();
            return row.bank_id;
          });
        return { ok: true, value: ids };
      });
    },
  };
}
