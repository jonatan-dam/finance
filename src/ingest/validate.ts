// Validation for planImport (SPEC.md § Pending to booked step 1, § Dates; D17, D21).
// Order (the SPEC leaves it open, T019 plan): asOf and window dates, window order, then each
// transaction by index, then each stored record by index. Within an item the amount check
// (SPEC § Amounts, T024) comes last.
import type { FetchBatch, IsoDate } from "../core/index.js";
import { isValidDate } from "./dates.js";
import type { IngestError, IngestRecord, IngestRules } from "./types.js";

/**
 * Largest absolute amount in øre that planImport accepts (SPEC § Dedup › Amounts, T024). Derived
 * from the range of Money, so that every difference of two accepted amounts is a safe integer; not
 * a rate or limit fact. Internal: not exported from index.ts.
 */
const MAX_INGEST_AMOUNT = Math.floor(Number.MAX_SAFE_INTEGER / 2);

export function outOfRange(amount: number): boolean {
  return amount > MAX_INGEST_AMOUNT || amount < -MAX_INGEST_AMOUNT;
}

function hasField(fields: Readonly<Record<string, string | null>>, name: string): boolean {
  return Object.prototype.hasOwnProperty.call(fields, name);
}

/** The first error found in the inputs of planImport, or null when they are valid. */
export function validate(
  stored: readonly IngestRecord[],
  batch: FetchBatch,
  rules: IngestRules,
  asOf: IsoDate,
): IngestError | null {
  if (!isValidDate(asOf)) return { kind: "invalid-date", source: "asOf", index: null };
  if (!isValidDate(batch.window.from) || !isValidDate(batch.window.to))
    return { kind: "invalid-date", source: "window", index: null };
  if (batch.window.from > batch.window.to) return { kind: "invalid-window" };

  const required =
    rules.stableIdField === null ? rules.dedupFields : [...rules.dedupFields, rules.stableIdField];

  for (const [index, t] of batch.transactions.entries()) {
    if (t.accountId !== batch.accountId) return { kind: "account-mismatch", index };
    if (!isValidDate(t.transactionDate) || (t.bookingDate !== null && !isValidDate(t.bookingDate)))
      return { kind: "invalid-date", source: "transaction", index };
    if (t.status === "booked" && t.bookingDate === null)
      return { kind: "missing-booking-date", index };
    const missing = required.find((field) => !hasField(t.fields, field));
    if (missing !== undefined) return { kind: "missing-field", index, field: missing };
    if (outOfRange(t.amount)) return { kind: "amount-out-of-range", source: "transaction", index };
  }

  for (const [index, r] of stored.entries()) {
    if (r.accountId !== batch.accountId) return { kind: "account-mismatch", index };
    if (!isValidDate(r.transactionDate) || (r.bookingDate !== null && !isValidDate(r.bookingDate)))
      return { kind: "invalid-date", source: "record", index };
    if (outOfRange(r.amount)) return { kind: "amount-out-of-range", source: "record", index };
  }
  return null;
}
