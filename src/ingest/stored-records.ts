// The stored records of one account, checked (SPEC.md § Stored records, T067). Reads only; a record that
// is not valid is never skipped, repaired or described in the error.
import { isMoney, type MoneyResult } from "../core/index.js";
import type { ImportRepository, RepositoryError } from "../store/index.js";
import { isValidDate } from "./dates.js";
import type { IngestRecord } from "./types.js";
import { outOfRange } from "./validate.js";

const isString = (value: unknown): boolean => typeof value === "string";
const isStringOrNull = (value: unknown): boolean => value === null || isString(value);
const isDate = (value: unknown): boolean => typeof value === "string" && isValidDate(value);

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One check for each key; the type makes a key of `IngestRecord` that is missing here a type error. */
const CHECKS: { readonly [K in keyof IngestRecord]: (value: unknown) => boolean } = {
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

/** True when `document` has exactly the keys of a record, each with a valid value. */
function hasRecordShape(document: unknown): document is IngestRecord {
  if (!isObject(document)) return false;
  const checks = Object.entries(CHECKS);
  if (Object.keys(document).length !== checks.length) return false;
  const values = document as Readonly<Record<string, unknown>>;
  return checks.every(([key, check]) => Object.hasOwn(document, key) && check(values[key]));
}

function keysFitStatus(record: IngestRecord): boolean {
  return record.status === "booked"
    ? record.bookedKey !== null && record.bookingDate !== null
    : record.pendingKey !== null && record.bookedKey === null;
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
  const records: IngestRecord[] = [];
  for (const { id, document } of result.value.records) {
    if (
      !hasRecordShape(document) ||
      document.id !== id ||
      document.accountId !== accountId ||
      !keysFitStatus(document)
    )
      return { ok: false, error: { kind: "stored-invalid" } };
    records.push(document);
  }
  return { ok: true, value: records };
}
