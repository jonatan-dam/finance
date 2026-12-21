// T061 push command: the output (src/push-command/SPEC.md § Output, § Messages; acceptance criterion PC8).
// Every line of out and err has one of the fixed forms; the summary is in config order, with kept counts
// per reason and file positions for invalid; there is one call line per client call. In a marked setup
// (markers in every path, the Actual account ids, the secrets and the server address) and with markers in
// record ids, descriptions and amounts, no line holds a marker.
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  failAt,
  type Fake,
  type FakeOptions,
  STARTING_BALANCE,
} from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bookedEntry, entry, m } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_MARKS,
  accountsIn,
  ERR_FORMS,
  fakeFor,
  MARK,
  MARK_AMOUNT,
  OUT_FORMS,
  PREFIX,
  putSecret,
  type Ran,
  type RecordJson,
  rec,
  recordsDoc,
  runCommand,
  saveList,
  SERVER_VERSION,
  setUp,
  type Setup,
  usePassword,
  writeConfig,
  writeRecordsFile,
} from "../../tests/helpers/push-command.js";

afterEach(removeTempDirs);

/** Every line has an allowed form (refusal lines are given by the caller) and holds no marker. */
function expectClean(ran: Ran, refusals: readonly string[] = []): void {
  for (const line of ran.out)
    expect(
      OUT_FORMS.some((f) => f.test(line)),
      `out line of no allowed form: ${line}`,
    ).toBe(true);
  for (const line of ran.err)
    expect(
      ERR_FORMS.some((f) => f.test(line)) || refusals.includes(line),
      `err line of no allowed form: ${line}`,
    ).toBe(true);
  for (const line of [...ran.out, ...ran.err])
    for (const m of ALL_MARKS) expect(line, `marker ${m}`).not.toContain(m);
}

/** A record with markers in its id, description and amount. */
const marked = (n: number, over: Partial<RecordJson> = {}): RecordJson =>
  rec({
    id: `r${String(n)}-${MARK.record}`,
    description: `${MARK.description} ${String(n)}`,
    amount: MARK_AMOUNT - n,
    ...over,
  });

/** The marked setup with marked records for both mapped accounts and the unmapped one. */
function markedSetup(): Setup {
  const setup = setUp({ marked: true });
  usePassword(setup);
  writeRecordsFile(
    setup,
    recordsDoc([
      marked(1),
      marked(2, { accountId: "acc-002", status: "pending", bookingDate: null }),
      marked(3, { accountId: "acc-003" }),
      marked(4),
    ]),
  );
  return setup;
}

const markedFake = (setup: Setup, over: FakeOptions = {}): Fake => fakeFor(setup, over);

describe("PC8 no line holds a marker, and every line has an allowed form", () => {
  it("a push that creates records", async () => {
    const setup = markedSetup();
    const ran = await runCommand(setup, { fake: markedFake(setup) });
    expect(ran.code).toBe(0);
    expect(ran.created).toHaveLength(1);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: done, created 2, updated 0, deleted 0, kept 0, differences 0",
      "acc-002: done, created 1, updated 0, deleted 0, kept 0, differences 0",
      "acc-003: not pushed, unmapped",
    ]);
    expectClean(ran);
  });

  it("a second push, with the saved lists", async () => {
    const setup = markedSetup();
    const first = await runCommand(setup, { fake: markedFake(setup) });
    const ran = await runCommand(setup, {
      fake: markedFake(setup, { entries: first.fake.snapshot() }),
    });
    expect(ran.code).toBe(0);
    expectClean(ran);
  });

  it("a preview", async () => {
    const setup = markedSetup();
    const ran = await runCommand(setup, {
      fake: markedFake(setup),
      args: ["--preview", "--records", setup.recordsPath],
    });
    expect(ran.code).toBe(0);
    expectClean(ran);
  });

  for (const [at, kind] of [
    ["open", "unauthorized"],
    ["accounts", "invalid-response"],
    ["create", "timeout"],
    ["sync", "unreachable"],
    ["entries", "throw"],
    ["close", "cleanup-failed"],
  ] as const) {
    it(`a run whose ${at} call fails with ${kind}`, async () => {
      const setup = markedSetup();
      const ran = await runCommand(setup, { fake: markedFake(setup, { fault: failAt(at, kind) }) });
      expect(ran.code).toBe(2);
      expectClean(ran);
    });
  }

  it("an invalid account, a not-found and a closed Actual account", async () => {
    const setup = markedSetup();
    writeConfig(setup, (doc) => {
      const third = accountsIn(doc)[2];
      if (third !== undefined)
        third.actual = { account_id: `act-404-${MARK.actual}`, start_date: "2026-03-01" };
    });
    writeRecordsFile(
      setup,
      recordsDoc([marked(1, { bookingDate: null }), marked(2, { accountId: "acc-002" })]),
    );
    const ran = await runCommand(setup, {
      fake: markedFake(setup, { closed: [setup.actualIds["acc-002"]] }),
    });
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: invalid, missing-booking-date, record 0",
      "acc-002: not pushed, closed",
      "acc-003: not pushed, not-found",
    ]);
    expectClean(ran);
  });

  it("a records file of the wrong form", async () => {
    const setup = markedSetup();
    writeRecordsFile(setup, recordsDoc([marked(1), { ...marked(2), extra: MARK.description }]));
    const ran = await runCommand(setup);
    const refusal = `${PREFIX}records file: record 1 has the wrong form`;
    expect(ran.err).toEqual([refusal]);
    expectClean(ran, [refusal]);
  });

  it("a records file path that does not exist", async () => {
    const setup = markedSetup();
    const ran = await runCommand(setup, {
      args: ["--records", join(setup.base, `none-${MARK.path}.json`)],
    });
    const refusal = `${PREFIX}records file: missing`;
    expect(ran.err).toEqual([refusal]);
    expectClean(ran, [refusal]);
  });

  it("a wrong store key and a secret that is not a key", async () => {
    const setup = markedSetup();
    await saveList(setup, "acc-001", setup.actualIds["acc-001"], []);
    putSecret(setup, "store-key", `${"8".repeat(64)}\n`);
    const wrong = await runCommand(setup);
    expect(wrong.err).toEqual([`${PREFIX}store: wrong-key`]);
    expectClean(wrong, wrong.err);
    putSecret(setup, "store-key", `${MARK.apiKey}\n`);
    const invalid = await runCommand(setup);
    expect(invalid.code).toBe(1);
    expectClean(invalid, invalid.err);
  });

  it("a secrets directory inside the repository", async () => {
    const setup = markedSetup();
    const ran = await runCommand(setup, { repoDir: setup.base });
    expect(ran.code).toBe(1);
    expectClean(ran, ran.err);
    expect(ran.err).toHaveLength(1);
  });
});

describe("PC8 the summary: config order, kept counts per reason, file positions for invalid", () => {
  /**
   * acc-001's entries give every kept reason: ka has two entries (duplicate), kb and kc are reconciled with
   * another amount (locked), kd is split and ke a transfer with another amount, and kf is in the saved list
   * without an entry (deleted). The file lists them in another order than the reasons.
   */
  async function keptSetup(): Promise<{ setup: Setup; fake: Fake }> {
    const setup = setUp();
    const ids = ["kf", "ke", "kd", "kc", "kb", "ka"];
    writeRecordsFile(setup, recordsDoc(ids.map((id) => rec({ id }))));
    await saveList(setup, "acc-001", "act-001", ["kf"]);
    const own = (id: string, n: number, o: Parameters<typeof bookedEntry>[0] = {}) =>
      bookedEntry({ actualId: `x${String(n)}`, importedId: id, ...o });
    const fake = fakeFor(setup, {
      entries: {
        "act-001": [
          STARTING_BALANCE,
          own("ka", 1),
          own("ka", 2),
          own("kb", 3, { amount: m(-1), reconciled: true }),
          own("kc", 4, { amount: m(-2), reconciled: true }),
          own("kd", 5, { amount: m(-3), split: true }),
          own("ke", 6, { amount: m(-4), transfer: true }),
        ],
        "act-002": [entry({ actualId: "y1", importedId: null })],
      },
    });
    return { setup, fake };
  }

  it("done: the reasons in the order duplicate, locked, split, transfer, deleted, with their counts", async () => {
    const { setup, fake } = await keptSetup();
    const ran = await runCommand(setup, { fake });
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: done, created 0, updated 0, deleted 0, kept 6, differences 0 (duplicate 1, locked 2, split 1, transfer 1, deleted 1)",
      "acc-002: done, created 0, updated 0, deleted 0, kept 0, differences 0",
      "acc-003: not pushed, unmapped",
    ]);
    expectClean(ran);
  });

  it("planned: the same kept part", async () => {
    const { setup, fake } = await keptSetup();
    const ran = await runCommand(setup, {
      fake,
      args: ["--preview", "--records", setup.recordsPath],
    });
    expect(ran.out[1]).toBe(
      "acc-001: planned, create 0, update 0, delete 0, kept 6 (duplicate 1, locked 2, split 1, transfer 1, deleted 1)",
    );
  });

  it("a reason with a count of 0 is left out", async () => {
    const setup = setUp();
    writeRecordsFile(setup, recordsDoc([rec({ id: "kf" }), rec({ id: "r2" })]));
    await saveList(setup, "acc-001", "act-001", ["kf"]);
    const ran = await runCommand(setup);
    expect(ran.out[1]).toBe(
      "acc-001: done, created 1, updated 0, deleted 0, kept 1, differences 0 (deleted 1)",
    );
  });

  it("account lines follow the config order, not the order of the records file", async () => {
    const setup = setUp();
    writeConfig(setup, (doc) => {
      doc.accounts = [...accountsIn(doc)].reverse();
    });
    writeRecordsFile(setup, recordsDoc([rec(), rec({ id: "r2", accountId: "acc-002" })]));
    const ran = await runCommand(setup);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-003: not pushed, unmapped",
      "acc-002: done, created 1, updated 0, deleted 0, kept 0, differences 0",
      "acc-001: done, created 1, updated 0, deleted 0, kept 0, differences 0",
    ]);
  });

  it("invalid gives the record's position in the file's records, not in the account's own list", async () => {
    const setup = setUp();
    writeRecordsFile(
      setup,
      recordsDoc([
        rec({ id: "r7", accountId: "acc-002" }),
        rec({ id: "r8", accountId: "acc-003" }),
        rec({ id: "r1" }),
        rec({ id: "r9", accountId: "acc-002" }),
        rec({ id: "r2", bookingDate: null }),
      ]),
    );
    const ran = await runCommand(setup);
    expect(ran.out[1]).toBe("acc-001: invalid, missing-booking-date, record 4");
  });

  it("too many deletes gives the count and the limit", async () => {
    const setup = setUp();
    writeConfig(setup, (doc) => {
      (doc.actual as Record<string, unknown>).max_deletes_per_account = 1;
    });
    writeRecordsFile(
      setup,
      recordsDoc([rec({ id: "r5", status: "vanished" }), rec({ id: "r6", status: "vanished" })]),
    );
    const fake = fakeFor(setup, {
      entries: {
        "act-001": [
          entry({ actualId: "e5", importedId: "r5" }),
          entry({ actualId: "e6", importedId: "r6" }),
        ],
        "act-002": [],
      },
    });
    const ran = await runCommand(setup, { fake });
    expect(ran.out[1]).toBe("acc-001: too many deletes, delete 2, limit 1");
  });

  it("no server version line when the fake gives none", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, { fake: fakeFor(setup, { serverVersion: null }) });
    expect(ran.out[0]).toBe(
      "acc-001: done, created 1, updated 0, deleted 0, kept 0, differences 0",
    );
    expect(ran.out).toHaveLength(3);
  });
});

describe("PC8 one call line per client call, close included", () => {
  it("in an undisturbed push, the call lines are those of the fake's calls, in order", async () => {
    const setup = setUp();
    writeRecordsFile(setup, recordsDoc([rec(), rec({ id: "r2", accountId: "acc-002" })]));
    const ran = await runCommand(setup);
    const calls = ran.err.filter((l) => l.startsWith(`${PREFIX}call `));
    expect(calls).toEqual(ran.err);
    expect(calls).toHaveLength(ran.trace.length);
    const steps = calls.map((l) => /^finance push: call ([a-z-]+),/.exec(l)?.[1]);
    expect(steps).toEqual([
      "open",
      "accounts",
      "entries",
      "create",
      "sync",
      "read-back",
      "entries",
      "create",
      "sync",
      "read-back",
      "close",
    ]);
  });

  it("a failed call has its error kind and no count", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, {
      fake: fakeFor(setup, { fault: failAt("sync", "unreachable") }),
    });
    expect(ran.err).toContain(`${PREFIX}call sync, account acc-001, count -, error unreachable`);
    expect(ran.err).toContain(`${PREFIX}call close, account -, count -, error -`);
    expect(ran.err.filter((l) => l.startsWith(`${PREFIX}call `))).toHaveLength(ran.trace.length);
  });

  it("a failed close has its error kind", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, {
      fake: fakeFor(setup, { fault: failAt("close", "cleanup-failed") }),
    });
    expect(ran.err).toContain(`${PREFIX}call close, account -, count -, error cleanup-failed`);
  });
});
