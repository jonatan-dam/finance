// T050 Actual connection: which client calls a run makes, in which order, and the outcome of accounts that
// are left out, previewed, invalid, over the delete limit or unchanged (src/actual-sync/SPEC.md
// § Connection › Order of a run; acceptance criteria C2 to C7 and C13).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  type Call,
  fakeActual,
  mapped,
  mixed,
  mixedDone,
  PREVIEW,
  PUSH,
  run,
  STARTING_BALANCE,
  unmappedAccount,
} from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { booked, bookedEntry, entry, m, vanished } from "../../tests/helpers/actual-sync.js";
import type { PushError, PushRunAccount } from "./index.js";

const NOTHING_STOPPED = { serverVersion: "26.12.0", stopped: null, closeError: null };
const NO_CHANGES = { creates: 0, updates: 0, deletes: 0 };
const MODES = [PUSH, PREVIEW];

describe("C2 the calls of a push, in order", () => {
  it("creates, updates and deletes: every call with its exact arguments", async () => {
    const { account: acc1, entries } = mixed(1);
    const fake = fakeActual({ entries: { "act-001": entries } });
    const { result } = await run(fake, [acc1]);
    const create = { date: "2026-03-12", payeeName: "GROCERY 1", cleared: true };
    const calls: Call[] = [
      { method: "open" },
      { method: "accounts" },
      { method: "entries", actualAccountId: "act-001" },
      {
        method: "create",
        actualAccountId: "act-001",
        creates: [
          { ...create, importedId: "r1", amount: m(-12000) },
          { ...create, importedId: "r2", amount: m(-5000) },
        ],
      },
      {
        method: "update",
        update: {
          actualId: "e13",
          importedId: "r3",
          changes: { date: "2026-03-12", cleared: true },
        },
      },
      {
        method: "update",
        update: {
          actualId: "e14",
          importedId: "r4",
          changes: { date: "2026-03-12", amount: m(-12550), cleared: true },
        },
      },
      { method: "remove", entry: { actualId: "e15", importedId: "r5" } },
      { method: "remove", entry: { actualId: "e16", importedId: "r6" } },
      { method: "sync" },
      { method: "entries", actualAccountId: "act-001" },
      { method: "close" },
    ];
    expect(fake.calls).toStrictEqual(calls);
    expect(result).toStrictEqual({ ...NOTHING_STOPPED, issues: [], accounts: [mixedDone(1)] });
  });

  const onlyOne: readonly [string, PushRunAccount, string][] = [
    ["only creates", account(1, [booked({ id: "r8" })]), "create act-001 r8"],
    ["only updates", account(1, [booked()], ["r1"]), "update e1"],
    ["only deletes", account(1, [vanished()], ["r1"]), "remove e1"],
  ];
  for (const [title, input, write] of onlyOne) {
    it(`an empty list gives no call: ${title}`, async () => {
      const fake = fakeActual({ entries: { "act-001": [entry()] } });
      await run(fake, [input]);
      const read = "entries act-001";
      expect(fake.trace()).toEqual(["open", "accounts", read, write, "sync", read, "close"]);
    });
  }

  it("a second account starts only after the read-back of the first one", async () => {
    const fake = fakeActual({ entries: { "act-001": [], "act-002": [] } });
    await run(fake, [account(2, [booked()]), account(1, [booked()])]);
    expect(fake.trace()).toEqual([
      "open",
      "accounts",
      "entries act-002",
      "create act-002 r1",
      "sync",
      "entries act-002",
      "entries act-001",
      "create act-001 r1",
      "sync",
      "entries act-001",
      "close",
    ]);
    expect(fake.peak()).toBe(1);
  });
});

describe("C3 nothing is mapped", () => {
  const unmapped = (n: number) => ({ accountId: `acc-00${String(n)}`, reason: "unmapped" });
  for (const options of MODES) {
    it(`no client call, no log line, and every account is unmapped (${options.mode})`, async () => {
      const fake = fakeActual({ entries: { "act-001": [] } });
      const { result, log } = await run(fake, [unmappedAccount(2), unmappedAccount(1)], options);
      expect(fake.calls).toEqual([]);
      expect(log).toEqual([]);
      expect(result).toStrictEqual({
        serverVersion: null,
        stopped: null,
        closeError: null,
        issues: [unmapped(2), unmapped(1)],
        accounts: [],
      });
    });

    it(`an empty list of accounts gives no client call (${options.mode})`, async () => {
      const fake = fakeActual({ entries: { "act-001": [] } });
      const { result } = await run(fake, [], options);
      expect(fake.calls).toEqual([]);
      expect(result).toStrictEqual({
        serverVersion: null,
        stopped: null,
        closeError: null,
        issues: [],
        accounts: [],
      });
    });
  }
});

describe("C4 accounts with an issue", () => {
  it("every account appears once, in input order, and issues do not stop the others", async () => {
    const one = [booked()];
    const fake = fakeActual({
      entries: { "act-001": [], "act-003": [], "act-005": [], "act-006": [] },
      closed: ["act-003"],
    });
    const { result } = await run(fake, [
      unmappedAccount(2),
      account(5, one),
      account(3, one),
      account(1, one),
      account(4, one), // not in the budget
    ]);
    expect(result.issues).toStrictEqual([
      { accountId: "acc-002", reason: "unmapped" },
      { accountId: "acc-003", reason: "closed" },
      { accountId: "acc-004", reason: "not-found" },
    ]);
    expect(result.accounts).toMatchObject([
      { accountId: "acc-005", status: "done", pushed: ["r1"] },
      { accountId: "acc-001", status: "done", pushed: ["r1"] },
    ]);
    expect(result.stopped).toBeNull();
    // No call names act-003 (closed), act-004 (unknown) or act-006 (not configured).
    const named = fake.calls.flatMap((c) => ("actualAccountId" in c ? [c.actualAccountId] : []));
    expect(named).toEqual(["act-005", "act-005", "act-005", "act-001", "act-001", "act-001"]);
  });

  it("mapped accounts but no target: only open, accounts and close", async () => {
    const fake = fakeActual({ entries: { "act-003": [] }, closed: ["act-003"] });
    const { result } = await run(fake, [
      account(3, [booked()]),
      unmappedAccount(2),
      account(4, [booked()]),
    ]);
    expect(fake.trace()).toEqual(["open", "accounts", "close"]);
    expect(result).toStrictEqual({
      ...NOTHING_STOPPED,
      issues: [
        { accountId: "acc-003", reason: "closed" },
        { accountId: "acc-002", reason: "unmapped" },
        { accountId: "acc-004", reason: "not-found" },
      ],
      accounts: [],
    });
  });
});

describe("C5 preview", () => {
  it("reads each target once and gives the counts and kept of a push, without a write or sync", async () => {
    const entries = {
      "act-001": mixed(1).entries,
      "act-002": mixed(2).entries,
      "act-003": [bookedEntry()],
    };
    const accounts = [mixed(1).account, mixed(2).account, account(3, [booked()], ["r1"])];
    const fake = fakeActual({ entries, sends: "at-once" });
    const { result } = await run(fake, accounts, PREVIEW);
    expect(fake.trace()).toEqual([
      "open",
      "accounts",
      "entries act-001",
      "entries act-002",
      "entries act-003",
      "close",
    ]);
    const planned = {
      status: "planned",
      counts: { creates: 2, updates: 2, deletes: 2 },
      kept: [{ importedId: "r7", reason: "locked" }],
    };
    expect(result).toStrictEqual({
      ...NOTHING_STOPPED,
      issues: [],
      accounts: [
        { accountId: "acc-001", ...planned },
        { accountId: "acc-002", ...planned },
        { accountId: "acc-003", status: "planned", counts: NO_CHANGES, kept: [] },
      ],
    });
    expect(fake.snapshot()).toStrictEqual(entries);

    const { result: pushed } = await run(fakeActual({ entries }), accounts);
    expect(pushed.accounts).toMatchObject(
      result.accounts.map((a) => ({ ...a, status: "done" as const })),
    );
  });
});

describe("C6 an account whose data gives a PushError", () => {
  const badStart: PushRunAccount = {
    ...account(2, [booked()]),
    config: { ...mapped(2), actual: { account_id: "act-002", start_date: "2026-02-30" } },
  };
  const otherAccount: PushRunAccount = {
    ...account(2),
    records: [booked({ accountId: "acc-002" }), booked({ id: "r2", accountId: "acc-001" })],
  };
  const cases: readonly [PushRunAccount, PushError][] = [
    [otherAccount, { kind: "account-mismatch", index: 1 }],
    [account(2, [booked(), vanished()]), { kind: "duplicate-record", index: 1 }],
    [account(2, [booked({ bookingDate: null })]), { kind: "missing-booking-date", index: 0 }],
    [
      account(2, [booked(), booked({ id: "r2", bookingDate: "2026-04-31" })]),
      { kind: "invalid-date", source: "record", index: 1 },
    ],
    [badStart, { kind: "invalid-date", source: "target", index: null }],
  ];
  for (const options of MODES)
    for (const [input, error] of cases) {
      const source = "source" in error ? ` (${error.source})` : "";
      it(`${error.kind}${source} gives invalid and no write, and the others go on (${options.mode})`, async () => {
        const entries = { "act-001": [], "act-002": [entry()], "act-003": [] };
        const fake = fakeActual({ entries });
        const accounts = [account(1, [booked()]), input, account(3, [booked()])];
        const { result } = await run(fake, accounts, options);
        const others = options.mode === "push" ? "done" : "planned";
        expect(result).toMatchObject({
          stopped: null,
          accounts: [{ status: others }, {}, { accountId: "acc-003", status: others }],
        });
        expect(result.accounts[1]).toStrictEqual({
          accountId: "acc-002",
          status: "invalid",
          error,
        });
        // After the read of act-002 comes the next account, and act-002 is as it was.
        const read = fake.trace().indexOf("entries act-002");
        expect(fake.trace()[read + 1]).toBe("entries act-003");
        expect(fake.trace().filter((t) => t.includes("act-002"))).toEqual(["entries act-002"]);
        expect(fake.snapshot()["act-002"]).toStrictEqual([entry()]);
      });
    }
});

describe("C7 the delete limit", () => {
  /** Account n with one create, one update and `deletes` deletes. */
  const withDeletes = (n: number, deletes: number) => {
    const ids = Array.from({ length: deletes }, (_, i) => `v${String(i + 1)}`);
    return {
      account: account(
        n,
        [booked({ id: "r1" }), booked({ id: "r2" }), ...ids.map((id) => vanished({ id }))],
        ["r2", ...ids],
      ),
      entries: ["r2", ...ids].map((importedId) =>
        entry({ actualId: `e${String(n)}-${importedId}`, importedId }),
      ),
    };
  };
  const setUp = (first: number, second: number) => {
    const [a, b] = [withDeletes(1, first), withDeletes(2, second)];
    const entries = { "act-001": a.entries, "act-002": b.entries };
    return { accounts: [a.account, b.account], entries, fake: fakeActual({ entries }) };
  };

  it("exactly maxDeletes deletes are carried out, and the limit counts per account", async () => {
    const { accounts, fake } = setUp(2, 2);
    const { result } = await run(fake, accounts, { mode: "push", maxDeletes: 2 });
    const done = { status: "done", counts: { creates: 1, updates: 1, deletes: 2 }, differences: 0 };
    expect(result.accounts).toMatchObject([done, done]);
    expect(fake.trace().filter((t) => t.startsWith("remove"))).toEqual([
      "remove e1-v1",
      "remove e1-v2",
      "remove e2-v1",
      "remove e2-v2",
    ]);
  });

  for (const mode of ["push", "preview"] as const)
    it(`one more gives too-many-deletes and no write at all, and the next account is handled (${mode})`, async () => {
      const { accounts, entries, fake } = setUp(3, 2);
      const { result } = await run(fake, accounts, { mode, maxDeletes: 2 });
      expect(result.accounts[0]).toStrictEqual({
        accountId: "acc-001",
        status: "too-many-deletes",
        counts: { creates: 1, updates: 1, deletes: 3 },
      });
      expect(result.accounts[1]).toMatchObject({
        accountId: "acc-002",
        status: mode === "push" ? "done" : "planned",
      });
      expect(result.stopped).toBeNull();
      expect(fake.trace().slice(0, 4)).toEqual([
        "open",
        "accounts",
        "entries act-001",
        "entries act-002",
      ]);
      expect(fake.snapshot()["act-001"]).toStrictEqual(entries["act-001"]);
    });

  it("with maxDeletes 0 any delete is too many, and an account without deletes is pushed", async () => {
    const { accounts, fake } = setUp(1, 0);
    const { result } = await run(fake, accounts, { mode: "push", maxDeletes: 0 });
    expect(result.accounts).toMatchObject([
      { status: "too-many-deletes", counts: { creates: 1, updates: 1, deletes: 1 } },
      { status: "done", counts: { creates: 1, updates: 1, deletes: 0 } },
    ]);
  });
});

describe("C13 a target with an empty plan", () => {
  it("is done after one entries call, with the balance of that read", async () => {
    const locked = bookedEntry({ actualId: "e2", importedId: "r2", reconciled: true });
    const typed = entry({ actualId: "typed-1", importedId: null, amount: m(-700) });
    const fake = fakeActual({
      entries: { "act-001": [STARTING_BALANCE, bookedEntry(), locked, typed] },
    });
    const records = [booked(), booked({ id: "r2", amount: m(-12550) })];
    const { result } = await run(fake, [account(1, records, ["old-1"])]);
    expect(fake.trace()).toEqual(["open", "accounts", "entries act-001", "close"]);
    expect(result).toStrictEqual({
      ...NOTHING_STOPPED,
      issues: [],
      accounts: [
        {
          accountId: "acc-001",
          status: "done",
          counts: NO_CHANGES,
          kept: [{ importedId: "r2", reason: "locked" }],
          pushed: ["old-1", "r1", "r2"],
          balance: { cleared: 976_000, uncleared: -700 },
          differences: 0,
        },
      ],
    });
  });
});
