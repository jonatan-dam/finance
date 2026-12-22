// The changes of one `commit`, checked, copied and serialised before the database is used (SPEC.md § Import
// data › Arguments, T065). Pass 1 reads every field once, makes all `RangeError` checks and copies ids,
// numbers and days. Pass 2 serialises the documents, so a `toJSON` that changes the argument cannot bring
// an unchecked value into the store. No message holds a value.
import { checkDay, checkPositiveSafeInteger, checkRecordId, serialiseDocument } from "./args.js";

/** A record with the JSON text of `{ id, document }`. */
export type PreparedRecord = { readonly id: string; readonly text: string };

/** Everything a `commit` writes, as plain values and JSON texts. */
export type PreparedChanges = {
  readonly state: string;
  readonly deleteRaws: readonly number[];
  readonly putRaw: { readonly number: number; readonly text: string } | null;
  readonly insertRecords: readonly PreparedRecord[];
  readonly updateRecords: readonly PreparedRecord[];
  readonly appendEvents: readonly string[];
  readonly putBalance: { readonly day: string; readonly text: string } | null;
};

type CheckedRecord = { readonly id: string; readonly document: unknown };

/** The fields of an object argument, or a `RangeError` that names it. */
function fieldsOf(value: unknown, name: string): Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null)
    throw new RangeError(`${name} must be an object`);
  return value as Readonly<Record<string, unknown>>;
}

/** A copy of an optional list; an absent one is empty. */
function listOf(value: unknown, name: string): readonly unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new RangeError(`${name} must be an array`);
  return Array.from(value as readonly unknown[]);
}

function checkRawNumber(number: unknown, name: string): number {
  checkPositiveSafeInteger(number, name);
  return number as number;
}

/** Checks and copies a record list; `seen` holds the ids of the whole commit. */
function recordsOf(value: unknown, name: string, seen: Set<string>): readonly CheckedRecord[] {
  return listOf(value, name).map((element) => {
    const { id, document } = fieldsOf(element, `each element of ${name}`);
    checkRecordId(id, `each id of ${name}`);
    if (seen.has(id)) throw new RangeError(`${name} must not repeat an id of the same commit`);
    seen.add(id);
    return { id, document };
  });
}

/**
 * The document is serialised on its own: inside `{ id, document }`, `JSON.stringify` would drop one that
 * is `undefined` without an error.
 */
function prepareRecord(record: CheckedRecord, name: string): PreparedRecord {
  const document = serialiseDocument(record.document, `each document of ${name}`);
  return { id: record.id, text: `{"id":${JSON.stringify(record.id)},"document":${document}}` };
}

/** Checks and serialises `changes`; throws `RangeError` or `TypeError` (programmer errors). */
export function prepareChanges(changes: unknown): PreparedChanges {
  // Pass 1: every field is read once and checked; nothing is serialised.
  const fields = fieldsOf(changes, "changes");
  const { state } = fields;
  const deleteRaws = listOf(fields.deleteRaws, "deleteRaws").map((number) =>
    checkRawNumber(number, "each number of deleteRaws"),
  );
  const rawArgument = fields.putRaw;
  let raw: { readonly number: number; readonly document: unknown } | null = null;
  if (rawArgument !== undefined) {
    const { number, document } = fieldsOf(rawArgument, "putRaw");
    raw = { number: checkRawNumber(number, "the number of putRaw"), document };
  }
  const seen = new Set<string>();
  const inserts = recordsOf(fields.insertRecords, "insertRecords", seen);
  const updates = recordsOf(fields.updateRecords, "updateRecords", seen);
  const events = listOf(fields.appendEvents, "appendEvents");
  const balanceArgument = fields.putBalance;
  let balance: { readonly day: string; readonly document: unknown } | null = null;
  if (balanceArgument !== undefined) {
    const { day, document } = fieldsOf(balanceArgument, "putBalance");
    checkDay(day, "the day of putBalance");
    balance = { day, document };
  }

  // Pass 2: only the values copied above are used.
  return {
    state: serialiseDocument(state, "state"),
    deleteRaws,
    putRaw:
      raw === null
        ? null
        : {
            number: raw.number,
            text: serialiseDocument(raw.document, "the document of putRaw"),
          },
    insertRecords: inserts.map((record) => prepareRecord(record, "insertRecords")),
    updateRecords: updates.map((record) => prepareRecord(record, "updateRecords")),
    appendEvents: events.map((event) => serialiseDocument(event, "each event of appendEvents")),
    putBalance:
      balance === null
        ? null
        : {
            day: balance.day,
            text: serialiseDocument(balance.document, "the document of putBalance"),
          },
  };
}
