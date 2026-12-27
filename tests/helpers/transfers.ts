// Helpers for the transfer matching tests of src/reconcile (T092; src/reconcile/SPEC.md § Transfer matching). Test
// code only; nothing here is the implementation. Builders for records, pairs and results, the examples T1 to T22,
// the order of § Order of matching, a config with the section `reconcile`, and records in the stored form of
// src/ingest. All data is synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { InstanceConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type { IngestRecord } from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/reconcile
import type { TransferMatches, TransferPair, TransferRecord } from "../../src/reconcile/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { ImportDocument } from "../../src/store/index.js";
import { booked, bookedRecord, byCodeUnits, m } from "./ingest.js";
import { readJson } from "./json.js";
import { loaded, NOTHING_STORED, rawRef, type StoredAccount, withAccounts } from "./reconcile.js";

// ---- Records ----

export const A = "acc-001";
export const B = "acc-002";
export const C = "acc-003";

/** The amount of the examples, in øre. */
export const AMOUNT = 50_000;

export const tr = (
  accountId: string,
  id: string,
  bookingDate: IsoDate,
  amount: number,
): TransferRecord => ({ accountId, id, bookingDate, amount: m(amount) });

/** A record in the account that the first letter of `id` names: a, b or c, as in the examples of the SPEC. */
export function rec(id: string, bookingDate: IsoDate, amount: number): TransferRecord {
  const accountId = new Map([
    ["a", A],
    ["b", B],
    ["c", C],
  ]).get(id.charAt(0));
  if (accountId === undefined) throw new Error(`no account for the id ${id}`);
  return tr(accountId, id, bookingDate, amount);
}

/** Money out of the account that `id` names. */
export const out = (id: string, bookingDate: IsoDate, amount = AMOUNT): TransferRecord =>
  rec(id, bookingDate, -amount);

/** Money into the account that `id` names. */
export const into = (id: string, bookingDate: IsoDate, amount = AMOUNT): TransferRecord =>
  rec(id, bookingDate, amount);

// ---- Results ----

export const pair = (from: TransferRecord, to: TransferRecord): TransferPair => ({ from, to });

export const matches = (
  pairs: readonly TransferPair[],
  ambiguous: readonly (readonly TransferRecord[])[] = [],
): TransferMatches => ({ pairs, ambiguous });

export const NONE: TransferMatches = matches([]);

/** The order of records in § Order of matching: bookingDate, accountId, id, each by UTF-16 code unit. */
export const byRecord = (a: TransferRecord, b: TransferRecord): number =>
  byCodeUnits(a.bookingDate, b.bookingDate) ||
  byCodeUnits(a.accountId, b.accountId) ||
  byCodeUnits(a.id, b.id);

/** One ambiguous group of exactly these records, in the order of the SPEC, and no pair. */
export const groupOf = (...records: readonly TransferRecord[]): TransferMatches =>
  matches([], [[...records].sort(byRecord)]);

// ---- Examples T1 to T22 ----

type RawExample = {
  readonly name: string;
  readonly maxDays?: number;
  readonly records: readonly (readonly [string, IsoDate, number])[];
  readonly pairs: readonly (readonly [string, string])[];
  readonly ambiguous: readonly (readonly string[])[];
};

export type TransferExample = {
  readonly name: string;
  readonly maxDays: number;
  readonly records: readonly TransferRecord[];
  readonly expected: TransferMatches;
};

const FILE = readJson("fixtures/reconcile/transfer-examples.json") as unknown as {
  readonly examples: readonly RawExample[];
};

export const TRANSFER_EXAMPLES: readonly TransferExample[] = FILE.examples.map((e) => {
  const records = e.records.map((record) => rec(...record));
  const named = (id: string): TransferRecord => {
    const found = records.find((record) => record.id === id);
    if (found === undefined) throw new Error(`${e.name}: no record ${id}`);
    return found;
  };
  return {
    name: e.name,
    maxDays: e.maxDays ?? 3,
    records,
    expected: matches(
      e.pairs.map(([from, to]) => pair(named(from), named(to))),
      e.ambiguous.map((ids) => ids.map(named)),
    ),
  };
});

// ---- Config and stored form ----

/** The valid fixture config with `transfer_match_days`, and exactly the accounts of `ids` in this order. */
export const transferConfig = (days: number, ids: readonly string[] = [A, B, C]): InstanceConfig =>
  withAccounts(loaded(["reconcile", { transfer_match_days: days }]), ids);

/** `record` as src/ingest stores a booked one, but under its own id; `over` replaces fields of the document. */
export function storedTransfer(
  record: TransferRecord,
  over: Partial<Omit<IngestRecord, "id">> = {},
): ImportDocument {
  const { accountId, id, bookingDate, amount } = record;
  const document: IngestRecord = {
    ...bookedRecord(
      booked(bookingDate, amount, `SYNTHETIC ${id}`, {
        accountId,
        rawRef: rawRef(accountId, 1),
        entryReference: `synthetic-ref-${id}`,
      }),
    ),
    id,
    ...over,
  };
  return { id, document };
}

/** The fields that make a stored booked record a pending or vanished one. */
export const unbooked = (status: "pending" | "vanished") =>
  ({ status, pendingKey: "synthetic-pending-key", bookedKey: null }) as const;

/** An account that holds exactly these documents. */
export const holding = (records: readonly ImportDocument[]): StoredAccount => ({
  ...NOTHING_STORED,
  records,
});

/** What the store holds for these records: each in its own account, all booked. */
export const dataOf = (
  records: readonly TransferRecord[],
): Readonly<Record<string, StoredAccount>> =>
  Object.fromEntries(
    [...new Set(records.map(({ accountId }) => accountId))].map((accountId) => [
      accountId,
      holding(records.filter((r) => r.accountId === accountId).map((r) => storedTransfer(r))),
    ]),
  );
