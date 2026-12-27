// Helpers for the tests of the transfers in the check command (T095; src/check-command/SPEC.md § Output, Transfers).
// Test code only; nothing here is the implementation. The section `reconcile` in the config, more stored records, records
// that cannot be read, and the setup of the examples K18 to K25. All values are synthetic.
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { ImportDocument } from "../../src/store/index.js";
import {
  type Data,
  type Edit,
  type MachineOptions,
  SHOW,
  SHOW_TRANSFERS,
  storedFor,
} from "./check-command.js";
import type { Setup } from "./consent-give.js";
import { inputOf, rec, storedRecord } from "./reconcile.js";
import { withRaw } from "./scenarios.js";

export const TRANSFERS_NEED_TERMINAL = "--show-transfers needs a terminal as standard output";

/** Every combination of the two options, both orders included. */
export const OPTION_LISTS: readonly (readonly string[])[] = [
  [],
  [SHOW],
  [SHOW_TRANSFERS],
  [SHOW, SHOW_TRANSFERS],
  [SHOW_TRANSFERS, SHOW],
];

/** Gives the config the section `reconcile`. */
export const matchDays =
  (days: number): Edit =>
  (doc) => {
    doc.reconcile = { transfer_match_days: days };
  };

/** Booked records by account: booking date and amount in øre. Each has the number 1 in its `rawRef`. */
export type Records = Readonly<Record<string, readonly (readonly [IsoDate, number])[]>>;

/** `data` with these documents stored for the account besides. */
export function withDocuments(
  data: Data,
  accountId: string,
  documents: readonly ImportDocument[],
): Data {
  const usual = storedFor(accountId, data[accountId] ?? inputOf([]));
  return { ...data, [accountId]: { ...usual, records: [...usual.records, ...documents] } };
}

/** `data` with these records besides. Their ids differ from those of the examples of src/reconcile. */
export const withRecords = (data: Data, records: Records): Data =>
  Object.entries(records).reduce<Data>(
    (all, [id, list]) =>
      withDocuments(
        all,
        id,
        list.map(([day, amount], i) => storedRecord(id, rec(1, day, amount), 100 + i)),
      ),
    data,
  );

/** `data` with a stored document besides that is not a record, so that `findTransfers` gives `stored-invalid`. */
export const withNoRecord = (data: Data, accountId: string): Data =>
  withDocuments(data, accountId, [
    { id: "synthetic-no-record", document: { _synthetic: true, note: "SYNTHETIC, not a record" } },
  ]);

/** Makes the stored records of an account unreadable, so that reading them gives a storage error. */
export function damageRecords({ storePath }: Setup, accountId: string): void {
  withRaw(storePath, (db) => {
    const { changes } = db
      .prepare("UPDATE import_records SET document = x'00' WHERE account_id = ?")
      .run(accountId);
    expect(Number(changes)).toBeGreaterThan(0);
  });
}

/** What an example of fixtures/check-command/examples.json says about the transfers. */
export type TransferSetup = {
  readonly transfer_match_days?: number;
  readonly records?: Records;
  readonly not_a_record?: string;
};

/** The options for `machine` of an example: `data` is what it stores besides, undefined without a store file. */
export function machineOf(
  { transfer_match_days, records, not_a_record }: TransferSetup,
  data: Data | undefined,
): Pick<MachineOptions, "data" | "edits"> {
  const edits = transfer_match_days === undefined ? [] : [matchDays(transfer_match_days)];
  if (data === undefined && records === undefined && not_a_record === undefined) return { edits };
  const all = withRecords(data ?? {}, records ?? {});
  return { edits, data: not_a_record === undefined ? all : withNoRecord(all, not_a_record) };
}
