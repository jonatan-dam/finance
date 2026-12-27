// The transfers between the stored records of all configured accounts (SPEC.md § Reading the stored records, T092). Only
// reads the store, and never passes on an error, a message or a cause: a failure is one of two fixed codes.
import type { InstanceConfig } from "../config/index.js";
import { type IngestRecord, storedRecords } from "../ingest/index.js";
import type { ImportRepository } from "../store/index.js";
import { matchTransfers } from "./match.js";
import { read } from "./read.js";
import type { TransferCheck, TransferRecord } from "./types.js";

/** The booked ones of the checked records of one account; null when an `id` occurs twice, whatever the status. */
function bookedTransfers(records: readonly IngestRecord[]): readonly TransferRecord[] | null {
  if (new Set(records.map(({ id }) => id)).size !== records.length) return null;
  const booked: TransferRecord[] = [];
  for (const { status, accountId, id, bookingDate, amount } of records) {
    if (status !== "booked") continue;
    if (bookingDate === null) return null;
    booked.push({ accountId, id, bookingDate, amount });
  }
  return booked;
}

/** Matches the stored booked records of all configured accounts. Only reads the store. Never rejects. */
export async function findTransfers(
  imports: ImportRepository,
  config: InstanceConfig,
): Promise<TransferCheck> {
  if (config.reconcile === undefined) return { kind: "not-configured" };
  const records: TransferRecord[] = [];
  for (const { id: accountId } of config.accounts) {
    const stored = await read(() => storedRecords(imports, accountId));
    // Without the records of one account, another could be taken for the other side: no pairs at all.
    if (!stored.ok) return { kind: "error", accountId, code: stored.error };
    const booked = bookedTransfers(stored.value);
    if (booked === null) return { kind: "error", accountId, code: "stored-invalid" };
    for (const record of booked) records.push(record);
  }
  return {
    kind: "matched",
    matches: matchTransfers(records, config.reconcile.transfer_match_days),
  };
}
