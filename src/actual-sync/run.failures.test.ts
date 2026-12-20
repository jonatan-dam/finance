// T050 Actual connection: a failed client call stops the run, and the client is always closed
// (src/actual-sync/SPEC.md § Connection › Failures; acceptance criteria C8, C9 and C10).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  failAt,
  type Fault,
  fakeActual,
  type FakeOptions,
  mixed,
  mixedDone,
  notDone,
  PREVIEW,
  run,
  STARTING_BALANCE,
  unmappedAccount,
} from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { booked, entry, m } from "../../tests/helpers/actual-sync.js";
import type { ActualClientErrorKind, ActualEntry, PushRecord, PushStep } from "./index.js";

// ---- The run that is stopped ----

/** Account 1 is finished first, 9 is unmapped, 4 is closed in Actual, 2 is in progress, 3 comes later. */
const ACCOUNTS = [
  mixed(1).account,
  unmappedAccount(9),
  account(4, [booked()]),
  mixed(2).account,
  account(3, [booked()]),
];
const fakeWith = (options: FakeOptions) =>
  fakeActual({
    entries: {
      "act-001": mixed(1).entries,
      "act-002": mixed(2).entries,
      "act-003": [],
      "act-004": [],
    },
    closed: ["act-004"],
    ...options,
  });

/** Every call of the run when nothing fails. */
const CALLS = [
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
  "entries act-002",
  "create act-002 r1,r2",
  "update e23",
  "update e24",
  "remove e25",
  "remove e26",
  "sync",
  "entries act-002",
  "entries act-003",
  "create act-003 r1",
  "sync",
  "entries act-003",
  "close",
];

/** The call that fails for each step, by its place in CALLS (from 0). */
const STOPS: readonly { step: PushStep; accountId: string | null; index: number }[] = [
  { step: "open", accountId: null, index: 0 },
  { step: "accounts", accountId: null, index: 1 },
  { step: "entries", accountId: "acc-002", index: 10 },
  { step: "create", accountId: "acc-002", index: 11 },
  { step: "update", accountId: "acc-002", index: 12 },
  { step: "remove", accountId: "acc-002", index: 14 },
  { step: "sync", accountId: "acc-002", index: 16 },
  { step: "read-back", accountId: "acc-002", index: 17 },
];

const unmapped = { accountId: "acc-009", reason: "unmapped" };
const closed = { accountId: "acc-004", reason: "closed" };

/** Lets the call fail in the way `how` and checks everything the SPEC says about the stopped run. */
async function expectStop(stop: (typeof STOPS)[number], how: Fault["how"], error: string) {
  const { step, accountId, index } = stop;
  const fake = fakeWith({ fault: (_, i) => (i === index ? { how } : undefined) });
  const { result } = await run(fake, ACCOUNTS);
  expect(fake.trace()).toEqual([...CALLS.slice(0, index + 1), "close"]);
  const early = step === "open" || step === "accounts";
  expect(result).toStrictEqual({
    serverVersion: step === "open" ? null : "26.12.0",
    stopped: { step, accountId, error },
    closeError: null,
    issues: early ? [unmapped] : [unmapped, closed],
    accounts: early
      ? [notDone(1), notDone(4), notDone(2), notDone(3)]
      : [mixedDone(1), notDone(2), notDone(3)],
  });
}

describe("C8 a client call that returns an error stops the run", () => {
  it("the run without a failure: the calls that the tests below cut short", async () => {
    const fake = fakeWith({});
    const { result } = await run(fake, ACCOUNTS);
    expect(fake.trace()).toEqual(CALLS);
    expect(result).toMatchObject({
      stopped: null,
      closeError: null,
      issues: [unmapped, closed],
      accounts: [mixedDone(1), mixedDone(2), { accountId: "acc-003", status: "done" }],
    });
  });

  for (const stop of STOPS)
    it(`${stop.step}: only close follows, earlier outcomes stay, the rest is not-done`, async () => {
      await expectStop(stop, "timeout", "timeout");
    });

  it("every error kind is passed on unchanged", async () => {
    const kinds: readonly ActualClientErrorKind[] = [
      "unreachable",
      "redirected",
      "timeout",
      "unauthorized",
      "budget-not-found",
      "password-required",
      "wrong-password",
      "incompatible",
      "invalid-response",
      "busy",
      "work-folder",
      "cleanup-failed",
      "failed",
    ];
    for (const kind of kinds) {
      const fake = fakeActual({ fault: failAt("open", kind) });
      const { result } = await run(fake, [account(1)]);
      expect(result.stopped).toStrictEqual({ step: "open", accountId: null, error: kind });
    }
  });

  it("a preview stops in the same way", async () => {
    const fake = fakeWith({ fault: failAt("entries act-002", "unreachable") });
    const { result } = await run(fake, ACCOUNTS, PREVIEW);
    expect(fake.trace()).toEqual([
      "open",
      "accounts",
      "entries act-001",
      "entries act-002",
      "close",
    ]);
    expect(result).toMatchObject({
      stopped: { step: "entries", accountId: "acc-002", error: "unreachable" },
      issues: [unmapped, closed],
      accounts: [{ accountId: "acc-001", status: "planned" }, notDone(2), notDone(3)],
    });
  });
});

describe("C9 an exception stops the run as unexpected", () => {
  for (const how of ["throw", "reject"] as const)
    for (const stop of STOPS)
      it(`${stop.step}: the call ${how === "throw" ? "throws" : "rejects"}`, async () => {
        await expectStop(stop, how, "unexpected");
      });

  const tooMuch: ActualEntry = { ...STARTING_BALANCE, amount: m(Number.MAX_SAFE_INTEGER) };

  it("plan: a balance outside the safe range in an account without changes", async () => {
    const more = { ...STARTING_BALANCE, actualId: "start-2" };
    const entries = { "act-001": [], "act-002": [tooMuch, more], "act-003": [] };
    const fake = fakeActual({ entries });
    const { result } = await run(fake, [account(1), account(2), account(3)]);
    expect(fake.trace()).toEqual([
      "open",
      "accounts",
      "entries act-001",
      "entries act-002",
      "close",
    ]);
    expect(result).toMatchObject({
      stopped: { step: "plan", accountId: "acc-002", error: "unexpected" },
      closeError: null,
      accounts: [{ accountId: "acc-001", status: "done" }, notDone(2), notDone(3)],
    });
  });

  it("plan: planning itself throws, because the client gives something that is not an entry", async () => {
    const entries = { "act-001": [null as unknown as ActualEntry], "act-002": [] };
    const broken = fakeActual({ entries: { "act-001": [], "act-002": [] } });
    const fake = {
      ...broken,
      client: {
        ...broken.client,
        entries: async (id: string) => {
          await broken.client.entries(id);
          return { ok: true, value: entries[id as keyof typeof entries] } as const;
        },
      },
    };
    const { result } = await run(fake, [account(1, [booked()]), account(2)]);
    expect(fake.trace()).toEqual(["open", "accounts", "entries act-001", "close"]);
    expect(result).toMatchObject({
      stopped: { step: "plan", accountId: "acc-001", error: "unexpected" },
      accounts: [notDone(1), notDone(2)],
    });
  });

  it("read-back: the balance is outside the safe range after the sync", async () => {
    const fake = fakeActual({ entries: { "act-001": [tooMuch], "act-002": [] } });
    const accounts = [account(1, [booked({ amount: m(5000) })]), account(2)];
    const { result } = await run(fake, accounts);
    expect(fake.trace()).toEqual([
      "open",
      "accounts",
      "entries act-001",
      "create act-001 r1",
      "sync",
      "entries act-001",
      "close",
    ]);
    expect(result).toMatchObject({
      stopped: { step: "read-back", accountId: "acc-001", error: "unexpected" },
      accounts: [notDone(1), notDone(2)],
    });
  });

  it("read-back: a PushError, because the caller changed the records during the run", async () => {
    const records: PushRecord[] = [booked({ accountId: "acc-001" })];
    const fake = fakeActual({
      entries: { "act-001": [], "act-002": [] },
      fault: (call) => {
        if (call.method === "sync") records.push(booked({ accountId: "acc-001" })); // r1 twice
        return undefined;
      },
    });
    const { result } = await run(fake, [{ ...account(1), records }, account(2)]);
    // An implementation that works on its own copy of the records never sees the change.
    expect([
      {
        stopped: { step: "read-back", accountId: "acc-001", error: "unexpected" },
        first: "not-done",
      },
      { stopped: null, first: "done" },
    ]).toContainEqual({ stopped: result.stopped, first: result.accounts[0]?.status });
  });
});

describe("C10 close", () => {
  /** The situation, the failing call before `close` if any (its place in CALLS), and the closed accounts. */
  const situations: readonly [string, { index: number; how: Fault["how"] } | null, string[]][] = [
    ["after a complete run", null, ["act-004"]],
    ["after open failed", { index: 0, how: "unauthorized" }, ["act-004"]],
    ["after accounts rejected", { index: 1, how: "reject" }, ["act-004"]],
    ["after sync failed", { index: 16, how: "unreachable" }, ["act-004"]],
    ["without any target", null, ["act-001", "act-002", "act-003", "act-004"]],
  ];
  const failures: readonly [Fault["how"], string][] = [
    ["cleanup-failed", "cleanup-failed"],
    ["throw", "unexpected"],
    ["reject", "unexpected"],
  ];

  for (const [title, stop, closedAccounts] of situations)
    for (const [how, closeError] of failures)
      it(`is called once and changes only closeError: ${title}, close gives ${how}`, async () => {
        const fakeThat = (close: Fault | undefined) =>
          fakeWith({
            closed: closedAccounts,
            fault: (call, i) => {
              if (call.method === "close") return close;
              return stop?.index === i ? { how: stop.how } : undefined;
            },
          });
        const working = fakeThat(undefined);
        const { result: expected } = await run(working, ACCOUNTS);
        expect(expected.closeError).toBeNull();
        const failing = fakeThat({ how });
        const { result } = await run(failing, ACCOUNTS);
        expect(result).toStrictEqual({ ...expected, closeError });
        expect(failing.trace()).toEqual(working.trace());
        expect(failing.trace().filter((t) => t === "close")).toHaveLength(1);
      });

  it("in a preview too", async () => {
    const fake = fakeWith({ fault: failAt("close", "cleanup-failed") });
    const { result } = await run(fake, ACCOUNTS, PREVIEW);
    expect(result).toMatchObject({ stopped: null, closeError: "cleanup-failed" });
    expect(result.accounts.map((a) => a.status)).toEqual(["planned", "planned", "planned"]);
  });

  it("an entry that reached the server stays there when close fails", async () => {
    const fake = fakeActual({
      entries: { "act-001": [] },
      fault: failAt("close", "cleanup-failed"),
    });
    await run(fake, [account(1, [booked()])]);
    expect(fake.snapshot()["act-001"]).toStrictEqual([
      entry({ actualId: "new-1", date: "2026-03-12", cleared: true }),
    ]);
  });
});
