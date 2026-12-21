// T058 Library calls: the real library within all limits of § Library process, on an invented budget that a test
// program creates in the work folder without a server (src/actual-sync/SPEC.md § The client › Library calls,
// "Opening", "Reading" and "Writing"; acceptance criterion B11). The program gives `libraryCalls` the real library
// with only `init`, `downloadBudget`, `getBudgets` and `sync` replaced, because they need a server. It is started
// with `libraryStarter`, and may read the `readable` of `actualLibraryProgram()` plus its own directory. Each test
// has its own generous time limit, because the library is large.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  GENEROUS_MS,
  type MadeBudget,
  madeIn,
  offlineBudgetProgram,
  SEED,
  STEP_MS,
} from "../../tests/helpers/actual-real.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  installLibraryCleanup,
  realClient,
  runFolder,
  success,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makePlace } from "../../tests/helpers/work-folder.js";
import type { ActualClient, ActualEntry, ClientResult, EntryCreate } from "./index.js";

installLibraryCleanup();

type Opened = { readonly client: ActualClient; readonly made: MadeBudget };

/** A real client whose program has made the invented budget and opened it; closed after the test. */
async function openBudget(): Promise<Opened> {
  const place = makePlace();
  const client = realClient(place, offlineBudgetProgram(place), { stepTimeoutMs: STEP_MS });
  expect(await client.open()).toStrictEqual(success({ serverVersion: null }));
  return { client, made: madeIn(runFolder(place)) };
}

/** The value of a result that must have succeeded. */
function valueOf<T>(result: ClientResult<T>): T {
  if (!result.ok) throw new Error(`the call failed: ${result.error}`);
  return result.value;
}

const entriesOf = async (client: ActualClient, account: string): Promise<readonly ActualEntry[]> =>
  valueOf(await client.entries(account));

/** The one entry with this `importedId`. */
function withImportedId(entries: readonly ActualEntry[], importedId: string): ActualEntry {
  const found = entries.filter((e) => e.importedId === importedId);
  expect(found, importedId.slice(0, 40)).toHaveLength(1);
  return found[0] as ActualEntry;
}

/** The one entry with this `actualId`. */
function withId(entries: readonly ActualEntry[], actualId: string): ActualEntry {
  const found = entries.filter((e) => e.actualId === actualId);
  expect(found).toHaveLength(1);
  return found[0] as ActualEntry;
}

/** A library item as "Reading" passes it on (SPEC table), from what the library itself gave. */
function asRead(item: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return {
    actualId: item["id"],
    importedId: item["imported_id"] ?? null,
    amount: item["amount"],
    date: item["date"],
    cleared: item["cleared"],
    reconciled: item["reconciled"],
    split: item["is_parent"],
    transfer: typeof item["transfer_id"] === "string" && item["transfer_id"] !== "",
  };
}

/** An entry for `create`, invented. */
const create = (o: Partial<EntryCreate> & Pick<EntryCreate, "importedId">): EntryCreate => ({
  date: "2026-04-01",
  amount: m(-25_000),
  payeeName: null,
  cleared: false,
  ...o,
});

/** Creates the entries in the open account and gives the account's entries afterwards. */
async function created(
  { client, made }: Opened,
  creates: readonly EntryCreate[],
): Promise<readonly ActualEntry[]> {
  expect(await client.create(made.accounts.open, creates)).toStrictEqual(success(null));
  return entriesOf(client, made.accounts.open);
}

/** 2000 UTF-16 code units with double and single quotes, line feeds and letters outside ASCII. */
const LONG_IMPORTED_ID = (() => {
  const piece = `Synthetic "quoted" 'single'\nline\r\nÆØÅ æøå ü – € 日本 🙂 `;
  const repeated = piece.repeat(Math.floor(2000 / piece.length));
  return repeated + "x".repeat(2000 - repeated.length);
})();

describe("B11 the real library on an invented budget in the work folder, without a server", () => {
  it(
    "open gives ok, and loading the budget that is already open changes nothing in what is read",
    async () => {
      const { client, made } = await openBudget();
      // What the library gave right after making the budget, before `open` loaded it again.
      expect(valueOf(await client.accounts())).toStrictEqual(
        made.read.accounts.map((a) => ({ actualAccountId: a["id"], closed: a["closed"] })),
      );
      for (const name of ["open", "other", "closed"] as const)
        expect(await entriesOf(client, made.accounts[name]), name).toStrictEqual(
          made.read.entries[name].map(asRead),
        );
    },
    GENEROUS_MS,
  );

  it(
    "reads a closed account, a split, a transfer and a reconciled entry as in Reading",
    async () => {
      const { client, made } = await openBudget();
      const accounts = valueOf(await client.accounts());
      expect(accounts).toEqual(
        expect.arrayContaining([
          { actualAccountId: made.accounts.open, closed: false },
          { actualAccountId: made.accounts.other, closed: false },
          { actualAccountId: made.accounts.closed, closed: true },
        ]),
      );
      const open = await entriesOf(client, made.accounts.open);
      const plain = { importedId: null, reconciled: false, split: false, transfer: false };
      expect(withId(open, made.ids.handTyped)).toStrictEqual({
        ...plain,
        actualId: made.ids.handTyped,
        amount: SEED.handTyped.amount,
        date: SEED.handTyped.date,
        cleared: SEED.handTyped.cleared,
      });
      // A split is given once, as its parent with the full amount; its parts are not read.
      expect(withId(open, made.ids.split)).toStrictEqual({
        ...plain,
        actualId: made.ids.split,
        amount: SEED.split.amount,
        date: SEED.split.date,
        cleared: true,
        split: true,
      });
      expect(made.ids.splitParts).toHaveLength(SEED.split.parts.length);
      for (const part of made.ids.splitParts)
        expect(open.map((e) => e.actualId)).not.toContain(part);
      expect(withId(open, made.ids.transfer)).toStrictEqual({
        ...plain,
        actualId: made.ids.transfer,
        amount: SEED.transfer.amount,
        date: SEED.transfer.date,
        cleared: true,
        transfer: true,
      });
      expect(withId(open, made.ids.reconciled)).toStrictEqual({
        ...plain,
        actualId: made.ids.reconciled,
        amount: SEED.reconciled.amount,
        date: SEED.reconciled.date,
        cleared: true,
        reconciled: true,
      });
      // The other side of the transfer, in the other account.
      const other = await entriesOf(client, made.accounts.other);
      expect(withId(other, made.ids.transferOther)).toMatchObject({
        amount: -SEED.transfer.amount,
        date: SEED.transfer.date,
        transfer: true,
      });
      expect(await entriesOf(client, made.accounts.closed)).toStrictEqual([]);
    },
    GENEROUS_MS,
  );

  it(
    "creates entries with and without a payee, and reads them back with the same date, amount, cleared status and imported_id",
    async () => {
      const opened = await openBudget();
      const before = await entriesOf(opened.client, opened.made.accounts.open);
      const creates = [
        create({
          importedId: "t058-with-payee",
          date: "2026-04-01",
          amount: m(-25_000),
          payeeName: "Synthetic café",
          cleared: false,
        }),
        create({
          importedId: "t058-without-payee",
          date: "2026-04-02",
          amount: m(40_000),
          payeeName: null,
          cleared: true,
        }),
      ];
      const after = await created(opened, creates);
      expect(after).toHaveLength(before.length + creates.length);
      for (const c of creates)
        expect(withImportedId(after, c.importedId)).toMatchObject({
          importedId: c.importedId,
          date: c.date,
          amount: c.amount,
          cleared: c.cleared,
          reconciled: false,
          split: false,
          transfer: false,
        });
    },
    GENEROUS_MS,
  );

  it(
    "changes each of date, amount and cleared status alone and all three together, and deletes one",
    async () => {
      const opened = await openBudget();
      const { client, made } = opened;
      const base = { date: "2026-04-01", amount: m(-25_000), cleared: false } as const;
      const names = ["t058-date", "t058-amount", "t058-cleared", "t058-all", "t058-delete"];
      const first = await created(
        opened,
        names.map((importedId) => create({ importedId, ...base })),
      );
      const idOf = (importedId: string) => withImportedId(first, importedId).actualId;
      const changes = {
        "t058-date": { date: "2026-04-09" },
        "t058-amount": { amount: m(-26_000) },
        "t058-cleared": { cleared: true },
        "t058-all": { date: "2026-05-01", amount: m(27_000), cleared: true },
      } as const;
      for (const [importedId, change] of Object.entries(changes))
        expect(
          await client.update({ actualId: idOf(importedId), importedId, changes: change }),
          importedId,
        ).toStrictEqual(success(null));
      const gone = { actualId: idOf("t058-delete"), importedId: "t058-delete" };
      expect(await client.remove(gone)).toStrictEqual(success(null));

      const after = await entriesOf(client, made.accounts.open);
      for (const [importedId, change] of Object.entries(changes))
        expect(withImportedId(after, importedId), importedId).toStrictEqual({
          actualId: idOf(importedId),
          importedId,
          ...base,
          ...change,
          reconciled: false,
          split: false,
          transfer: false,
        });
      expect(after.map((e) => e.actualId)).not.toContain(gone.actualId);
      expect(after).toHaveLength(first.length - 1);
    },
    GENEROUS_MS,
  );

  it(
    "an imported_id of 2000 characters with quotes, line feeds and letters outside ASCII comes back unchanged",
    async () => {
      expect(LONG_IMPORTED_ID).toHaveLength(2000);
      expect(LONG_IMPORTED_ID).toMatch(/"[^]*'[^]*\n[^]*æøå[^]*日本[^]*🙂/u);
      const opened = await openBudget();
      const after = await created(opened, [create({ importedId: LONG_IMPORTED_ID })]);
      expect(withImportedId(after, LONG_IMPORTED_ID).importedId).toBe(LONG_IMPORTED_ID);
    },
    GENEROUS_MS,
  );

  it(
    "entries dated 2005-01-03 and 2035-01-03 are read too",
    async () => {
      const opened = await openBudget();
      const after = await created(opened, [
        create({ importedId: "t058-early", date: "2005-01-03" }),
        create({ importedId: "t058-late", date: "2035-01-03" }),
      ]);
      expect(withImportedId(after, "t058-early").date).toBe("2005-01-03");
      expect(withImportedId(after, "t058-late").date).toBe("2035-01-03");
    },
    GENEROUS_MS,
  );

  it(
    "creating an entry equal to a hand-typed one gives two entries",
    async () => {
      const opened = await openBudget();
      const { handTyped } = SEED;
      const after = await created(opened, [
        create({
          importedId: "t058-like-hand-typed",
          date: handTyped.date,
          amount: m(handTyped.amount),
          payeeName: handTyped.payee,
          cleared: handTyped.cleared,
        }),
      ]);
      const alike = after.filter((e) => e.date === handTyped.date && e.amount === handTyped.amount);
      expect(alike.map((e) => [e.actualId, e.importedId])).toEqual(
        expect.arrayContaining([
          [opened.made.ids.handTyped, null],
          [withImportedId(after, "t058-like-hand-typed").actualId, "t058-like-hand-typed"],
        ]),
      );
      expect(alike).toHaveLength(2);
    },
    GENEROUS_MS,
  );
});
