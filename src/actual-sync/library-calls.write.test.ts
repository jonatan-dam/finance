// T057 Library calls: `create`, `update`, `remove` and `sync` (src/actual-sync/SPEC.md § The client › Library
// calls, "Writing" and "Sync"; acceptance criterion B12), with a stand-in library in memory.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze, m } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CREATES,
  DELETE,
  DONE,
  gives,
  LATER_SITES,
  opened,
} from "../../tests/helpers/library-calls.js";

const OPTIONS = { learnCategories: false, runTransfers: false };
const WRITES = LATER_SITES.filter(({ name }) => ["create", "update", "remove"].includes(name));

describe("B12 create", () => {
  it("calls addTransactions once, with the whole list in its order and both options false", async () => {
    const { client, calls } = await opened();
    expect(await client.create("act-001", deepFreeze([...CREATES].reverse()))).toStrictEqual(DONE);
    // toStrictEqual: a `payee_name` that is undefined or null, or any other field, is a difference.
    expect(calls).toStrictEqual([
      [
        "addTransactions",
        "act-001",
        [
          { date: "2026-03-13", amount: -5_000, cleared: false, imported_id: "r2" },
          {
            date: "2026-03-12",
            amount: -12_000,
            cleared: true,
            imported_id: "r1",
            payee_name: "GROCERY 1",
          },
        ],
        OPTIONS,
      ],
    ]);
  });

  it("passes the payee and the imported id on as they are", async () => {
    const payeeName = "  Grocery\t1 æøå ";
    const importedId = 'r1 "quoted"\n\u2028æøå '.repeat(150);
    const { client, calls } = await opened();
    await client.create("act-002", [
      { importedId, date: "2026-03-12", amount: m(0), payeeName, cleared: false },
    ]);
    expect(calls).toStrictEqual([
      [
        "addTransactions",
        "act-002",
        [
          {
            date: "2026-03-12",
            amount: 0,
            cleared: false,
            imported_id: importedId,
            payee_name: payeeName,
          },
        ],
        OPTIONS,
      ],
    ]);
  });

  it("an empty list gives ok without a call to the library", async () => {
    const { client, calls } = await opened();
    expect(await client.create("act-001", [])).toStrictEqual(DONE);
    expect(calls).toEqual([]);
  });
});

describe("B12 update and remove", () => {
  it("update sends the id and exactly the fields in changes", async () => {
    const date = "2026-03-12";
    const amount = m(-12_550);
    for (const changes of [
      { date },
      { amount },
      { amount: m(0) },
      { cleared: true },
      { cleared: false },
      { date, amount },
      { date, cleared: false },
      { amount, cleared: true },
      { date, amount, cleared: true },
    ]) {
      const { client, calls } = await opened();
      const update = deepFreeze({ actualId: "e-1", importedId: "r1", changes });
      expect(await client.update(update)).toStrictEqual(DONE);
      expect(calls).toStrictEqual([["updateTransaction", "e-1", changes]]);
    }
  });

  it("remove sends only the id", async () => {
    const { client, calls } = await opened();
    expect(await client.remove(DELETE)).toStrictEqual(DONE);
    expect(calls).toStrictEqual([["deleteTransaction", "e-1"]]);
  });
});

describe("B12 what the library returns is not used", () => {
  for (const { name, method, make } of WRITES)
    it(`${name} gives null for any answer, also an empty list for an entry that is gone`, async () => {
      for (const answer of [undefined, null, "ok", [], ["e-7"], { error: "invented" }, 0, false]) {
        const { client } = await opened({ [method]: gives(answer) });
        expect(await make(client), JSON.stringify(answer)).toStrictEqual(DONE);
      }
    });

  it("sync gives null for any answer", async () => {
    for (const answer of [undefined, null, "ok", [], { error: "invented" }]) {
      const { client, calls } = await opened({ sync: gives(answer) });
      expect(await client.sync(), JSON.stringify(answer)).toStrictEqual(DONE);
      expect(calls).toStrictEqual([["sync"]]);
    }
  });
});

describe("B12 a call gives ok only after the library has succeeded", () => {
  for (const { name, method, make } of LATER_SITES)
    it(`${name} waits for ${method}`, async () => {
      let succeed: (value: unknown) => void = () => undefined;
      const waiting = new Promise<unknown>((resolve) => (succeed = resolve));
      const { client, calls } = await opened({ [method]: () => waiting });
      let isDone = false;
      const result = make(client).then((r) => {
        isDone = true;
        return r;
      });
      // Everything that does not wait for the library has happened after this.
      await new Promise((resolve) => setImmediate(resolve));
      expect(calls.map(([called]) => called)).toEqual([method]);
      expect(isDone).toBe(false);
      succeed([]);
      expect(await result).toMatchObject({ ok: true });
    });
});
