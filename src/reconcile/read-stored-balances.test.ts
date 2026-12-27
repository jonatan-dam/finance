// T113 reconcile: readStoredBalances reads the balances and the imported day of one account (src/push-command/SPEC.md
// § Balance in Actual, "Reading and checking", with the checks of src/reconcile/SPEC.md § Reading the stored data;
// acceptance criterion BA6). A repository that notes its calls, or a real store in a temporary directory. Console is
// spied in every test. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACTUAL_EXAMPLES,
  actualExample,
  storedPart,
  wrongRefs,
} from "../../tests/helpers/actual-comparison.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accountOf,
  bal,
  balanceDocument,
  checkedConfig,
  configFor,
  fakeImports,
  inputOf,
  NOTHING_STORED,
  rawRef,
  RULES,
  type StoredAccount,
  save,
  stateOf,
  storedOf,
} from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards } from "../../tests/helpers/scenarios.js";
import type { AccountConfig, InstanceConfig } from "../config/index.js";
import type { StoredBalancesResult } from "./index.js";
import { readStoredBalances } from "./index.js";

installGuards();

const A = "acc-001";
const B = "acc-002";
const M = Number.MAX_SAFE_INTEGER;
const { input: J1 } = actualExample("J1");
const GOOD = storedOf(A, J1);
const READ: StoredBalancesResult = { kind: "read", value: storedPart(J1) };

type Fail = NonNullable<Parameters<typeof fakeImports>[1]>;

/** The result for acc-001 that holds `stored`, and the calls. The records of the store are never needed. */
async function readA(stored: StoredAccount, fail?: Fail, config = checkedConfig()) {
  const { imports, calls } = fakeImports({ [A]: stored }, fail);
  const result = await readStoredBalances(imports, accountOf(config, A), config);
  return { result, calls };
}

const BOTH_READS = [`balances ${A}`, `state ${A}`];
const failure = (code: string) => ({ kind: "error", code });

describe("BA6 without rules the result is unknown with the reason of balanceCheckRules, and nothing is read", () => {
  const CHECK = "profiles.profile-b.balance_check";
  const config = checkedConfig();
  const account = accountOf(config, A);
  const pending = checkedConfig([`${CHECK}.includes_pending`, true]);
  const elsewhere = checkedConfig(["accounts[0].bank", "bank-a"]);
  const CASES: Readonly<Record<string, readonly [AccountConfig, InstanceConfig, string]>> = {
    "a bank without a balance check": [accountOf(elsewhere, A), elsewhere, "not-configured"],
    "a bank that is not in the config": [{ ...account, bank: "bank-x" }, config, "not-configured"],
    "a balance that includes pending items": [
      accountOf(pending, A),
      pending,
      "balance-includes-pending",
    ],
  };

  it.each(Object.entries(CASES))("%s", async (_name, [its, whole, reason]) => {
    const { imports, calls } = fakeImports({ [A]: GOOD });
    expect(await readStoredBalances(imports, its, whole)).toStrictEqual({
      kind: "unknown",
      reason,
    });
    expect(calls).toEqual([]);
  });
});

describe("BA6 with rules it gives the balances, the imported day and the rules as read", () => {
  it("reads the balances and the state once each, in that order, and never the records", async () => {
    const { result, calls } = await readA(GOOD);
    expect(result).toStrictEqual(READ);
    expect(calls).toEqual(BOTH_READS);
  });

  it("only the account asked for is read, with its own rules", async () => {
    const other = inputOf([bal(4, 7_000)]);
    const config = checkedConfig(["accounts[1].balance_check_from", mar(3)]);
    const { imports, calls } = fakeImports({ [A]: GOOD, [B]: storedOf(B, other) });
    expect(await readStoredBalances(imports, accountOf(config, B), config)).toStrictEqual({
      kind: "read",
      value: {
        balances: other.balances,
        importedTo: mar(4),
        rules: { ...RULES, from: mar(3) },
      },
    });
    expect(calls).toEqual([`balances ${B}`, `state ${B}`]);
  });

  it("the rules come from the config: type, sign, first day and tolerance", async () => {
    const rules = {
      balanceType: "CLBD",
      sign: "owed_positive",
      from: mar(2),
      toleranceOre: m(250),
    } as const;
    const { result } = await readA(GOOD, undefined, configFor(rules));
    // Every balance is given, whether it is usable or not.
    expect(result).toStrictEqual({ kind: "read", value: { ...storedPart(J1), rules } });
  });

  it("an account of which nothing is stored: no balances and importedTo null", async () => {
    const { result, calls } = await readA(NOTHING_STORED);
    expect(result).toStrictEqual({
      kind: "read",
      value: { balances: [], importedTo: null, rules: RULES },
    });
    expect(calls).toEqual(BOTH_READS);
  });

  it("a state without an imported day gives importedTo null, with the balances", async () => {
    const { result } = await readA({ ...GOOD, state: stateOf(null) });
    expect(result).toStrictEqual({ kind: "read", value: { ...storedPart(J1), importedTo: null } });
  });

  it("records that are not valid have no effect, because they are not read", async () => {
    const records = [{ id: "x", document: { note: "synthetic, not a record" } }];
    expect((await readA({ ...GOOD, records })).result).toStrictEqual(READ);
  });

  it("from a real store it gives the data of each example, and the stored data is the same afterwards", async () => {
    for (const { name, input } of ACTUAL_EXAMPLES) {
      const { path, store } = await freshStore();
      await save(store.imports, A, storedOf(A, input));
      const before = dumpStore(path);
      const config = configFor(input.rules);
      expect(
        await readStoredBalances(store.imports, accountOf(config, A), config),
        name,
      ).toStrictEqual({ kind: "read", value: storedPart(input) });
      expect(dumpStore(path), name).toEqual(before);
      store.close();
    }
  }, 20_000);
});

/** GOOD with its second balance replaced by `document`. */
const withBalance = (document: unknown): StoredAccount => ({
  ...GOOD,
  balances: GOOD.balances.map((b, i) => (i === 1 ? { ...b, document } : b)),
});
const SECOND = balanceDocument(A, bal(2, 88_000));

async function expectBalanceRefused(document: unknown, about: string): Promise<void> {
  const { result, calls } = await readA(withBalance(document));
  expect(result, about).toStrictEqual(failure("stored-invalid"));
  expect(calls, about).toEqual([`balances ${A}`]);
}

describe("BA6 a fault in a stored balance gives stored-invalid, and the state is not read", () => {
  it("the balance that the faults below start from is accepted", async () => {
    expect((await readA(withBalance(SECOND))).result).toStrictEqual(READ);
  });

  it("a missing key", async () => {
    const keys = Object.keys(SECOND);
    expect(keys).toHaveLength(5);
    for (const missing of keys)
      await expectBalanceRefused(
        Object.fromEntries(Object.entries(SECOND).filter(([key]) => key !== missing)),
        missing,
      );
  });

  it("an extra key, also in place of another", async () => {
    await expectBalanceRefused({ ...SECOND, note: "extra" }, "extra");
    const { referenceDate, ...rest } = SECOND;
    await expectBalanceRefused({ ...rest, reference_date: referenceDate }, "renamed");
  });

  it("a document that is no object", async () => {
    for (const document of [null, [], [SECOND], "text", 5, true])
      await expectBalanceRefused(document, JSON.stringify(document));
  });

  it("another account", async () => {
    for (const accountId of [B, "ACC-001", "", null])
      await expectBalanceRefused({ ...SECOND, accountId }, String(accountId));
  });

  it("an amount that is not Money", async () => {
    for (const amount of [1.5, M + 1, -M - 1, -0, Number.NaN, "88000", null, true])
      await expectBalanceRefused({ ...SECOND, amount }, `${typeof amount} ${String(amount)}`);
  });

  it("an empty type, or one that is no text", async () => {
    for (const balanceType of ["", null, 5, ["ITBD"]])
      await expectBalanceRefused({ ...SECOND, balanceType }, JSON.stringify(balanceType));
  });

  it("a wrong reference date, while a leap day is accepted", async () => {
    for (const referenceDate of ["", "2026-02-30", "2100-02-29", "2026-3-2", 20_260_302, undefined])
      await expectBalanceRefused({ ...SECOND, referenceDate }, String(referenceDate));
    const { result } = await readA(withBalance({ ...SECOND, referenceDate: "2028-02-29" }));
    expect(result).toMatchObject({ value: { balances: [{}, { referenceDate: "2028-02-29" }] } });
  });

  it("a wrong rawRef, while the largest safe integer is accepted as a number", async () => {
    for (const ref of [...wrongRefs(A), null, 2])
      await expectBalanceRefused({ ...SECOND, rawRef: ref }, JSON.stringify(ref));
    const { result } = await readA(withBalance({ ...SECOND, rawRef: rawRef(A, M) }));
    expect(result).toMatchObject({ value: { balances: [{ number: 1 }, { number: M }] } });
  });

  it("a number that occurs twice", async () => {
    await expectBalanceRefused({ ...SECOND, rawRef: rawRef(A, 1) }, "twice");
  });

  it("each of these faults in a balance of another type, which is not compared", async () => {
    const unused = { ...SECOND, balanceType: "CLBD" };
    expect((await readA(withBalance(unused))).result).toMatchObject({ kind: "read" });
    await expectBalanceRefused({ ...unused, note: "extra" }, "extra key");
    await expectBalanceRefused({ ...unused, amount: 1.5 }, "amount");
    await expectBalanceRefused({ ...unused, referenceDate: "2026-02-30" }, "date");
    await expectBalanceRefused({ ...unused, rawRef: rawRef(A, 0) }, "rawRef");
    await expectBalanceRefused({ ...unused, rawRef: rawRef(A, 1) }, "number twice");
  });
});

describe("BA6 a failure of a read gives its code, and nothing more is read", () => {
  const CASES = [
    ["balances", BOTH_READS.slice(0, 1)],
    ["state", BOTH_READS],
  ] as const;

  it("a state that is not valid gives stored-invalid", async () => {
    for (const state of [
      { note: "synthetic, not a state" },
      { ...stateOf(mar(2)), importedTo: "2026-02-30" },
    ]) {
      const { result, calls } = await readA({ ...GOOD, state });
      expect(result).toStrictEqual(failure("stored-invalid"));
      expect(calls).toEqual(BOTH_READS);
    }
  });

  it.each(CASES)("an error of %s gives storage", async (read, reads) => {
    for (const kind of ["storage", "not-found", "already-exists", "revision-conflict"] as const) {
      const answer = () => Promise.resolve({ ok: false as const, error: { kind } });
      const { result, calls } = await readA(GOOD, { accountId: A, read, answer });
      expect(result, kind).toStrictEqual(failure("storage"));
      expect(calls, kind).toEqual(reads);
    }
  });

  it.each(CASES)(
    "a rejection of %s gives storage, whatever it rejects with",
    async (read, reads) => {
      const marked = new Error("SYNTHETIC-MARKER", { cause: "SYNTHETIC-MARKER" });
      for (const error of [marked, new RangeError("synthetic"), "text", undefined]) {
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a store must not be trusted
        const answer = () => Promise.reject(error);
        const { result, calls } = await readA(GOOD, { accountId: A, read, answer });
        expect(result, String(error)).toStrictEqual(failure("storage"));
        expect(calls, String(error)).toEqual(reads);
      }
    },
  );

  it.each(CASES)("%s throws instead of rejecting: storage", async (read, reads) => {
    const answer = (): never => {
      throw new RangeError("synthetic");
    };
    const { result, calls } = await readA(GOOD, { accountId: A, read, answer });
    expect(result).toStrictEqual(failure("storage"));
    expect(calls).toEqual(reads);
  });

  it("a closed store gives storage", async () => {
    const { store } = await freshStore();
    await save(store.imports, A, GOOD);
    store.close();
    const config = checkedConfig();
    expect(await readStoredBalances(store.imports, accountOf(config, A), config)).toStrictEqual(
      failure("storage"),
    );
  });
});
