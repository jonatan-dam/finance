// T084 push command with stored records: the synthetic examples D1 to D10 (src/push-command/SPEC.md § Synthetic
// examples; acceptance criterion PS11, and through them PS3 to PS7). The setup of C1 to C11, with a real store in a
// temporary directory that is filled through `store.imports.commit`. A and B are the records of src/ingest's
// storedRecords examples; A′ is A with an extra key, so it is not valid. No arguments unless stated.
import { afterEach, describe, expect, it } from "vitest";
import type { ActualEntry } from "../actual-sync/index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { booked, mar, transitioned } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  argsFor,
  continued,
  fakeFor,
  type Ran,
  rowsOf,
  runCommand,
  savedList,
  saveList,
  SERVER_VERSION,
  setUp,
  type Setup,
} from "../../tests/helpers/push-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A,
  A_NOT_VALID,
  B,
  docOf,
  LEFT_OUT,
  NOT_READ,
  notARecord,
  replace,
  store,
} from "../../tests/helpers/push-stored.js";

afterEach(removeTempDirs);

const done = (id: string, created = 0, updated = 0, deleted = 0): string =>
  `${id}: done, created ${String(created)}, updated ${String(updated)}, deleted ${String(deleted)}, kept 0, differences 0`;
const UNMAPPED = "acc-003: not pushed, unmapped";
/** The lines about the balances that follow the account lines of a push (T114): the setup has no `balance_check`. */
const BALANCES = [
  "balance of acc-001: unknown, not-configured",
  "balance of acc-002: unknown, not-configured",
];
/** The calls of a run that has nothing to change. */
const ONLY_READS = ["open", "accounts", "entries act-001", "entries act-002", "close"];
/** The ids of A and B in the order of the store: B ("b" …) before A ("p" …). */
const IDS = [B.id, A.id];

/** The accounts that have a saved list. */
const savedAccounts = (setup: Setup): string[] => rowsOf(setup).map((r) => r.split("=")[0] ?? "");

/** One Actual account on the fake's server, by record id. */
const entryOf = (ran: Ran, id: string): ActualEntry | undefined =>
  ran.fake.snapshot()["act-001"]?.find((e) => e.importedId === id);

/** D1: A and B stored, pushed with no arguments. */
async function afterD1(): Promise<{ readonly setup: Setup; readonly ran: Ran }> {
  const setup = setUp();
  await store(setup, "acc-001", [docOf(A), docOf(B)]);
  const ran = await runCommand(setup, { args: [] });
  expect(ran.code).toBe(0);
  return { setup, ran };
}

describe("D1 first push: no arguments; A and B stored", () => {
  it("calls as C1; created 2; gives 0; saves the ids of A and B, and [] for acc-002", async () => {
    const { setup, ran } = await afterD1();
    expect(ran.trace).toEqual([
      "open",
      "accounts",
      "entries act-001",
      `create act-001 ${IDS.join(",")}`,
      "sync",
      "entries act-001",
      "entries act-002",
      "close",
    ]);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      done("acc-001", 2),
      done("acc-002"),
      UNMAPPED,
      ...BALANCES,
    ]);
    expect(entryOf(ran, A.id)).toMatchObject({ amount: -12_000, date: mar(10), cleared: false });
    expect(entryOf(ran, B.id)).toMatchObject({ amount: -9_900, date: mar(6), cleared: true });
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(IDS);
    expect(await savedList(setup, "acc-002", "act-002")).toEqual([]);
    expect(savedAccounts(setup)).toEqual(["acc-001", "acc-002"]);
  });
});

describe("D2 again: D1 again, the fake keeps its entries", () => {
  it("only reads; created 0; gives 0; the lists are unchanged", async () => {
    const { setup, ran: first } = await afterD1();
    const ran = await runCommand(setup, { args: [], fake: continued(first.fake) });
    expect(ran.code).toBe(0);
    expect(ran.trace).toEqual(ONLY_READS);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      done("acc-001"),
      done("acc-002"),
      UNMAPPED,
      ...BALANCES,
    ]);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(IDS);
    expect(await savedList(setup, "acc-002", "act-002")).toEqual([]);
  });
});

describe("D3 preview: --preview; A and B stored, no saved list", () => {
  it("only reads; planned, create 2; gives 0; saves no list", async () => {
    const setup = setUp();
    await store(setup, "acc-001", [docOf(A), docOf(B)]);
    const ran = await runCommand(setup, { args: ["--preview"] });
    expect(ran.code).toBe(0);
    expect(ran.trace).toEqual(ONLY_READS);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: planned, create 2, update 0, delete 0, kept 0",
      "acc-002: planned, create 0, update 0, delete 0, kept 0",
      UNMAPPED,
    ]);
    expect(rowsOf(setup)).toEqual([]);
  });
});

describe("D4 booked: after D1, A is stored as booked on 2026-03-12, with the same id", () => {
  it("one update in place of create; updated 1; gives 0; the lists are unchanged", async () => {
    const { setup, ran: first } = await afterD1();
    const settled = transitioned(
      A,
      booked(mar(12), -12_000, "GROCERY 1", { transactionDate: mar(10) }),
    );
    await replace(setup, "acc-001", docOf(settled));
    const ran = await runCommand(setup, { args: [], fake: continued(first.fake) });
    expect(ran.code).toBe(0);
    expect(ran.trace).toEqual([
      "open",
      "accounts",
      "entries act-001",
      `update ${entryOf(first, A.id)?.actualId ?? "?"}`,
      "sync",
      "entries act-001",
      "entries act-002",
      "close",
    ]);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      done("acc-001", 0, 1),
      done("acc-002"),
      UNMAPPED,
      ...BALANCES,
    ]);
    expect(entryOf(ran, A.id)).toMatchObject({ amount: -12_000, date: mar(12), cleared: true });
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(IDS);
    expect(await savedList(setup, "acc-002", "act-002")).toEqual([]);
  });
});

describe("D5 vanished: after D1, A is stored as vanished", () => {
  it("one remove in place of create; deleted 1; gives 0; saves only the id of B", async () => {
    const { setup, ran: first } = await afterD1();
    await replace(setup, "acc-001", docOf({ ...A, status: "vanished" }));
    const ran = await runCommand(setup, { args: [], fake: continued(first.fake) });
    expect(ran.code).toBe(0);
    expect(ran.trace).toEqual([
      "open",
      "accounts",
      "entries act-001",
      `remove ${entryOf(first, A.id)?.actualId ?? "?"}`,
      "sync",
      "entries act-001",
      "entries act-002",
      "close",
    ]);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      done("acc-001", 0, 0, 1),
      done("acc-002"),
      UNMAPPED,
      ...BALANCES,
    ]);
    expect(entryOf(ran, A.id)).toBeUndefined();
    expect(await savedList(setup, "acc-001", "act-001")).toEqual([B.id]);
  });
});

/** The store of D6: A′ and B for acc-001. */
async function setUpD6(): Promise<Setup> {
  const setup = setUp();
  await store(setup, "acc-001", [A_NOT_VALID, docOf(B)]);
  return setup;
}

describe("D6 not valid: A′ and B stored", () => {
  it("leaves acc-001 out and pushes acc-002; gives 2; saves only acc-002", async () => {
    const setup = await setUpD6();
    const ran = await runCommand(setup, { args: [] });
    expect(ran.code).toBe(2);
    expect(ran.trace).toEqual(["open", "accounts", "entries act-002", "close"]);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      LEFT_OUT("acc-001"),
      done("acc-002"),
      UNMAPPED,
      "balance of acc-001: unknown, not-pushed",
      "balance of acc-002: unknown, not-configured",
    ]);
    expect(ran.err).toContain(NOT_READ("acc-001", "stored-invalid"));
    expect(savedAccounts(setup)).toEqual(["acc-002"]);
  });
});

describe("D7 none valid: A′ stored, and a record that is not valid for acc-002", () => {
  it("makes no client, prints nothing on stdout and one line per account on stderr; gives 1", async () => {
    const setup = setUp();
    await store(setup, "acc-001", [A_NOT_VALID]);
    await store(setup, "acc-002", [notARecord()]);
    const ran = await runCommand(setup, { args: [] });
    expect(ran.code).toBe(1);
    expect(ran.created).toEqual([]);
    expect(ran.trace).toEqual([]);
    expect(ran.out).toEqual([]);
    expect(ran.err).toEqual([
      NOT_READ("acc-001", "stored-invalid"),
      NOT_READ("acc-002", "stored-invalid"),
    ]);
    expect(rowsOf(setup)).toEqual([]);
  });
});

describe("D8 file wins: --records F, with the store of D6", () => {
  it("calls, prints and saves as C1; gives 0", async () => {
    const setup = await setUpD6();
    const ran = await runCommand(setup, { args: argsFor(setup) });
    expect(ran.code).toBe(0);
    expect(ran.trace).toEqual([
      "open",
      "accounts",
      "entries act-001",
      "create act-001 r1",
      "sync",
      "entries act-001",
      "entries act-002",
      "close",
    ]);
    expect(ran.out).toEqual([SERVER_VERSION, done("acc-001", 1), done("acc-002"), UNMAPPED]);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(["r1"]);
    expect(await savedList(setup, "acc-002", "act-002")).toEqual([]);
  });
});

describe("D9 unmapped: a record that is not valid stored for acc-003 only", () => {
  it("only reads; both mapped accounts done with zeros; acc-003 unmapped; gives 0", async () => {
    const setup = setUp();
    await store(setup, "acc-003", [notARecord()]);
    const ran = await runCommand(setup, { args: [] });
    expect(ran.code).toBe(0);
    expect(ran.trace).toEqual(ONLY_READS);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      done("acc-001"),
      done("acc-002"),
      UNMAPPED,
      ...BALANCES,
    ]);
  });
});

describe("D10 nothing stored: empty import data; [r1] saved for acc-001 and act-001", () => {
  it("only reads; prints as D9; gives 0; the list is still [r1]", async () => {
    const setup = setUp();
    await saveList(setup, "acc-001", "act-001", ["r1"]);
    const ran = await runCommand(setup, { args: [], fake: fakeFor(setup) });
    expect(ran.code).toBe(0);
    expect(ran.trace).toEqual(ONLY_READS);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      done("acc-001"),
      done("acc-002"),
      UNMAPPED,
      ...BALANCES,
    ]);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(["r1"]);
  });
});
