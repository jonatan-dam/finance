// Reading the accounts that the loans name (SPEC.md § Reading for `payments`, steps 1 and 2): the imported day and the
// stored records of each, and the days that the records cover.
import type { LoanConfig } from "../config/index.js";
import type { IsoDate, MoneyResult } from "../core/index.js";
import { type IngestRecord, storedImportedTo, storedRecords } from "../ingest/index.js";
import type { LoanDays } from "../loans/index.js";
import type { Store } from "../store/index.js";
import type { ReadFailure } from "./balances.js";

export type AccountRecords = {
  readonly records: readonly IngestRecord[];
  readonly importedTo: IsoDate;
  /** The days that the records cover; null when no booked record is dated on or before `importedTo`. */
  readonly covered: LoanDays | null;
};

/** `value` is null when the account was not imported. */
export type AccountRead = MoneyResult<AccountRecords | null, ReadFailure>;

/** Each account that is the `detection.from_account` of a loan, read once, in the order in which the loans name them. */
export async function readAccounts(
  store: Store,
  loans: readonly LoanConfig[],
): Promise<ReadonlyMap<string, AccountRead>> {
  const accounts = new Map<string, AccountRead>();
  for (const { detection } of loans) {
    if (accounts.has(detection.from_account)) continue;
    accounts.set(detection.from_account, await readAccount(store, detection.from_account));
  }
  return accounts;
}

/**
 * The imported day before the records: an import at the same time can then only add records that the day does not cover
 * yet, and never makes a payment look missing.
 */
async function readAccount(store: Store, accountId: string): Promise<AccountRead> {
  const day = await readOrFail(() => storedImportedTo(store.imports, accountId));
  if (!day.ok) return day;
  const importedTo = day.value;
  // Records without an imported day say nothing: nobody can tell which days they cover.
  if (importedTo === null) return { ok: true, value: null };
  const records = await readOrFail(() => storedRecords(store.imports, accountId));
  if (!records.ok) return records;
  const covered = coveredDays(records.value, importedTo);
  return { ok: true, value: { records: records.value, importedTo, covered } };
}

/** Every error of the store, and an exception, is `storage`. */
async function readOrFail<T>(
  read: () => Promise<MoneyResult<T, { readonly kind: string }>>,
): Promise<MoneyResult<T, ReadFailure>> {
  try {
    const result = await read();
    if (result.ok) return result;
    const invalid = result.error.kind === "stored-invalid";
    return { ok: false, error: invalid ? "stored-invalid" : "storage" };
  } catch {
    return { ok: false, error: "storage" };
  }
}

/** From the earliest booking date of a booked record, whatever it is for, to the imported day. */
function coveredDays(records: readonly IngestRecord[], to: IsoDate): LoanDays | null {
  let from: IsoDate | null = null;
  for (const { status, bookingDate } of records) {
    if (status !== "booked" || bookingDate === null) continue;
    if (from === null || bookingDate < from) from = bookingDate;
  }
  return from === null || from > to ? null : { from, to };
}
