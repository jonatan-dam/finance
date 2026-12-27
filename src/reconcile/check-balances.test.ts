// T089 reconcile: checkBalances reads the store and gives one result per account (src/reconcile/SPEC.md § Reading
// the stored data; acceptance criteria BC9 and BC10). A real store in a temporary directory, or a repository that
// notes its calls. Console is spied in every test (BC12). The failures are in check-balances.failures.test.ts. All
// data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bal,
  checkedConfig,
  configFor,
  EXAMPLES,
  example,
  fakeImports,
  inputOf,
  NOTHING_STORED,
  readsOf,
  rec,
  type StoredAccount,
  save,
  storedOf,
  storedUnbooked,
  TOO_FEW,
  withAccounts,
} from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards } from "../../tests/helpers/scenarios.js";
import { checkBalances, compareBalances } from "./index.js";

installGuards();

const A = "acc-001";
const B = "acc-002";
const B1 = example("B1");
const B3 = example("B3");
const CHECK = "profiles.profile-b.balance_check";

describe("BC9 one result per configured account, in config order", () => {
  it("each account gets the result of its own data", async () => {
    const data = { [A]: storedOf(A, B3.input), [B]: storedOf(B, B1.input) };
    expect(await checkBalances(fakeImports(data).imports, checkedConfig())).toStrictEqual([
      { accountId: A, result: B3.expected },
      { accountId: B, result: B1.expected },
    ]);
  });

  it("the order is that of the config, not of the ids or the store", async () => {
    const ids = ["acc-003", "acc-001", "acc-002"];
    const data = Object.fromEntries([...ids].sort().map((id) => [id, storedOf(id, B1.input)]));
    const { imports, calls } = fakeImports(data);
    const results = await checkBalances(imports, withAccounts(checkedConfig(), ids));
    expect(results.map(({ accountId }) => accountId)).toEqual(ids);
    expect(calls).toEqual(readsOf(...ids));
  });

  it("without accounts the list is empty, and nothing is read", async () => {
    const { imports, calls } = fakeImports({});
    expect(await checkBalances(imports, withAccounts(checkedConfig(), []))).toStrictEqual([]);
    expect(calls).toEqual([]);
  });

  it("each account is read with its own rules", async () => {
    const config = checkedConfig(["accounts[1].balance_check_from", mar(2)]);
    const data = { [A]: storedOf(A, B3.input), [B]: storedOf(B, B3.input) };
    expect(await checkBalances(fakeImports(data).imports, config)).toStrictEqual([
      { accountId: A, result: B3.expected },
      { accountId: B, result: example("B17").expected },
    ]);
  });
});

describe("BC9 what checkBalances reads", () => {
  it("balances, imported day and records, once each and in that order, one account after the other", async () => {
    const { imports, calls } = fakeImports({
      [A]: storedOf(A, B1.input),
      [B]: storedOf(B, B3.input),
    });
    await checkBalances(imports, checkedConfig());
    expect(calls).toEqual([
      `balances ${A}`,
      `state ${A}`,
      `records ${A}`,
      `balances ${B}`,
      `state ${B}`,
      `records ${B}`,
    ]);
  });

  it("the same three reads for an account of which nothing is stored: unknown, too-few-balances", async () => {
    const { imports, calls } = fakeImports({ [A]: NOTHING_STORED, [B]: NOTHING_STORED });
    expect(await checkBalances(imports, checkedConfig())).toStrictEqual([
      { accountId: A, result: TOO_FEW },
      { accountId: B, result: TOO_FEW },
    ]);
    expect(calls).toEqual(readsOf(A, B));
  });

  it("nothing for an account without rules; its result is unknown with the reason", async () => {
    const data = { [A]: storedOf(A, B1.input), [B]: storedOf(B, B1.input) };
    const first = fakeImports(data);
    expect(
      await checkBalances(first.imports, checkedConfig(["accounts[0].bank", "bank-a"])),
    ).toStrictEqual([
      { accountId: A, result: { kind: "unknown", reason: "not-configured" } },
      { accountId: B, result: B1.expected },
    ]);
    expect(first.calls).toEqual(readsOf(B));
    const second = fakeImports(data);
    const reason = "balance-includes-pending";
    expect(
      await checkBalances(second.imports, checkedConfig([`${CHECK}.includes_pending`, true])),
    ).toStrictEqual([
      { accountId: A, result: { kind: "unknown", reason } },
      { accountId: B, result: { kind: "unknown", reason } },
    ]);
    expect(second.calls).toEqual([]);
  });

  it("the stored data is the same before and after, for a good account and one with a fault", async () => {
    const { path, store } = await freshStore();
    await save(store.imports, A, storedOf(A, B3.input));
    const good = storedOf(B, B1.input);
    const [first] = good.balances;
    const fault = { day: mar(9), document: { note: "synthetic, not a balance" } };
    await save(store.imports, B, { ...good, balances: first ? [first, fault] : [fault] });
    const before = dumpStore(path);
    expect(await checkBalances(store.imports, checkedConfig())).toStrictEqual([
      { accountId: A, result: B3.expected },
      { accountId: B, result: { kind: "error", code: "stored-invalid" } },
    ]);
    expect(dumpStore(path)).toEqual(before);
  });
});

/** The result of acc-001 in a real store that holds `stored`, with the rules of `input`. */
async function checkStored(stored: StoredAccount, rules = B1.input.rules) {
  const { store } = await freshStore();
  await save(store.imports, A, stored);
  const [result] = await checkBalances(store.imports, withAccounts(configFor(rules), [A]));
  return result?.result;
}

describe("BC10 the result of compareBalances for the data of a real store", () => {
  it.each(EXAMPLES)("$name", async ({ input, expected }) => {
    expect(await checkStored(storedOf(A, input), input.rules)).toStrictEqual(expected);
  });

  it("the number of a balance comes from its rawRef, not from its place in the list", async () => {
    // By day the order is 2, 1 (the clock was put back); by number it is 1, 2.
    const input = inputOf(
      [bal(1, 100_000, { day: mar(5) }), bal(2, 88_000, { day: mar(4) })],
      [rec(1, "2026-02-20", -5_000)],
    );
    const result = await checkStored(storedOf(A, input));
    expect(result).toStrictEqual(compareBalances(input));
    expect(result).toMatchObject({ from: mar(5), to: mar(4), difference: -12_000 });
  });

  it("numbers of more than one digit are compared as numbers", async () => {
    const input = inputOf(
      [bal(9, 100_000), bal(10, 88_000), bal(11, 80_000)],
      [rec(1, "2026-02-20", -5_000), rec(10, mar(10), -12_000), rec(100, mar(10), -8_000)],
    );
    const result = await checkStored(storedOf(A, input));
    expect(result).toStrictEqual(compareBalances(input));
    expect(result).toMatchObject({ kind: "unconfirmed", compared: 3, difference: -8_000 });
  });

  it("a state without an imported day gives unknown, too-few-balances", async () => {
    expect(await checkStored(storedOf(A, { ...B1.input, importedTo: null }))).toStrictEqual(
      TOO_FEW,
    );
  });

  it("pending and vanished records have no effect, whatever their rawRef", async () => {
    const stored = storedOf(A, B1.input);
    const statuses = ["pending", "vanished"] as const;
    // Alone, counted as booked, each would change the sum or fail the check of a rawRef.
    for (const status of statuses)
      for (const [i, ref] of [`raw:${A}:1`, `raw:${A}:2`, "raw:synthetic", ""].entries()) {
        const extra = storedUnbooked(A, status, -7_000 - i, ref);
        const records = [...stored.records, extra];
        expect(await checkStored({ ...stored, records }), `${status} ${ref}`).toStrictEqual(
          B1.expected,
        );
      }
  });

  it("a pending record does not count as the first import of the records", async () => {
    // Without booked records both balances are used; a booked record 2 of 03-01 would leave out balance 1.
    const input = inputOf([bal(1, 100_000), bal(2, 88_000)]);
    const records = [storedUnbooked(A, "pending", -12_000, `raw:${A}:2`)];
    expect(await checkStored({ ...storedOf(A, input), records })).toMatchObject({
      kind: "unconfirmed",
      compared: 2,
      difference: -12_000,
    });
  });
});
