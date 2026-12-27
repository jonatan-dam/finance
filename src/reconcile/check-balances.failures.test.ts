// T089 reconcile: faults in the stored data and failures of the store (src/reconcile/SPEC.md § Reading the stored
// data, § Privacy and imports; acceptance criteria BC11 and BC12). acc-001 has the fault; acc-002 comes after it and
// must get its normal result. Console is spied in every test (BC12). All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bal,
  balanceDocument,
  checkedConfig,
  example,
  fakeImports,
  inputOf,
  READS,
  type ReadName,
  readsOf,
  rec,
  type StoredAccount,
  save,
  stateOf,
  storedBalance,
  storedOf,
  storedRecord,
} from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards } from "../../tests/helpers/scenarios.js";
import { checkBalances } from "./index.js";

installGuards();

const A = "acc-001";
const B = "acc-002";
const M = Number.MAX_SAFE_INTEGER;
const B1 = example("B1");
const GOOD = storedOf(A, B1.input);
const OTHER = { accountId: B, result: B1.expected };

type Fail = Parameters<typeof fakeImports>[1];

/** The result and the calls for acc-001 that holds `stored`; checks the result and the reads of acc-002. */
async function check(stored: StoredAccount, fail?: Fail) {
  const { imports, calls } = fakeImports({ [A]: stored, [B]: storedOf(B, B1.input) }, fail);
  const results = await checkBalances(imports, checkedConfig());
  expect(results).toHaveLength(2);
  expect(results[0]?.accountId).toBe(A);
  expect(results[1]).toStrictEqual(OTHER);
  expect(calls.slice(-3)).toEqual(readsOf(B));
  return { result: results[0]?.result, reads: calls.slice(0, -3) };
}

const failure = (code: string) => ({ kind: "error", code });
/** The reads of acc-001 up to and including `last`. */
const readsTo = (last: ReadName) =>
  READS.slice(0, READS.indexOf(last) + 1).map((read) => `${read} ${A}`);

/** GOOD with its second balance replaced by `document`. */
const withBalance = (document: unknown): StoredAccount => ({
  ...GOOD,
  balances: GOOD.balances.map((b, i) => (i === 1 ? { ...b, document } : b)),
});
const SECOND = balanceDocument(A, bal(2, 88_000));

async function expectBalanceRefused(document: unknown, about: string): Promise<void> {
  const { result, reads } = await check(withBalance(document));
  expect(result, about).toStrictEqual(failure("stored-invalid"));
  expect(reads, about).toEqual(readsTo("balances"));
}

/** Each is not `"raw:acc-001:"` and a safe integer from 1 in decimal digits without leading zeros. */
const WRONG_REFS: readonly unknown[] = [
  "",
  "2",
  "raw:2",
  `raw:${A}`,
  `raw:${A}:`,
  `raw:${B}:2`,
  `RAW:${A}:2`,
  ` raw:${A}:2`,
  `raw:${A}:2 `,
  `raw:${A}:2\n`,
  `raw:${A}: 2`,
  `raw:${A}:0`,
  `raw:${A}:02`,
  `raw:${A}:-2`,
  `raw:${A}:+2`,
  `raw:${A}:2.0`,
  `raw:${A}:2e0`,
  `raw:${A}:0x2`,
  `raw:${A}:\u0662`,
  `raw:${A}:2:2`,
  `raw:${A}:9007199254740992`,
];

describe("BC11 a fault in a stored balance gives stored-invalid, and nothing more is read", () => {
  it("the balance that the faults below start from is accepted", async () => {
    const { result, reads } = await check(withBalance(SECOND));
    expect(result).toStrictEqual(B1.expected);
    expect(reads).toEqual(readsOf(A));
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
    await expectBalanceRefused({ ...SECOND, day: mar(2) }, "day");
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

  it("a wrong reference date", async () => {
    for (const referenceDate of [
      "",
      "2026-02-30",
      "2027-02-29",
      "2100-02-29",
      "2026-04-31",
      "2026-13-01",
      "2026-00-10",
      "2026-03-00",
      "2026-3-2",
      "02.03.2026",
      "2026-03-02T00:00:00Z",
      " 2026-03-02",
      20_260_302,
      undefined,
    ])
      await expectBalanceRefused({ ...SECOND, referenceDate }, String(referenceDate));
  });

  it("a valid reference date or null is accepted, leap days included", async () => {
    for (const referenceDate of [null, mar(2), "2028-02-29", "2400-02-29", "2026-12-31"]) {
      const { result } = await check(withBalance({ ...SECOND, referenceDate }));
      expect(result, String(referenceDate)).toStrictEqual(B1.expected);
    }
  });

  it("a wrong rawRef", async () => {
    for (const rawRef of [...WRONG_REFS, null, 2])
      await expectBalanceRefused({ ...SECOND, rawRef }, JSON.stringify(rawRef));
  });

  it("a number that occurs twice", async () => {
    await expectBalanceRefused({ ...SECOND, rawRef: `raw:${A}:1` }, "twice");
  });

  it("each of these faults in a balance of another type, which is not compared", async () => {
    const unused = { ...SECOND, balanceType: "CLBD" };
    await expectBalanceRefused({ ...unused, note: "extra" }, "extra key");
    await expectBalanceRefused({ ...unused, amount: 1.5 }, "amount");
    await expectBalanceRefused({ ...unused, referenceDate: "2026-02-30" }, "date");
    await expectBalanceRefused({ ...unused, rawRef: `raw:${A}:0` }, "rawRef");
    await expectBalanceRefused({ ...unused, rawRef: `raw:${A}:1` }, "number twice");
  });

  it("the largest safe integer is accepted as the number of a balance and of a record", async () => {
    const input = inputOf(
      [bal(1, 100_000), { ...bal(2, 88_000), number: M }],
      [rec(1, "2026-02-20", -5_000), rec(M, mar(2), -12_000)],
    );
    expect((await check(storedOf(A, input))).result).toStrictEqual(B1.expected);
  });
});

describe("BC11 a fault in the state or the records gives stored-invalid", () => {
  it("a state that is not valid: the records are not read", async () => {
    for (const state of [
      { note: "not a state" },
      { ...stateOf(mar(2)), importedTo: "2026-02-30" },
    ]) {
      const { result, reads } = await check({ ...GOOD, state });
      expect(result).toStrictEqual(failure("stored-invalid"));
      expect(reads).toEqual(readsTo("state"));
    }
  });

  it("a record that is not valid", async () => {
    const records = [...GOOD.records, { id: "x", document: { note: "not a record" } }];
    const { result, reads } = await check({ ...GOOD, records });
    expect(result).toStrictEqual(failure("stored-invalid"));
    expect(reads).toEqual(readsOf(A));
  });

  it("a wrong rawRef of a booked record", async () => {
    const { id, document } = storedRecord(A, rec(2, mar(2), -12_000), 7);
    for (const rawRef of WRONG_REFS) {
      const wrong = { id, document: { ...(document as object), rawRef } };
      const { result, reads } = await check({ ...GOOD, records: [...GOOD.records, wrong] });
      expect(result, JSON.stringify(rawRef)).toStrictEqual(failure("stored-invalid"));
      expect(reads).toEqual(readsOf(A));
    }
  });

  it("several booked records with the same number are no fault", async () => {
    const records = [rec(1, mar(1), 0), rec(2, mar(2), -7_000), rec(2, mar(2), -5_000)];
    const { result } = await check(storedOf(A, { ...B1.input, records }));
    expect(result).toStrictEqual(B1.expected);
  });
});

describe("BC11 a failure of the store gives storage, and nothing more is read", () => {
  const KINDS = ["storage", "not-found", "already-exists", "revision-conflict"] as const;

  it.each(READS)("an error of %s", async (read) => {
    for (const kind of KINDS) {
      const answer = () => Promise.resolve({ ok: false as const, error: { kind } });
      const { result, reads } = await check(GOOD, { accountId: A, read, answer });
      expect(result, kind).toStrictEqual(failure("storage"));
      expect(reads, kind).toEqual(readsTo(read));
    }
  });

  it.each(READS)("a rejection of %s, also with a RangeError", async (read) => {
    for (const error of [new Error("synthetic"), new RangeError("synthetic"), "text", undefined]) {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a store must not be trusted
      const answer = () => Promise.reject(error);
      const { result, reads } = await check(GOOD, { accountId: A, read, answer });
      expect(result, String(error)).toStrictEqual(failure("storage"));
      expect(reads, String(error)).toEqual(readsTo(read));
    }
  });

  it.each(READS)("%s throws instead of rejecting", async (read) => {
    const answer = (): never => {
      throw new RangeError("synthetic");
    };
    const { result, reads } = await check(GOOD, { accountId: A, read, answer });
    expect(result).toStrictEqual(failure("storage"));
    expect(reads).toEqual(readsTo(read));
  });

  it("a fault in a balance is reported before a later failure of the store", async () => {
    const answer = () => Promise.reject(new Error("synthetic"));
    const stored = withBalance({ ...SECOND, note: "extra" });
    const { result } = await check(stored, { accountId: A, read: "state", answer });
    expect(result).toStrictEqual(failure("stored-invalid"));
  });

  it("a closed store: every account gets storage", async () => {
    const { store } = await freshStore();
    await save(store.imports, A, GOOD);
    store.close();
    expect(await checkBalances(store.imports, checkedConfig())).toStrictEqual([
      { accountId: A, result: failure("storage") },
      { accountId: B, result: failure("storage") },
    ]);
  });
});

/** Two valid balances whose difference is one øre above the largest safe integer. */
const TOO_FAR = storedOf(A, inputOf([bal(1, -1), bal(2, M)]));

describe("BC11 an amount out of range", () => {
  it("gives amount-out-of-range after the three reads", async () => {
    const { result, reads } = await check(TOO_FAR);
    expect(result).toStrictEqual(failure("amount-out-of-range"));
    expect(reads).toEqual(readsOf(A));
  });
});

describe("BC12 no text of the stored data or the store is in an error or unknown result", () => {
  const MARKER = "SYNTHETIC-MARKER";
  const marked = { ...balanceDocument(A, bal(2, 7_654_321)), balanceType: MARKER };
  const rejects = (read: ReadName): Fail => ({
    accountId: A,
    read,
    answer: () => Promise.reject(new Error(MARKER, { cause: { [MARKER]: MARKER } })),
  });
  const { id, document } = storedRecord(A, rec(2, mar(2), -7_654_321));
  const markedRecord = { ...(document as object), description: MARKER, rawRef: MARKER };

  const CASES: Readonly<Record<string, { stored: StoredAccount; fail?: Fail; expected: object }>> =
    {
      "a balance with a fault": {
        stored: withBalance({ ...marked, [MARKER]: MARKER }),
        expected: failure("stored-invalid"),
      },
      "a balance with a wrong rawRef": {
        stored: withBalance({ ...marked, rawRef: `raw:${MARKER}:2` }),
        expected: failure("stored-invalid"),
      },
      "a balance of another type": {
        stored: withBalance(marked),
        expected: { kind: "unknown", reason: "too-few-balances" },
      },
      "a record with a wrong rawRef": {
        stored: { ...GOOD, records: [{ id, document: markedRecord }] },
        expected: failure("stored-invalid"),
      },
      "an amount out of range": {
        stored: { ...TOO_FAR, balances: [...TOO_FAR.balances, storedBalance(A, bal(3, 5))] },
        expected: failure("amount-out-of-range"),
      },
      "a rejection of balances": {
        stored: GOOD,
        fail: rejects("balances"),
        expected: failure("storage"),
      },
      "a rejection of state": {
        stored: GOOD,
        fail: rejects("state"),
        expected: failure("storage"),
      },
      "a rejection of records": {
        stored: GOOD,
        fail: rejects("records"),
        expected: failure("storage"),
      },
    };

  it.each(Object.entries(CASES))("%s", async (_name, { stored, fail, expected }) => {
    const { result } = await check(stored, fail);
    expect(result).toStrictEqual(expected);
    const text = JSON.stringify(result);
    for (const secret of [MARKER, "7654321", String(M), "2026-", "raw:"])
      expect(text).not.toContain(secret);
  });

  it("the amounts of a comparison are in its result only, not on the console", async () => {
    const { result } = await check(storedOf(A, inputOf([bal(1, 0), bal(2, 7_654_321)])));
    expect(result).toMatchObject({ kind: "unconfirmed", difference: m(7_654_321) });
  });
});
