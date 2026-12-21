// T061 push command: the synthetic examples C1 to C11 (src/push-command/SPEC.md § Synthetic examples;
// acceptance criterion PC11, and through them PC6, PC7 and PC9). Setup as in the SPEC: acc-001 → act-001 and
// acc-002 → act-002 from 2026-03-01, acc-003 without actual, the secrets synthetic-budget and synthetic-key,
// the store key 64 times 7, and the fake client of src/actual-sync's Connection tests, in which act-001
// holds the starting balance and act-002 is empty. F is fixtures/push-command/records-f.json.
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import type { ActualEntry } from "../actual-sync/index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failAt, fakeActual, STARTING_BALANCE } from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accountsIn,
  CLOSE_FAILED,
  continued,
  fakeFor,
  holdCall,
  NOTHING_MAPPED,
  PREFIX,
  rec,
  recordsDoc,
  recordsF,
  rowsOf,
  runCommand,
  savedList,
  saveList,
  SERVER_VERSION,
  setUp,
  signal,
  STOPPED,
  writeConfig,
  writeRecordsFile,
} from "../../tests/helpers/push-command.js";

afterEach(removeTempDirs);

/** The `call` lines of C1, in order (one per client call, § Output). */
const C1_CALLS = [
  "call open, account -, count -, error -",
  "call accounts, account -, count 2, error -",
  "call entries, account acc-001, count 1, error -",
  "call create, account acc-001, count 1, error -",
  "call sync, account acc-001, count -, error -",
  "call read-back, account acc-001, count 2, error -",
  "call entries, account acc-002, count 0, error -",
  "call close, account -, count -, error -",
].map((l) => `${PREFIX}${l}`);

const C1_OUT = [
  SERVER_VERSION,
  "acc-001: done, created 1, updated 0, deleted 0, kept 0, differences 0",
  "acc-002: done, created 0, updated 0, deleted 0, kept 0, differences 0",
  "acc-003: not pushed, unmapped",
];

const C1_TRACE = [
  "open",
  "accounts",
  "entries act-001",
  "create act-001 r1",
  "sync",
  "entries act-001",
  "entries act-002",
  "close",
];

/** The server's entries of one Actual account, without the fake's actualId. */
const entriesOf = (snapshot: Readonly<Record<string, readonly ActualEntry[]>>, id: string) =>
  (snapshot[id] ?? []).map((e) => ({
    importedId: e.importedId,
    amount: e.amount,
    date: e.date,
    cleared: e.cleared,
    reconciled: e.reconciled,
    split: e.split,
    transfer: e.transfer,
  }));

describe("C1 first push: --records F, empty store", () => {
  it("calls open, accounts, entries, create, sync, entries, entries, close; prints the summary; gives 0; saves [r1] and []", async () => {
    const setup = setUp();
    const ran = await runCommand(setup);
    expect(ran.code).toBe(0);
    expect(ran.trace).toEqual(C1_TRACE);
    expect(ran.out).toEqual(C1_OUT);
    expect(ran.err).toEqual(C1_CALLS);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(["r1"]);
    expect(await savedList(setup, "acc-002", "act-002")).toEqual([]);
    expect(rowsOf(setup).map((r) => r.split("=")[0])).toEqual(["acc-001", "acc-002"]);
    expect(entriesOf(ran.fake.snapshot(), "act-001")).toContainEqual({
      importedId: "r1",
      amount: -12_000,
      date: "2026-03-12",
      cleared: true,
      reconciled: false,
      split: false,
      transfer: false,
    });
  });
});

describe("C2 again: C1 a second time, the fake keeps its entries", () => {
  it("calls open, accounts, entries twice, close; created 0; gives 0; the lists are unchanged", async () => {
    const setup = setUp();
    const first = await runCommand(setup);
    expect(first.code).toBe(0);
    const ran = await runCommand(setup, { fake: continued(first.fake) });
    expect(ran.code).toBe(0);
    expect(ran.trace).toEqual(["open", "accounts", "entries act-001", "entries act-002", "close"]);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: done, created 0, updated 0, deleted 0, kept 0, differences 0",
      "acc-002: done, created 0, updated 0, deleted 0, kept 0, differences 0",
      "acc-003: not pushed, unmapped",
    ]);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(["r1"]);
    expect(await savedList(setup, "acc-002", "act-002")).toEqual([]);
    expect(ran.fake.snapshot()).toEqual(first.fake.snapshot());
  });
});

describe("C3 preview: --preview --records F, empty store", () => {
  it("calls open, accounts, entries twice, close; prints planned lines; gives 0; saves no list", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, { args: ["--preview", "--records", setup.recordsPath] });
    expect(ran.code).toBe(0);
    expect(ran.trace).toEqual(["open", "accounts", "entries act-001", "entries act-002", "close"]);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: planned, create 1, update 0, delete 0, kept 0",
      "acc-002: planned, create 0, update 0, delete 0, kept 0",
      "acc-003: not pushed, unmapped",
    ]);
    expect(rowsOf(setup)).toEqual([]);
    expect(ran.fake.snapshot()).toEqual(fakeFor(setup).snapshot());
  });
});

describe("C4 sync fails: as C1, sync gives unreachable", () => {
  it("calls as C1 up to sync, then close; both mapped accounts not done; gives 2; saves no list", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, {
      fake: fakeFor(setup, { fault: failAt("sync", "unreachable") }),
    });
    expect(ran.code).toBe(2);
    expect(ran.trace).toEqual([
      "open",
      "accounts",
      "entries act-001",
      "create act-001 r1",
      "sync",
      "close",
    ]);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: not done",
      "acc-002: not done",
      "acc-003: not pushed, unmapped",
    ]);
    expect(ran.err).toContain(`${PREFIX}run stopped at sync, account acc-001: unreachable`);
    expect(rowsOf(setup)).toEqual([]);
  });
});

describe("C5 signal: as C1, stopped resolves while entries for acc-002 waits", () => {
  it("closes before that call answers; acc-001 done and saved, acc-002 not done; prints stopped by a signal; gives 2", async () => {
    const setup = setUp();
    const fake = fakeFor(setup);
    const { stopped, fire } = signal();
    const held = holdCall(fake, "entries act-002", fire);
    const ran = await runCommand(setup, { fake, client: held.client, stopped });
    expect(ran.code).toBe(2);
    expect(held.events.slice(0, 2)).toEqual(["close", "answer entries act-002"]);
    const firstClose = ran.trace.indexOf("close");
    expect(ran.trace.slice(0, firstClose + 1)).toEqual(C1_TRACE);
    expect(ran.trace.slice(firstClose).every((t) => t === "close")).toBe(true);
    expect(ran.out[0]).toBe(SERVER_VERSION);
    expect(ran.out[1]).toMatch(/^acc-001: done, created 1, /);
    expect(ran.out.slice(2)).toEqual(["acc-002: not done", "acc-003: not pushed, unmapped"]);
    expect(ran.err).toContain(STOPPED);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(["r1"]);
    expect(rowsOf(setup).map((r) => r.split("=")[0])).toEqual(["acc-001"]);
  });
});

describe("C6 not synthetic: F with _synthetic false", () => {
  it("makes no call, prints nothing on stdout, gives 1 with the message", async () => {
    const setup = setUp();
    writeRecordsFile(setup, { ...recordsF(), _synthetic: false });
    const ran = await runCommand(setup);
    expect(ran.code).toBe(1);
    expect(ran.created).toEqual([]);
    expect(ran.trace).toEqual([]);
    expect(ran.out).toEqual([]);
    expect(ran.err).toEqual([`${PREFIX}records file: not marked as synthetic`]);
  });
});

describe("C7 unknown account: F with a second record for acc-009", () => {
  it("makes no call, prints nothing on stdout, gives 1 with the message naming record 1", async () => {
    const setup = setUp();
    writeRecordsFile(setup, recordsDoc([rec(), rec({ id: "r2", accountId: "acc-009" })]));
    const ran = await runCommand(setup);
    expect(ran.code).toBe(1);
    expect(ran.created).toEqual([]);
    expect(ran.out).toEqual([]);
    expect(ran.err).toEqual([`${PREFIX}records file: record 1 belongs to no configured account`]);
  });
});

describe("C8 nothing mapped: no account has actual; FINANCE_SECRETS_DIR unset", () => {
  it("makes no call, prints no account is mapped to Actual, gives 0, and creates no store file", async () => {
    const setup = setUp();
    writeConfig(setup, (doc) => {
      for (const a of accountsIn(doc)) delete a.actual;
    });
    const ran = await runCommand(setup, { env: { FINANCE_CONFIG: setup.configPath } });
    expect(ran.code).toBe(0);
    expect(ran.created).toEqual([]);
    expect(ran.out).toEqual([NOTHING_MAPPED]);
    expect(ran.err).toEqual([]);
    expect(existsSync(setup.storePath)).toBe(false);
  });
});

describe("C9 new mapping: the store holds [r1] for acc-001 and act-001; the config maps acc-001 to act-009", () => {
  it("creates r1 in act-009, saves [r1] for act-009, prints as C1 and gives 0", async () => {
    const setup = setUp();
    await saveList(setup, "acc-001", "act-001", ["r1"]);
    writeConfig(setup, (doc) => {
      const first = accountsIn(doc)[0];
      if (first !== undefined) first.actual = { account_id: "act-009", start_date: "2026-03-01" };
    });
    const fake = fakeActual({
      entries: { "act-001": [STARTING_BALANCE], "act-002": [], "act-009": [] },
    });
    const ran = await runCommand(setup, { fake });
    expect(ran.code).toBe(0);
    expect(ran.trace).toEqual(C1_TRACE.map((t) => t.replace("act-001", "act-009")));
    expect(ran.out).toEqual(C1_OUT);
    expect(await savedList(setup, "acc-001", "act-009")).toEqual(["r1"]);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual([]);
    expect(entriesOf(ran.fake.snapshot(), "act-009").map((e) => e.importedId)).toEqual(["r1"]);
  });
});

describe("C10 invalid: a record for acc-002 at position 0, and r2 for acc-001, booked without a booking date, at position 1", () => {
  it("calls open, accounts, entries twice, close; acc-001 invalid at record 1; acc-002 done; gives 2", async () => {
    const setup = setUp();
    writeRecordsFile(
      setup,
      recordsDoc([
        rec({ id: "r3", accountId: "acc-002", status: "vanished", bookingDate: null }),
        rec({ id: "r2", bookingDate: null }),
      ]),
    );
    const ran = await runCommand(setup);
    expect(ran.code).toBe(2);
    expect(ran.trace).toEqual(["open", "accounts", "entries act-001", "entries act-002", "close"]);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: invalid, missing-booking-date, record 1",
      "acc-002: done, created 0, updated 0, deleted 0, kept 0, differences 0",
      "acc-003: not pushed, unmapped",
    ]);
    expect(rowsOf(setup).map((r) => r.split("=")[0])).toEqual(["acc-002"]);
  });
});

describe("C11 clean-up fails: as C1, close gives cleanup-failed", () => {
  it("calls as C1, prints as C1, reports the failed close, saves the lists as in C1, and gives 2", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, {
      fake: fakeFor(setup, { fault: failAt("close", "cleanup-failed") }),
    });
    expect(ran.code).toBe(2);
    expect(ran.trace).toEqual(C1_TRACE);
    expect(ran.out).toEqual(C1_OUT);
    expect(ran.err).toContain(CLOSE_FAILED("cleanup-failed"));
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(["r1"]);
    expect(await savedList(setup, "acc-002", "act-002")).toEqual([]);
  });
});
