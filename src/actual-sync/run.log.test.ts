// T050 Actual connection: the log, privacy and the server version (src/actual-sync/SPEC.md § Connection ›
// Logging and privacy; acceptance criteria C14 and C15).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  type Fault,
  fakeActual,
  type FakeOptions,
  mixed,
  PREVIEW,
  PUSH,
  run,
  STARTING_BALANCE,
  unmappedAccount,
} from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { booked, bookedEntry, entry, m, vanished } from "../../tests/helpers/actual-sync.js";
import { type PushLogEntry, type PushRunAccount, runPush } from "./index.js";

/** A log line for acc-001, or for no account when `accountId` is null. */
const line = (
  step: PushLogEntry["step"],
  count: number | null,
  accountId: string | null = "acc-001",
): PushLogEntry => ({ step, accountId, count, error: null });

/** The lines of an undisturbed push of mixed(1), in a budget with two accounts. */
const LINES: readonly PushLogEntry[] = [
  line("open", null, null),
  line("accounts", 2, null),
  line("entries", 6),
  line("create", 2),
  line("update", 1),
  line("update", 1),
  line("remove", 1),
  line("remove", 1),
  line("sync", null),
  line("read-back", 6),
  line("close", null, null),
];
/** The place in LINES of the call that fails, one for each kind of call. */
const FAILING = [0, 1, 2, 3, 4, 6, 8, 9];

const mixedFake = (o: FakeOptions = {}) =>
  fakeActual({
    entries: { "act-001": mixed(1).entries, "act-002": [] },
    closed: ["act-002"],
    ...o,
  });

describe("C14 one log line per client call", () => {
  it("has the step, account and count of each call, in call order, and no other key", async () => {
    const { log } = await run(mixedFake(), [mixed(1).account]);
    expect(log).toStrictEqual(LINES);
  });

  it("each line is written right after its own call", async () => {
    const fake = mixedFake();
    const seen: [number, number][] = [];
    await runPush(fake.client, [mixed(1).account], PUSH, () => {
      seen.push([fake.calls.length, fake.active()]);
    });
    expect(seen).toEqual(LINES.map((_, i) => [i + 1, 0]));
  });

  for (const [how, error] of [
    ["invalid-response", "invalid-response"],
    ["throw", "unexpected"],
    ["reject", "unexpected"],
  ] as const)
    for (const index of FAILING) {
      const step = LINES[index]?.step ?? "";
      it(`a failed ${step} (${how}) has the error and no count, and then comes close`, async () => {
        const fake = mixedFake({ fault: (_, i) => (i === index ? { how } : undefined) });
        const { log } = await run(fake, [mixed(1).account]);
        expect(log).toStrictEqual([
          ...LINES.slice(0, index),
          { ...LINES[index], count: null, error },
          line("close", null, null),
        ]);
      });
    }

  it("a failed close has the error", async () => {
    const fake = mixedFake({
      fault: (call) => (call.method === "close" ? { how: "cleanup-failed" } : undefined),
    });
    const { log } = await run(fake, [mixed(1).account]);
    expect(log.at(-1)).toStrictEqual({ ...line("close", null, null), error: "cleanup-failed" });
  });

  it("planning has no line, also when it gives a PushError or throws", async () => {
    const tooMuch = { ...STARTING_BALANCE, amount: m(Number.MAX_SAFE_INTEGER) };
    const fake = fakeActual({
      entries: {
        "act-001": [],
        "act-002": [tooMuch, { ...STARTING_BALANCE, actualId: "start-2" }],
      },
    });
    const { result, log } = await run(fake, [
      account(1, [booked({ bookingDate: null })]),
      account(2),
    ]);
    expect(result.stopped?.step).toBe("plan");
    expect(log).toStrictEqual([
      line("open", null, null),
      line("accounts", 2, null),
      line("entries", 0),
      line("entries", 2, "acc-002"),
      line("close", null, null),
    ]);
  });

  it("an exception from log changes neither the calls nor the result", async () => {
    const quiet = mixedFake();
    const { result: expected } = await run(quiet, [mixed(1).account]);
    const fake = mixedFake();
    let lines = 0;
    const result = await runPush(fake.client, [mixed(1).account], PUSH, () => {
      lines += 1;
      throw new Error("the log is full");
    });
    expect(result).toStrictEqual(expected);
    expect(fake.calls).toStrictEqual(quiet.calls);
    expect(lines).toBe(LINES.length);
  });

  it("an exception from log does not hide a failed call", async () => {
    const fake = mixedFake({
      fault: (call) => (call.method === "sync" ? { how: "unreachable" } : undefined),
    });
    const result = await runPush(fake.client, [mixed(1).account], PUSH, () => {
      throw new Error("the log is full");
    });
    expect(result).toMatchObject({
      stopped: { step: "sync", accountId: "acc-001", error: "unreachable" },
      closeError: null,
    });
  });

  it("a promise from log is not awaited", async () => {
    const never = () => new Promise<void>(() => undefined);
    const fake = mixedFake();
    // eslint-disable-next-line @typescript-eslint/no-misused-promises -- the wrong use that is tested
    const result = await runPush(fake.client, [mixed(1).account], PUSH, never);
    expect(result.accounts).toMatchObject([{ status: "done" }]);
  });

  it("log is optional", async () => {
    const { result: expected } = await run(mixedFake(), [mixed(1).account]);
    expect(await runPush(mixedFake().client, [mixed(1).account], PUSH)).toStrictEqual(expected);
  });
});

describe("C15 no financial data, Actual id or exception text leaves the run", () => {
  // Every id and text below that may not be passed on holds "MARK"; so does EXCEPTION_TEXT.
  const marked = (id: string, actual: string, pushed: string[] = []): PushRunAccount => ({
    config: { id, actual: { account_id: actual, start_date: "2026-03-01" } },
    records: [
      booked({ id: "MARK-new", accountId: id, description: "MARK-text" }),
      booked({ id: "MARK-changed", accountId: id }),
      vanished({ id: "MARK-gone", accountId: id }),
      booked({ id: "MARK-locked", accountId: id, amount: m(-1) }),
    ],
    pushed,
  });
  const accounts = [
    marked("acc-001", "MARK-act-1"),
    marked("acc-002", "MARK-act-unknown"),
    marked("acc-003", "MARK-act-closed"),
    unmappedAccount(4),
    marked("acc-005", "MARK-act-5"),
  ];
  const entries = (n: number) => [
    entry({ actualId: `MARK-c${String(n)}`, importedId: "MARK-changed" }),
    entry({ actualId: `MARK-g${String(n)}`, importedId: "MARK-gone" }),
    bookedEntry({ actualId: `MARK-l${String(n)}`, importedId: "MARK-locked", reconciled: true }),
  ];
  const budget = { "MARK-act-1": entries(1), "MARK-act-5": entries(5), "MARK-act-closed": [] };

  /** Runs with the marked data and checks every part that must not hold a marker. */
  async function expectNoMarker(
    fault: FakeOptions["fault"],
    options = PUSH,
    input: readonly PushRunAccount[] = accounts,
  ) {
    const fake = fakeActual({
      entries: budget,
      closed: ["MARK-act-closed"],
      ...(fault && { fault }),
    });
    const { result, log } = await run(fake, input, options);
    expect(log).toHaveLength(fake.calls.length);
    const { stopped, closeError, issues } = result;
    expect(JSON.stringify({ log, stopped, closeError, issues })).not.toContain("MARK");
    // Exception texts do not turn up anywhere, not even next to the record ids in `accounts`.
    expect(JSON.stringify(result)).not.toContain("MARK-exception");
    return { result, calls: fake.calls.length };
  }

  for (const options of [PUSH, PREVIEW])
    it(`in a run without failures (${options.mode})`, async () => {
      const { result } = await expectNoMarker(undefined, options);
      expect(result.stopped).toBeNull();
      expect(result.issues.map((i) => i.reason)).toEqual(["not-found", "closed", "unmapped"]);
    });

  for (const how of ["failed", "throw", "reject"] satisfies Fault["how"][])
    it(`when any one call fails (${how})`, async () => {
      const { calls } = await expectNoMarker(undefined);
      expect(calls).toBe(15);
      for (let n = 0; n < calls; n += 1) {
        const { result } = await expectNoMarker((_, i) => (i === n ? { how } : undefined));
        expect(result.stopped ?? result.closeError).not.toBeNull();
      }
    });

  it("when an account is invalid: the error holds a position only", async () => {
    const twice = { ...marked("acc-001", "MARK-act-1"), records: [0, 1].map(() => accounts[0]) };
    const records = twice.records.flatMap((a) => a?.records ?? []);
    const { result } = await expectNoMarker(undefined, PUSH, [{ ...twice, records }]);
    expect(result.accounts).toStrictEqual([
      { accountId: "acc-001", status: "invalid", error: { kind: "duplicate-record", index: 4 } },
    ]);
  });
});

describe("C15 serverVersion", () => {
  const versionFor = async (serverVersion: string | null) => {
    const fake = fakeActual({ entries: { "act-001": [] }, serverVersion });
    return (await run(fake, [account(1)])).result;
  };

  for (const version of ["26.12.0", "26.12.0-beta.1+Build", "v".repeat(32)])
    it(`is returned when it is a plain version: ${version}`, async () => {
      expect((await versionFor(version)).serverVersion).toBe(version);
    });

  for (const [title, version] of [
    ["a space", "26.12 0"],
    ["a line break", "26.12\n0"],
    ["a line break at the end", "26.12.0\n"],
    ["33 characters", "v".repeat(33)],
    ["no characters", ""],
    ["a slash", "26/12"],
    ["a letter outside A to Z", "26.12.ø"],
    ["no value", null],
  ] as const)
    it(`is null for ${title}, and the run goes on`, async () => {
      expect(await versionFor(version)).toMatchObject({
        serverVersion: null,
        stopped: null,
        accounts: [{ accountId: "acc-001", status: "done" }],
      });
    });

  it("is still returned when the run stops after open", async () => {
    const fake = fakeActual({
      entries: { "act-001": [] },
      fault: (call) => (call.method === "entries" ? { how: "timeout" } : undefined),
    });
    const { result } = await run(fake, [account(1)]);
    expect(result).toMatchObject({ serverVersion: "26.12.0", stopped: { step: "entries" } });
  });
});
