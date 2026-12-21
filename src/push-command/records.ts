// The synthetic records file (SPEC.md § Records file). Rules 2 to 5 in the SPEC's order; rule 1 (the
// file can be read) is the source's own result. Dates, booking dates and repeated ids are left to
// `planPush`. No message repeats a value from the file.
import type { PushRecord } from "../actual-sync/index.js";
import { isMoney } from "../core/index.js";

/** The records of one account, in file order, with each record's position in the file's `records`. */
export type AccountRecords = {
  readonly records: readonly PushRecord[];
  readonly positions: readonly number[];
};

export type RecordsResult =
  | { readonly ok: true; readonly value: ReadonlyMap<string, AccountRecords> }
  | { readonly ok: false; readonly message: string };

const RECORD_KEYS: readonly string[] = [
  "accountId",
  "amount",
  "bookingDate",
  "description",
  "id",
  "status",
  "transactionDate",
];
const STATUSES: readonly string[] = ["pending", "booked", "vanished"];

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactly(value: JsonObject, keys: readonly string[]): boolean {
  const own = Object.keys(value).sort();
  return own.length === keys.length && own.every((k, i) => k === keys[i]);
}

/** The record of one item, or null when it does not have exactly the form of `PushRecord`. */
function recordOf(item: unknown): PushRecord | null {
  if (!isObject(item) || !hasExactly(item, RECORD_KEYS)) return null;
  const { id, accountId, status, amount, bookingDate, transactionDate, description } = item;
  if (typeof id !== "string" || id === "") return null;
  if (typeof accountId !== "string") return null;
  if (typeof status !== "string" || !STATUSES.includes(status)) return null;
  // A safe integer; JSON's -0 is read as 0.
  if (typeof amount !== "number" || !Number.isSafeInteger(amount)) return null;
  const money = amount === 0 ? 0 : amount;
  if (!isMoney(money)) return null;
  if (bookingDate !== null && typeof bookingDate !== "string") return null;
  if (typeof transactionDate !== "string") return null;
  if (typeof description !== "string") return null;
  return {
    id,
    accountId,
    status: status as PushRecord["status"],
    amount: money,
    // Checked as dates by planPush, per account (SPEC § Records file).
    bookingDate,
    transactionDate,
    description,
  };
}

/** Checks the parsed file against rules 2 to 5 and groups its records by account id. */
export function readRecords(document: unknown, accountIds: readonly string[]): RecordsResult {
  if (!isObject(document) || !hasExactly(document, ["_synthetic", "records"]))
    return { ok: false, message: "records file: expected an object with _synthetic and records" };
  const items = document.records;
  if (!Array.isArray(items))
    return { ok: false, message: "records file: expected an object with _synthetic and records" };
  if (document._synthetic !== true)
    return { ok: false, message: "records file: not marked as synthetic" };

  const records: PushRecord[] = [];
  for (const [i, item] of (items as readonly unknown[]).entries()) {
    const record = recordOf(item);
    if (record === null)
      return { ok: false, message: `records file: record ${String(i)} has the wrong form` };
    records.push(record);
  }

  const byAccount = new Map<string, { records: PushRecord[]; positions: number[] }>();
  for (const id of accountIds) byAccount.set(id, { records: [], positions: [] });
  for (const [i, record] of records.entries()) {
    const group = byAccount.get(record.accountId);
    if (group === undefined)
      return {
        ok: false,
        message: `records file: record ${String(i)} belongs to no configured account`,
      };
    group.records.push(record);
    group.positions.push(i);
  }
  return { ok: true, value: byAccount };
}
