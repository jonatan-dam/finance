// Helpers for the push command's tests with stored records (T084; src/push-command/SPEC.md § Source of the records,
// § Synthetic examples D1 to D10). Test code only; nothing here is the implementation. They fill the real store of a
// push-command setup through `store.imports.commit`, with documents of the form `IngestRecord`, and read it back. All
// values are synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type { IngestRecord } from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import { type ImportDocument, openStore, type Store } from "../../src/store/index.js";
import { dumpStore, IMPORT_TABLES, recordKey } from "./import-data.js";
import { booked, bookedRecord, mar, pending, pendingRecord } from "./ingest.js";
import { PREFIX, type Setup, storeKey } from "./push-command.js";
import { okOf, withRaw } from "./scenarios.js";
import { EMPTY_STATE } from "./schedule.js";

// ---- Records ----

/** `A` of the examples: pending, 2026-03-10, −12000, "GROCERY 1", of acc-001. */
export const A: IngestRecord = pendingRecord(pending(mar(10), -12_000, "GROCERY 1"));
/** `B` of the examples: booked, 2026-03-06, −9900, "BOOKS 1", of acc-001. */
export const B: IngestRecord = bookedRecord(booked(mar(6), -9_900, "BOOKS 1"));
/** `A′` of the examples: `A` with an extra key, so it is not valid. */
export const A_NOT_VALID: ImportDocument = { id: A.id, document: { ...A, note: "extra" } };

/** A record as the store keeps it. */
export const docOf = (record: IngestRecord): ImportDocument => ({
  id: record.id,
  document: record,
});

/** A document under this id that is no record at all. */
export const notARecord = (id = "not-valid"): ImportDocument => ({
  id,
  document: { _synthetic: true, note: "not a record" },
});

// ---- The store of a setup ----

/** Opens the setup's store with the example key and runs `f` on it; closes it after. */
export async function withStore<T>(setup: Setup, f: (store: Store) => Promise<T>): Promise<T> {
  const store = okOf(
    await openStore({
      path: setup.storePath,
      key: storeKey(),
      busyTimeoutMs: 1_000,
      maxScenarioBytes: 65_536,
    }),
  );
  try {
    return await f(store);
  } finally {
    store.close();
  }
}

/** Adds these records of one account in one commit, as an import does. */
export function store(
  setup: Setup,
  accountId: string,
  documents: readonly ImportDocument[],
): Promise<void> {
  return withStore(setup, async ({ imports }) => {
    const { revision } = okOf(await imports.state(accountId));
    okOf(
      await imports.commit(accountId, revision, { state: EMPTY_STATE, insertRecords: documents }),
    );
  });
}

/** Replaces one stored record of an account. */
export function replace(setup: Setup, accountId: string, document: ImportDocument): Promise<void> {
  return withStore(setup, async ({ imports }) => {
    const { revision } = okOf(await imports.state(accountId));
    okOf(
      await imports.commit(accountId, revision, { state: EMPTY_STATE, updateRecords: [document] }),
    );
  });
}

/** Gives an account an event, a balance and a raw response next to its records. */
export function storeTheRest(setup: Setup, accountId: string, note: string): Promise<void> {
  return withStore(setup, async ({ imports }) => {
    const { revision } = okOf(await imports.state(accountId));
    okOf(
      await imports.commit(accountId, revision, {
        state: EMPTY_STATE,
        putRaw: { number: 1, document: { _synthetic: true, raw: note } },
        appendEvents: [{ _synthetic: true, event: note }],
        putBalance: { day: mar(10), document: { _synthetic: true, balance: note } },
      }),
    );
  });
}

/** Damages the stored form of one record, so that the store cannot open it (kind `storage`). */
export function damage(setup: Setup, accountId: string, id: string): void {
  const key = recordKey(storeKey(), accountId, id);
  const { changes } = withRaw(setup.storePath, (db) =>
    db
      .prepare("UPDATE import_records SET document = ? WHERE account_id = ? AND record_key = ?")
      .run(Buffer.from("not a sealed blob, synthetic bytes"), accountId, key),
  );
  if (changes !== 1) throw new Error("the test found no record to damage");
}

/**
 * Every row of the import data of every account, exactly as stored: state, revision, records, raw responses, events
 * and balances. Creates the store when there is none yet.
 */
export async function importRowsOf(setup: Setup): Promise<string[]> {
  await withStore(setup, () => Promise.resolve());
  return dumpStore(setup.storePath).filter((row) =>
    IMPORT_TABLES.some((table) => row.startsWith(`${table}: `)),
  );
}

// ---- Output (§ Output) ----

export const NOT_READ = (accountId: string, kind: string): string =>
  `${PREFIX}${accountId}: stored records not read: ${kind}`;
export const LEFT_OUT = (accountId: string): string => `${accountId}: not pushed, records not read`;
