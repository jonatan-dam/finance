// T050 Actual connection: wrong arguments, and inputs that stay unchanged (src/actual-sync/SPEC.md
// § Connection › Order of a run, step 1; acceptance criterion C16).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  fakeActual,
  mapped,
  mixed,
  mixedDone,
  PREVIEW,
  PUSH,
  run,
  unmappedAccount,
} from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { booked, deepFreeze, m } from "../../tests/helpers/actual-sync.js";
import { type PushLogEntry, type PushRunAccount, type PushRunOptions, runPush } from "./index.js";

/** The error that `runPush` rejects with; fails the test unless it is a RangeError without a client call. */
async function rangeError(
  accounts: readonly PushRunAccount[],
  options: PushRunOptions,
): Promise<RangeError> {
  const fake = fakeActual({ entries: { "act-001": mixed(1).entries } });
  const log: PushLogEntry[] = [];
  const promise = runPush(fake.client, accounts, options, (l) => {
    log.push(l);
  });
  const error: unknown = await promise.then(
    () => expect.fail("runPush did not reject"),
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(RangeError);
  expect(fake.calls).toEqual([]);
  expect(log).toEqual([]);
  return error as RangeError;
}

/** The wrong argument is refused with mapped accounts, with unmapped ones and with none at all. */
const ACCOUNT_LISTS: readonly (readonly [string, readonly PushRunAccount[]])[] = [
  ["a mapped account", [mixed(1).account]],
  ["no mapped account", [unmappedAccount(1)]],
  ["no accounts", []],
];

describe("C16 a wrong argument rejects with RangeError, without a client call", () => {
  for (const [title, accounts] of ACCOUNT_LISTS) {
    for (const maxDeletes of [-1, 1.5, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
      it(`maxDeletes ${String(maxDeletes)}, with ${title}`, async () => {
        for (const mode of ["push", "preview"] as const) {
          const error = await rangeError(accounts, { mode, maxDeletes });
          expect(error.message).not.toMatch(/acc-00|act-00/);
        }
      });

    for (const mode of ["Push", "", undefined, "MARK-mode", "push ", null])
      it(`mode "${String(mode)}", with ${title}`, async () => {
        const options = { mode, maxDeletes: 10 } as unknown as PushRunOptions;
        const error = await rangeError(accounts, options);
        expect(error.message).not.toMatch(/MARK|acc-00|act-00/);
      });
  }

  const same = "MARK-same-id";
  const withId = (a: PushRunAccount): PushRunAccount => ({
    ...a,
    config: { ...a.config, id: same },
  });
  for (const [title, accounts] of [
    ["both mapped", [withId(account(1)), account(2), withId(account(3))]],
    ["one mapped", [withId(account(1)), withId(unmappedAccount(2))]],
    ["none mapped", [withId(unmappedAccount(1)), withId(unmappedAccount(2))]],
  ] as const)
    it(`two accounts with the same id, ${title}`, async () => {
      for (const options of [PUSH, PREVIEW])
        expect((await rangeError(accounts, options)).message).not.toMatch(/MARK|acc-00|act-00/);
    });
});

describe("C16 any other input of the declared types gives a result", () => {
  it("maxDeletes 0 and the largest safe integer are accepted", async () => {
    for (const maxDeletes of [0, Number.MAX_SAFE_INTEGER]) {
      const fake = fakeActual({ entries: { "act-001": [] } });
      const { result } = await run(fake, [account(1)], { mode: "push", maxDeletes });
      expect(result.accounts).toMatchObject([{ status: "done" }]);
    }
  });

  it("odd ids, such as the empty text and names of object properties", async () => {
    const ids = ["", "constructor", "__proto__", " "];
    const entries = Object.fromEntries(ids.map((id) => [`act-${id}`, []]));
    const accounts = ids.map((id) => ({
      config: { id, actual: { account_id: `act-${id}`, start_date: "2026-03-01" } },
      records: ids.map((r) => booked({ id: r, accountId: id })),
      pushed: [],
    }));
    const { result } = await run(fakeActual({ entries }), accounts);
    const pushed = ["", " ", "__proto__", "constructor"];
    expect(result.accounts).toMatchObject(
      ids.map((accountId) => ({ accountId, status: "done", pushed, differences: 0 })),
    );
  });

  it("invalid dates, ids and amounts at the edge give outcomes, not a rejection", async () => {
    const fake = fakeActual({ entries: { "act-001": [], "act-002": [], "": [] } });
    const noDate = { ...mapped(1), actual: { account_id: "act-001", start_date: "" } };
    const noId = { id: "acc-003", actual: { account_id: "", start_date: "2026-03-01" } };
    const largest = booked({ amount: m(Number.MAX_SAFE_INTEGER) });
    const { result } = await run(fake, [
      { config: noDate, records: [], pushed: [] },
      account(2, [largest, { ...largest, id: "r2" }]),
      { config: noId, records: [], pushed: [] },
    ]);
    expect(result).toMatchObject({
      stopped: { step: "read-back", accountId: "acc-002", error: "unexpected" },
      accounts: [{ status: "invalid" }, { status: "not-done" }, { status: "not-done" }],
    });
  });
});

describe("C16 no input is changed", () => {
  it("works on deeply frozen accounts, records, pushed lists and options", async () => {
    for (const options of [PUSH, PREVIEW]) {
      const accounts = [mixed(1).account, unmappedAccount(2)];
      const frozen = deepFreeze(structuredClone(accounts));
      const fake = fakeActual({ entries: { "act-001": mixed(1).entries } });
      const { result } = await run(fake, frozen, deepFreeze({ ...options }));
      expect(result.stopped).toBeNull();
      expect(result.accounts).toMatchObject([
        options.mode === "push" ? mixedDone(1) : { status: "planned" },
      ]);
      expect(frozen).toStrictEqual(accounts);
    }
  });
});
