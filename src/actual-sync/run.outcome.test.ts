// T050 Actual connection: what a finished account returns (src/actual-sync/SPEC.md § Connection › What a
// finished account returns; acceptance criteria C11 and C12).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  callText,
  fakeActual,
  type FakeOptions,
  mixed,
  mixedDone,
  run,
  STARTING_BALANCE,
} from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { booked, entry, m } from "../../tests/helpers/actual-sync.js";
import type { ActualEntry, PushRunAccount } from "./index.js";

/** Runs one account on act-001 and returns its outcome and the fake. */
async function runOne(input: PushRunAccount, entries: readonly ActualEntry[], o: FakeOptions = {}) {
  const fake = fakeActual({ entries: { "act-001": entries }, ...o });
  const { result } = await run(fake, [input]);
  expect(result.stopped).toBeNull();
  return { outcome: result.accounts[0], fake };
}

describe("C11 a done account", () => {
  it("has the counts and kept of the plan, its pushedAfter, the balance read back and no differences", async () => {
    const { account: input, entries } = mixed(1);
    const { outcome } = await runOne({ ...input, pushed: [...input.pushed, "old-1"] }, entries);
    expect(outcome).toStrictEqual({
      ...mixedDone(1),
      pushed: ["old-1", "r1", "r2", "r3", "r4", "r7"],
    });
  });

  it("the balance is that of the entries read back, with changes that the app did not make", async () => {
    const typed = entry({ actualId: "typed-1", importedId: null, amount: m(-300) });
    let reads = 0;
    const fake = fakeActual({ entries: { "act-001": [STARTING_BALANCE] } });
    const client = {
      ...fake.client,
      entries: async (id: string) => {
        const r = await fake.client.entries(id);
        reads += 1;
        // The user types in an entry between the two reads.
        return r.ok && reads === 2 ? ({ ok: true, value: [...r.value, typed] } as const) : r;
      },
    };
    const { result } = await run({ ...fake, client }, [account(1, [booked()])]);
    expect(result.accounts).toMatchObject([
      { status: "done", balance: { cleared: 988_000, uncleared: -300 }, differences: 0 },
    ]);
  });

  it("counts and kept are those of the plan, not of the read-back", async () => {
    // The rule changes the new entry and locks it, so a new plan would keep it as locked.
    const { outcome } = await runOne(account(1, [booked()]), [], {
      rule: (e) => ({ ...e, amount: m(-100), reconciled: true }),
    });
    expect(outcome).toStrictEqual({
      accountId: "acc-001",
      status: "done",
      counts: { creates: 1, updates: 0, deletes: 0 },
      kept: [],
      pushed: ["r1"],
      balance: { cleared: -100, uncleared: 0 },
      differences: 0,
    });
  });
});

describe("C12 when the read-back does not match the plan", () => {
  const two = [booked({ id: "r1" }), booked({ id: "r2", amount: m(-5000) })];

  it("a created entry that is missing is not in pushed and counts, and the next run creates it", async () => {
    const { outcome, fake } = await runOne(account(1, two, ["old-1"]), [], {
      rule: (e) => (e.importedId === "r2" ? null : e),
    });
    expect(outcome).toStrictEqual({
      accountId: "acc-001",
      status: "done",
      counts: { creates: 2, updates: 0, deletes: 0 },
      kept: [],
      pushed: ["old-1", "r1"],
      balance: { cleared: -12000, uncleared: 0 },
      differences: 1,
    });

    const next = await runOne(account(1, two, ["old-1", "r1"]), fake.snapshot()["act-001"] ?? []);
    expect(next.fake.trace()).toContain("create act-001 r2");
    expect(next.outcome).toMatchObject({
      counts: { creates: 1, updates: 0, deletes: 0 },
      pushed: ["old-1", "r1", "r2"],
      balance: { cleared: -17000, uncleared: 0 },
      differences: 0,
    });
  });

  it("an entry whose amount a rule changed is in pushed and gives one difference", async () => {
    const { outcome } = await runOne(account(1, two), [], {
      rule: (e) => (e.importedId === "r2" ? { ...e, amount: m(-4000) } : e),
    });
    expect(outcome).toStrictEqual({
      accountId: "acc-001",
      status: "done",
      counts: { creates: 2, updates: 0, deletes: 0 },
      kept: [],
      pushed: ["r1", "r2"],
      balance: { cleared: -16000, uncleared: 0 },
      differences: 1,
    });
  });

  it("differences adds up creates, updates and deletes, and nothing is tried again", async () => {
    const { account: input, entries } = mixed(1);
    const { outcome, fake } = await runOne(input, entries, {
      rule: (e) => (e.importedId === "r1" ? null : e),
      fault: (call) =>
        ["update e13", "remove e15", "remove e16"].includes(callText(call))
          ? { how: "ignored" }
          : undefined,
    });
    // r1 is missing, e13 still has its old date and cleared status, and e15 and e16 are still there.
    expect(outcome).toStrictEqual({
      ...mixedDone(1),
      pushed: ["r2", "r3", "r4", "r7"],
      balance: { cleared: 970_450, uncleared: -36_000 },
      differences: 4,
    });
    expect(fake.trace()).toEqual([
      "open",
      "accounts",
      "entries act-001",
      "create act-001 r1,r2",
      "update e13",
      "update e14",
      "remove e15",
      "remove e16",
      "sync",
      "entries act-001",
      "close",
    ]);
  });
});
