// The stored records of one account, checked (SPEC.md § Stored records, T067). Reads only; a record that
// is not valid is never skipped, repaired or described in the error.
import { isMoney, type MoneyResult } from "../core/index.js";
import type { ImportDocument, ImportRepository, RepositoryError } from "../store/index.js";
import { type Checks, hasShape, isDate, isObject, isString, isStringOrNull } from "./shape.js";
import type { IngestRecord } from "./types.js";
import { outOfRange } from "./validate.js";

const CHECKS: Checks<IngestRecord> = {
  id: isString,
  accountId: isString,
  status: (value) => value === "pending" || value === "booked" || value === "vanished",
  pendingKey: isStringOrNull,
  bookedKey: isStringOrNull,
  stableId: isStringOrNull,
  amount: (value) => isMoney(value) && !outOfRange(value),
  bookingDate: (value) => value === null || isDate(value),
  transactionDate: isDate,
  description: isString,
  fields: (value) => isObject(value) && Object.values(value).every(isStringOrNull),
  rawRef: isString,
  lastSeen: isString,
  staleFlagged: (value) => typeof value === "boolean",
};

function keysFitStatus(record: IngestRecord): boolean {
  return record.status === "booked"
    ? record.bookedKey !== null && record.bookingDate !== null
    : record.pendingKey !== null && record.bookedKey === null;
}

/** The documents as records of `accountId`, or null when one of them is not valid (SPEC § Stored records). */
export function checkedRecords(
  documents: readonly ImportDocument[],
  accountId: string,
): readonly IngestRecord[] | null {
  const records: IngestRecord[] = [];
  for (const { id, document } of documents) {
    if (
      !hasShape(document, CHECKS) ||
      document.id !== id ||
      document.accountId !== accountId ||
      !keysFitStatus(document)
    )
      return null;
    records.push(document);
  }
  return records;
}

/** The stored records of one account, checked; for the modules that read them (SPEC § Stored records). */
export async function storedRecords(
  imports: ImportRepository,
  accountId: string,
): Promise<
  MoneyResult<readonly IngestRecord[], RepositoryError | { readonly kind: "stored-invalid" }>
> {
  const result = await imports.records(accountId);
  if (!result.ok) return result;
  const records = checkedRecords(result.value.records, accountId);
  return records === null
    ? { ok: false, error: { kind: "stored-invalid" } }
    : { ok: true, value: records };
}
