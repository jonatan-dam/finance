// Input checks of planPush (SPEC.md § Push › Planning rules, rule 1; P11). An error holds positions only,
// because record ids can hold amounts and text.
import { isValidDate } from "./dates.js";
import type { PushError, PushRecord, PushTarget } from "./types.js";

/**
 * The first problem found, or null. The target comes first, then the records by index. The SPEC does not
 * say which error is returned when several apply, so callers must not depend on this order.
 */
export function validate(target: PushTarget, records: readonly PushRecord[]): PushError | null {
  if (!isValidDate(target.startDate)) {
    return { kind: "invalid-date", source: "target", index: null };
  }
  const seen = new Set<string>();
  for (const [index, record] of records.entries()) {
    if (record.accountId !== target.accountId) return { kind: "account-mismatch", index };
    if (seen.has(record.id)) return { kind: "duplicate-record", index };
    seen.add(record.id);
    if (
      !isValidDate(record.transactionDate) ||
      (record.bookingDate !== null && !isValidDate(record.bookingDate))
    ) {
      return { kind: "invalid-date", source: "record", index };
    }
    if (record.status === "booked" && record.bookingDate === null) {
      return { kind: "missing-booking-date", index };
    }
  }
  return null;
}
