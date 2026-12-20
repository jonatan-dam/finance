// T057 Library calls: `accounts` and `entries` (src/actual-sync/SPEC.md § The client › Library calls, "Reading";
// acceptance criteria B8 and B9), with a stand-in library in memory. The answers go through the app's own check,
// as they do in a run.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  gives,
  opened,
  readEntry,
  transaction,
  without,
} from "../../tests/helpers/library-calls.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure, success } from "../../tests/helpers/library.js";

const accountsFrom = async (answer: unknown) =>
  (await opened({ getAccounts: gives(answer) })).client.accounts();
const entriesFrom = async (answer: unknown) =>
  (await opened({ getTransactions: gives(answer) })).client.entries("act-001");

const ACCOUNT = { id: "act-001", closed: false };

describe("B8 accounts", () => {
  it("open and closed accounts, in the library's order, with one call to the library", async () => {
    const s = await opened({
      getAccounts: gives([
        { id: "act-003", closed: true },
        { id: "act-001", closed: false },
        { id: "act-002", closed: true },
      ]),
    });
    expect(await s.client.accounts()).toStrictEqual(
      success([
        { actualAccountId: "act-003", closed: true },
        { actualAccountId: "act-001", closed: false },
        { actualAccountId: "act-002", closed: true },
      ]),
    );
    expect(s.calls).toStrictEqual([["getAccounts"]]);
  });

  it("no accounts", async () => {
    expect(await accountsFrom([])).toStrictEqual(success([]));
  });

  it("further fields change nothing", async () => {
    const more = { name: "Invented", offbudget: true, balance_current: 12.5, actualAccountId: "x" };
    expect(await accountsFrom([{ ...ACCOUNT, ...more }])).toStrictEqual(
      success([{ actualAccountId: "act-001", closed: false }]),
    );
  });
});

describe("B8 entries", () => {
  it("getTransactions gets the account id and no dates", async () => {
    const s = await opened();
    await s.client.entries("act-007");
    expect(s.calls).toStrictEqual([["getTransactions", "act-007"]]);
  });

  it("every field, in the library's order and not sorted by date or id", async () => {
    expect(
      await entriesFrom([
        transaction({ id: "e-3", date: "2005-01-03", amount: 5_000, cleared: false }),
        transaction({ id: "e-1", date: "2035-01-03", amount: 0 }),
        transaction({ id: "e-2", date: "2024-02-29", amount: -1, reconciled: true }),
      ]),
    ).toStrictEqual(
      success([
        readEntry({ actualId: "e-3", date: "2005-01-03", amount: 5_000, cleared: false }),
        readEntry({ actualId: "e-1", date: "2035-01-03", amount: 0 }),
        readEntry({ actualId: "e-2", date: "2024-02-29", amount: -1, reconciled: true }),
      ]),
    );
  });

  it("no entries", async () => {
    expect(await entriesFrom([])).toStrictEqual(success([]));
  });

  it('importedId: null when imported_id is null or missing, and any text as it is, also ""', async () => {
    const text = ' "R1"\n\u2028æøå '.repeat(200);
    expect(
      await entriesFrom([
        transaction({ id: "e-1", imported_id: null }),
        without(transaction({ id: "e-2" }), "imported_id"),
        transaction({ id: "e-3", imported_id: "" }),
        transaction({ id: "e-4", imported_id: text }),
      ]),
    ).toStrictEqual(
      success([
        readEntry({ actualId: "e-1", importedId: null }),
        readEntry({ actualId: "e-2", importedId: null }),
        readEntry({ actualId: "e-3", importedId: "" }),
        readEntry({ actualId: "e-4", importedId: text }),
      ]),
    );
  });

  it("transfer: true when transfer_id is a text, false when it is null or missing", async () => {
    expect(
      await entriesFrom([
        transaction({ id: "e-1", transfer_id: "e-9" }),
        transaction({ id: "e-2", transfer_id: null }),
        without(transaction({ id: "e-3" }), "transfer_id"),
      ]),
    ).toStrictEqual(
      success([
        readEntry({ actualId: "e-1", transfer: true }),
        readEntry({ actualId: "e-2" }),
        readEntry({ actualId: "e-3" }),
      ]),
    );
  });

  it("a split is given once, as its parent with the full amount; its parts are not read", async () => {
    const part = { is_child: true, parent_id: "e-1" };
    const split = transaction({
      is_parent: true,
      subtransactions: [
        transaction({ ...part, id: "e-1a", amount: -7_000 }),
        // Wrong in every way, but no one looks at it.
        { ...part, amount: 0.5, date: "never" },
        null,
      ],
    });
    expect(await entriesFrom([split, transaction({ id: "e-2" })])).toStrictEqual(
      success([readEntry({ split: true }), readEntry({ actualId: "e-2" })]),
    );
  });

  it("further fields change nothing", async () => {
    const more = {
      category: "Invented",
      notes: "invented",
      payee: "p-1",
      sort_order: 1.5,
      tombstone: false,
      actualId: "x",
      split: true,
      transfer: true,
    };
    expect(await entriesFrom([transaction(more)])).toStrictEqual(success([readEntry()]));
  });
});

describe("B9 a wrong answer gives invalid-response", () => {
  const READS = [
    ["accounts", accountsFrom, ACCOUNT],
    ["entries", entriesFrom, transaction()],
  ] as const;

  for (const [call, from, good] of READS) {
    it(`${call}: an answer that is not a list`, async () => {
      for (const answer of [undefined, null, {}, { 0: good, length: 1 }, { data: [good] }, "", 0])
        expect(await from(answer), JSON.stringify(answer)).toStrictEqual(
          failure("invalid-response"),
        );
    });

    it(`${call}: an item that is not an object, after a good one or before it`, async () => {
      for (const item of [undefined, null, "act-001", 7, true, []])
        for (const list of [
          [good, item],
          [item, good],
        ])
          expect(await from(list), JSON.stringify(list)).toStrictEqual(failure("invalid-response"));
    });
  }

  it("accounts: an item without id or closed, or with a wrong type in one of them", async () => {
    const other = { id: "act-002", closed: false };
    for (const item of [
      without(ACCOUNT, "id"),
      without(ACCOUNT, "closed"),
      { ...ACCOUNT, id: 1 },
      { ...ACCOUNT, id: null },
      { ...ACCOUNT, id: "" },
      { ...ACCOUNT, closed: 0 },
      { ...ACCOUNT, closed: null },
      { ...ACCOUNT, closed: "false" },
    ])
      expect(await accountsFrom([other, item]), JSON.stringify(item)).toStrictEqual(
        failure("invalid-response"),
      );
  });

  for (const field of ["id", "amount", "date", "cleared", "reconciled", "is_parent"])
    it(`entries: an item without ${field}`, async () => {
      const item = without(transaction(), field);
      expect(await entriesFrom([transaction({ id: "e-0" }), item])).toStrictEqual(
        failure("invalid-response"),
      );
    });

  const WRONG: Readonly<Record<string, readonly unknown[]>> = {
    id: [1, null, ""],
    amount: [0.5, -120.5, Number.NaN, Infinity, 2 ** 53, "-12000", null, true],
    date: ["2026-02-30", "2026-13-01", "2026-3-12", "12.03.2026", "", 20_260_312, null],
    cleared: [1, 0, "true", null],
    reconciled: [1, 0, "false", null],
    is_parent: [1, 0, "false", null],
    imported_id: [5, 0, false, {}],
    transfer_id: ["", 5, 0, false, true, {}],
    is_child: [true],
  };
  for (const [field, values] of Object.entries(WRONG))
    it(`entries: an item with a wrong ${field}: ${values.map((v) => (typeof v === "number" ? String(v) : JSON.stringify(v))).join(", ")}`, async () => {
      for (const value of values)
        expect(
          await entriesFrom([transaction({ id: "e-0" }), transaction({ [field]: value })]),
          String(value),
        ).toStrictEqual(failure("invalid-response"));
    });
});
