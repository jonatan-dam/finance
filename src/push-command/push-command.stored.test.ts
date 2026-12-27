// T084 push command with stored records (src/push-command/SPEC.md § Source of the records, § Order of a command step
// 7, § Output, § Exit codes; acceptance criteria PS3 to PS9). A real store in a temporary directory, filled through
// `store.imports.commit`. `runPush` and `storedRecords` are wrapped in spies that call the real functions, so a test
// sees their arguments and can let one call of `storedRecords` reject. No `--records` unless stated.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failAt, isWriteOrSync } from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { booked, bookedRecord, mar, pending, pendingRecord } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_MARKS,
  accountsIn,
  argsFor,
  continued,
  ERR_FORMS,
  type AccountId,
  fakeFor,
  holdCall,
  MARK,
  MARK_AMOUNT,
  OUT_FORMS,
  PREFIX,
  type Ran,
  rowsOf,
  type RunOptions,
  runCommand,
  savedList,
  saveList,
  SERVER_VERSION,
  setUp,
  type Setup,
  signal,
  STOPPED,
  STOPPED_BEFORE,
  usePassword,
  writeConfig,
  writeRecordsFile,
} from "../../tests/helpers/push-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A,
  A_NOT_VALID,
  B,
  damage,
  docOf,
  importRowsOf,
  LEFT_OUT,
  NOT_READ,
  notARecord,
  store,
  storeTheRest,
} from "../../tests/helpers/push-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { putListRow } from "../../tests/helpers/pushed-lists.js";
import { runPush } from "../actual-sync/index.js";
import { type IngestRecord, storedRecords } from "../ingest/index.js";

vi.mock("../actual-sync/index.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../actual-sync/index.js")>();
  return { ...original, runPush: vi.fn(original.runPush) };
});
vi.mock("../ingest/index.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../ingest/index.js")>();
  return { ...original, storedRecords: vi.fn(original.storedRecords) };
});

const runPushSpy = vi.mocked(runPush);
const storedRecordsSpy = vi.mocked(storedRecords);

beforeEach(() => {
  runPushSpy.mockClear();
  storedRecordsSpy.mockReset(); // back to the real function
});
afterEach(removeTempDirs);

const PUSH: readonly string[] = [];
const PREVIEW: readonly string[] = ["--preview"];

const doneZero = (id: string): string =>
  `${id}: done, created 0, updated 0, deleted 0, kept 0, differences 0`;
const plannedZero = (id: string): string => `${id}: planned, create 0, update 0, delete 0, kept 0`;
const UNMAPPED = "acc-003: not pushed, unmapped";
/** The lines about the balances that follow the account lines of a push (T114): the setup has no `balance_check`. */
const NOT_CONFIGURED = (id: AccountId): string => `balance of ${id}: unknown, not-configured`;
const NOT_PUSHED = (id: AccountId): string => `balance of ${id}: unknown, not-pushed`;
const BOTH_NOT_CONFIGURED = [NOT_CONFIGURED("acc-001"), NOT_CONFIGURED("acc-002")];

/** A valid pending record of acc-002. */
const C: IngestRecord = pendingRecord(pending(mar(11), -700, "COFFEE 1", { accountId: "acc-002" }));

/** The app's entries on the fake's server as [record id, amount, date, cleared], by Actual account. */
function appEntries(ran: Ran): Record<string, unknown[]> {
  return Object.fromEntries(
    Object.entries(ran.fake.snapshot()).map(([id, entries]) => [
      id,
      entries
        .filter((e) => e.importedId !== null)
        .map((e) => [e.importedId, e.amount, e.date, e.cleared]),
    ]),
  );
}

describe("PS3 the stored records of two mapped accounts are pushed", () => {
  // The start date of both accounts is 2026-03-01.
  const first = {
    bookedAtStart: bookedRecord(booked(mar(1), -1, "RENT 1")),
    bookedTooEarly: bookedRecord(booked("2026-02-28", -5_000, "RENT 0")),
    pending: A,
    pendingTooEarly: pendingRecord(pending("2026-02-28", -300, "KIOSK 0")),
    vanished: pendingRecord(pending(mar(8), -4_400, "FUEL 1"), { status: "vanished" }),
  };
  const income = bookedRecord(booked(mar(15), 123_456_789, "SALARY 1", { accountId: "acc-002" }));
  const zero = pendingRecord(pending(mar(1), 0, "HOLD 1", { accountId: "acc-002" }));
  const gone = pendingRecord(pending(mar(9), -900, "SHOP 1", { accountId: "acc-002" }), {
    status: "vanished",
  });

  async function filled(): Promise<Setup> {
    const setup = setUp();
    await store(setup, "acc-001", Object.values(first).map(docOf));
    await store(setup, "acc-002", [income, zero, gone, C].map(docOf));
    return setup;
  }

  it("creates exactly one entry per pending or booked record from the start date on, in its own Actual account, with its id and amount; gives 0 and saves the lists", async () => {
    const setup = await filled();
    const ran = await runCommand(setup, { args: PUSH });
    expect(ran.code).toBe(0);
    const entries = appEntries(ran);
    expect(Object.keys(entries).sort()).toEqual(["act-001", "act-002"]);
    expect(entries["act-001"]).toHaveLength(2);
    expect(entries["act-001"]).toEqual(
      expect.arrayContaining([
        [first.bookedAtStart.id, -1, mar(1), true],
        [A.id, -12_000, mar(10), false],
      ]),
    );
    expect(entries["act-002"]).toHaveLength(3);
    expect(entries["act-002"]).toEqual(
      expect.arrayContaining([
        [income.id, 123_456_789, mar(15), true],
        [zero.id, 0, mar(1), false],
        [C.id, -700, mar(11), false],
      ]),
    );
    expect((await savedList(setup, "acc-001", "act-001")).sort()).toEqual(
      [first.bookedAtStart.id, A.id].sort(),
    );
    expect((await savedList(setup, "acc-002", "act-002")).sort()).toEqual(
      [income.id, zero.id, C.id].sort(),
    );
  });

  it("the same command again makes no create, update, remove or sync call and gives 0", async () => {
    const setup = await filled();
    const once = await runCommand(setup, { args: PUSH });
    const lists = [
      await savedList(setup, "acc-001", "act-001"),
      await savedList(setup, "acc-002", "act-002"),
    ];
    const ran = await runCommand(setup, { args: PUSH, fake: continued(once.fake) });
    expect(ran.code).toBe(0);
    expect(ran.trace.filter(isWriteOrSync)).toEqual([]);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      doneZero("acc-001"),
      doneZero("acc-002"),
      UNMAPPED,
      ...BOTH_NOT_CONFIGURED,
    ]);
    expect(ran.fake.snapshot()).toEqual(once.fake.snapshot());
    expect([
      await savedList(setup, "acc-001", "act-001"),
      await savedList(setup, "acc-002", "act-002"),
    ]).toEqual(lists);
  });

  it("with --preview no write or sync call is made and nothing is saved", async () => {
    const setup = await filled();
    const ran = await runCommand(setup, { args: PREVIEW });
    expect(ran.code).toBe(0);
    expect(ran.trace.filter(isWriteOrSync)).toEqual([]);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: planned, create 2, update 0, delete 0, kept 0",
      "acc-002: planned, create 3, update 0, delete 0, kept 0",
      UNMAPPED,
    ]);
    expect(rowsOf(setup)).toEqual([]);
  });

  it("runPush gets every account in config order: the stored records as they are, in the store's order, and its saved list; [] and [] without actual", async () => {
    const setup = await filled();
    await store(setup, "acc-003", [docOf({ ...A, accountId: "acc-003" })]);
    await saveList(setup, "acc-001", "act-001", [B.id]);
    await runCommand(setup, { args: PUSH });
    expect(runPushSpy).toHaveBeenCalledTimes(1);
    const accounts = runPushSpy.mock.calls[0]?.[1] ?? [];
    const ascending = (records: readonly IngestRecord[]) =>
      [...records].sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(
      accounts.map(({ config, records, pushed }) => ({ id: config.id, records, pushed })),
    ).toEqual([
      { id: "acc-001", records: ascending(Object.values(first)), pushed: [B.id] },
      { id: "acc-002", records: ascending([income, zero, gone, C]), pushed: [] },
      { id: "acc-003", records: [], pushed: [] },
    ]);
  });

  it("reads the records of each mapped account once, in config order, and of no other account", async () => {
    const setup = await filled();
    await runCommand(setup, { args: PUSH });
    expect(storedRecordsSpy.mock.calls.map(([, accountId]) => accountId)).toEqual([
      "acc-001",
      "acc-002",
    ]);
  });
});

describe("PS4 an account without stored records", () => {
  it("is done with only zeros beside an account with records, and its saved list keeps its ids", async () => {
    const setup = setUp();
    await store(setup, "acc-001", [docOf(A)]);
    await saveList(setup, "acc-002", "act-002", ["r1", "r2"]);
    const ran = await runCommand(setup, { args: PUSH });
    expect(ran.code).toBe(0);
    expect(ran.out[2]).toBe(doneZero("acc-002"));
    expect(await savedList(setup, "acc-002", "act-002")).toEqual(["r1", "r2"]);
  });

  it("with --preview it is planned with only zeros, and its saved list keeps its ids", async () => {
    const setup = setUp();
    await saveList(setup, "acc-002", "act-002", ["r1", "r2"]);
    const before = rowsOf(setup);
    const ran = await runCommand(setup, { args: PREVIEW });
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      plannedZero("acc-001"),
      plannedZero("acc-002"),
      UNMAPPED,
    ]);
    expect(rowsOf(setup)).toEqual(before);
  });

  it("with no store file yet the command gives 0", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, { args: PUSH });
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      doneZero("acc-001"),
      doneZero("acc-002"),
      UNMAPPED,
      ...BOTH_NOT_CONFIGURED,
    ]);
  });

  it("stored data that is not valid, or cannot be opened, for an unmapped account changes nothing", async () => {
    const setup = setUp();
    await store(setup, "acc-001", [docOf(A)]);
    await store(setup, "acc-003", [notARecord("x"), notARecord("y")]);
    damage(setup, "acc-003", "y");
    const ran = await runCommand(setup, { args: PUSH });
    expect(ran.code).toBe(0);
    expect(ran.out[1]).toBe(
      "acc-001: done, created 1, updated 0, deleted 0, kept 0, differences 0",
    );
    expect(ran.out[3]).toBe(UNMAPPED);
    expect(ran.err.filter((line) => line.includes("acc-003"))).toEqual([]);
  });
});

describe("PS5 one source, never both", () => {
  it("with --records F the calls, the output, the saved lists and the exit code are those without stored records, and the store's records are not read", async () => {
    const plain = setUp();
    const expected = await runCommand(plain, { args: argsFor(plain) });
    expect(expected.code).toBe(0);
    expect(expected.trace).toContain("create act-001 r1");

    const setup = setUp();
    await store(setup, "acc-001", [docOf(A), docOf(B)]);
    await store(setup, "acc-002", [notARecord()]);
    const ran = await runCommand(setup, { args: argsFor(setup) });
    expect(ran.code).toBe(0);
    expect(ran.fake.calls).toEqual(expected.fake.calls);
    expect(ran.out).toEqual(expected.out);
    expect(ran.err).toEqual(expected.err);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(["r1"]);
    expect(await savedList(setup, "acc-002", "act-002")).toEqual([]);
    expect(storedRecordsSpy).not.toHaveBeenCalled();
  });

  it("without --records a records file that exists changes nothing, also when it is not valid", async () => {
    const setup = setUp();
    await store(setup, "acc-001", [docOf(A)]);
    writeRecordsFile(setup, { text: "{" });
    const ran = await runCommand(setup, { args: PUSH });
    expect(ran.code).toBe(0);
    expect(ran.trace.filter(isWriteOrSync)).toEqual([`create act-001 ${A.id}`, "sync"]);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual([A.id]);
  });
});

// ---- Records that cannot be read ----

type Unreadable = {
  readonly what: string;
  readonly kind: string;
  /** Makes the stored records of acc-001 (A, B and one more) impossible to read. */
  readonly spoil: (setup: Setup) => Promise<void>;
};

const NEIGHBOUR = bookedRecord(booked(mar(12), 25_000, "REFUND 1"));

const UNREADABLE: readonly Unreadable[] = [
  {
    what: "one record among valid ones is not valid",
    kind: "stored-invalid",
    spoil: (setup) => store(setup, "acc-001", [docOf(B), A_NOT_VALID, docOf(NEIGHBOUR)]),
  },
  {
    what: "the store cannot open one record among valid ones",
    kind: "storage",
    spoil: async (setup) => {
      await store(setup, "acc-001", [docOf(B), docOf(A), docOf(NEIGHBOUR)]);
      damage(setup, "acc-001", A.id);
    },
  },
  {
    what: "storedRecords rejects",
    kind: "storage",
    spoil: async (setup) => {
      await store(setup, "acc-001", [docOf(A)]);
      storedRecordsSpy.mockImplementationOnce(() =>
        Promise.reject(new Error(`synthetic rejection ${MARK.record}`)),
      );
    },
  },
];

describe("PS6 an account whose stored records cannot be read is left out", () => {
  for (const { what, kind, spoil } of UNREADABLE) {
    /** acc-001 cannot be read and has a saved list; acc-002 holds the record C. */
    const prepare = async (): Promise<{ setup: Setup; before: string[] }> => {
      const setup = setUp();
      await store(setup, "acc-002", [docOf(C)]);
      await saveList(setup, "acc-001", "act-001", [B.id]);
      const before = rowsOf(setup);
      await spoil(setup);
      return { setup, before };
    };

    /** One line on err before the first call, one in the summary, and no call for act-001. */
    const expectLeftOut = (ran: Ran, second: string, ...balances: readonly string[]): void => {
      expect(ran.code).toBe(2);
      expect(ran.err[0]).toBe(NOT_READ("acc-001", kind));
      expect(ran.err.filter((line) => line.includes("stored records not read"))).toHaveLength(1);
      expect(ran.err[1]).toBe(`${PREFIX}call open, account -, count -, error -`);
      expect(ran.err.slice(1).filter((line) => line.includes("acc-001"))).toEqual([]);
      expect(ran.out).toEqual([SERVER_VERSION, LEFT_OUT("acc-001"), second, UNMAPPED, ...balances]);
      expect(ran.trace.filter((call) => call.includes("act-001"))).toEqual([]);
    };

    it(`${what}: ${kind}; acc-002 is pushed and saved; the saved list of acc-001 is unchanged; gives 2`, async () => {
      const { setup, before } = await prepare();
      const ran = await runCommand(setup, { args: PUSH });
      expectLeftOut(
        ran,
        "acc-002: done, created 1, updated 0, deleted 0, kept 0, differences 0",
        NOT_PUSHED("acc-001"),
        NOT_CONFIGURED("acc-002"),
      );
      expect(appEntries(ran)).toEqual({ "act-001": [], "act-002": [[C.id, -700, mar(11), false]] });
      expect(await savedList(setup, "acc-002", "act-002")).toEqual([C.id]);
      expect(rowsOf(setup).filter((row) => row.startsWith("acc-001="))).toEqual(before);
    });

    it(`${what}, with --preview: the same lines, nothing is saved, gives 2`, async () => {
      const { setup, before } = await prepare();
      const ran = await runCommand(setup, { args: PREVIEW });
      expectLeftOut(ran, "acc-002: planned, create 1, update 0, delete 0, kept 0");
      expect(ran.trace.filter(isWriteOrSync)).toEqual([]);
      expect(rowsOf(setup)).toEqual(before);
    });
  }

  it("the last mapped account is left out: the first is still pushed and saved, and the summary keeps config order", async () => {
    const setup = setUp();
    await store(setup, "acc-001", [docOf(A)]);
    await store(setup, "acc-002", [notARecord()]);
    const ran = await runCommand(setup, { args: PUSH });
    expect(ran.code).toBe(2);
    expect(ran.err[0]).toBe(NOT_READ("acc-002", "stored-invalid"));
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: done, created 1, updated 0, deleted 0, kept 0, differences 0",
      LEFT_OUT("acc-002"),
      UNMAPPED,
      NOT_CONFIGURED("acc-001"),
      NOT_PUSHED("acc-002"),
    ]);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual([A.id]);
    expect(rowsOf(setup).filter((row) => row.startsWith("acc-002="))).toEqual([]);
  });
});

describe("PS7 the records of every mapped account cannot be read", () => {
  for (const [mode, args] of [
    ["push", PUSH],
    ["preview", PREVIEW],
  ] as const) {
    it(`${mode}: gives 1 without a client, one line per account in config order with its own kind, an empty stdout, and no saved list changes`, async () => {
      const setup = setUp();
      await store(setup, "acc-001", [docOf(A)]);
      damage(setup, "acc-001", A.id);
      await store(setup, "acc-002", [docOf(C), notARecord()]);
      await saveList(setup, "acc-001", "act-001", [A.id]);
      await saveList(setup, "acc-002", "act-002", [C.id]);
      const before = rowsOf(setup);
      const ran = await runCommand(setup, { args });
      expect(ran.code).toBe(1);
      expect(ran.created).toEqual([]);
      expect(ran.out).toEqual([]);
      expect(ran.err).toEqual([
        NOT_READ("acc-001", "storage"),
        NOT_READ("acc-002", "stored-invalid"),
      ]);
      expect(rowsOf(setup)).toEqual(before);
    });
  }

  it("the only mapped account cannot be read: gives 1, also with an unmapped account beside it", async () => {
    const setup = setUp();
    writeConfig(setup, (doc) => {
      delete accountsIn(doc)[1]?.actual;
    });
    await store(setup, "acc-001", [A_NOT_VALID]);
    const ran = await runCommand(setup, { args: PUSH });
    expect(ran.code).toBe(1);
    expect(ran.created).toEqual([]);
    expect(ran.out).toEqual([]);
    expect(ran.err).toEqual([NOT_READ("acc-001", "stored-invalid")]);
  });
});

describe("PS8 with acc-001 left out", () => {
  /** A′ for acc-001 and a valid record for acc-002. */
  async function leftOut(): Promise<Setup> {
    const setup = setUp();
    await store(setup, "acc-001", [A_NOT_VALID]);
    await store(setup, "acc-002", [docOf(C)]);
    return setup;
  }

  it("a run that stops at open: acc-002 not done, acc-001 still records not read; gives 2", async () => {
    const setup = await leftOut();
    const ran = await runCommand(setup, {
      args: PUSH,
      fake: fakeFor(setup, { fault: failAt("open", "unreachable") }),
    });
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([
      LEFT_OUT("acc-001"),
      "acc-002: not done",
      UNMAPPED,
      NOT_PUSHED("acc-001"),
      NOT_PUSHED("acc-002"),
    ]);
    expect(ran.err).toContain(`${PREFIX}run stopped at open, account -: unreachable`);
    expect(rowsOf(setup)).toEqual([]);
  });

  it("a signal during the run: acc-002 not done, acc-001 still records not read; gives 2", async () => {
    const setup = await leftOut();
    const fake = fakeFor(setup);
    const { stopped, fire } = signal();
    const held = holdCall(fake, "entries act-002", fire);
    const ran = await runCommand(setup, { args: PUSH, fake, client: held.client, stopped });
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      LEFT_OUT("acc-001"),
      "acc-002: not done",
      UNMAPPED,
      NOT_PUSHED("acc-001"),
      NOT_PUSHED("acc-002"),
    ]);
    expect(ran.err).toContain(STOPPED);
  });

  it("stopped has resolved before step 8: gives 1 with `stopped by a signal before the run`, and makes no client", async () => {
    const setup = await leftOut();
    const ran = await runCommand(setup, { args: PUSH, stopped: Promise.resolve() });
    expect(ran.code).toBe(1);
    expect(ran.created).toEqual([]);
    expect(ran.out).toEqual([]);
    expect(ran.err).toEqual([NOT_READ("acc-001", "stored-invalid"), STOPPED_BEFORE]);
  });

  for (const failing of ["acc-001", "acc-002"] as const) {
    it(`a failing pushedLists.get for ${failing} gives 1 with only its own message, also when stored records are not valid`, async () => {
      const setup = await leftOut();
      putListRow(setup.storePath, failing, Buffer.from("not a sealed blob, synthetic bytes"));
      const before = rowsOf(setup);
      const ran = await runCommand(setup, { args: PUSH });
      expect(ran.code).toBe(1);
      expect(ran.created).toEqual([]);
      expect(ran.out).toEqual([]);
      expect(ran.err).toEqual([`${PREFIX}store: pushed lists: storage`]);
      expect(rowsOf(setup)).toEqual(before);
    });
  }
});

describe("PS9 no line holds a marker, and the import data does not change", () => {
  /** A record with a marker in its id, keys, description, `fields` and `rawRef`, and a distinctive amount. */
  const marked = (accountId: AccountId | "acc-003", n: number): IngestRecord => {
    const record = pendingRecord(
      pending(mar(10 + n), MARK_AMOUNT - n, `${MARK.description} ${String(n)}`, {
        accountId,
        rawRef: `raw-${MARK.record}`,
        fields: { entry_reference: `ref-${MARK.record}`, amount: String(MARK_AMOUNT) },
      }),
    );
    const id = `${record.id}-${MARK.record}`;
    return { ...record, id, pendingKey: id, stableId: `stable-${MARK.record}` };
  };
  const spoiled = (record: IngestRecord) => ({
    id: record.id,
    document: { ...record, [`key-${MARK.record}`]: MARK_AMOUNT },
  });

  type Case = {
    readonly what: string;
    readonly code: 0 | 1 | 2;
    /** The accounts whose second record is not valid. */
    readonly invalid: readonly AccountId[];
    /** The account of which the store cannot open the first record. */
    readonly damaged?: AccountId;
    readonly options?: (setup: Setup) => RunOptions;
  };
  const cases: readonly Case[] = [
    { what: "a push of valid records", code: 0, invalid: [] },
    {
      what: "a preview of valid records",
      code: 0,
      invalid: [],
      options: () => ({ args: PREVIEW }),
    },
    { what: "a push with one account not valid", code: 2, invalid: ["acc-001"] },
    {
      what: "a preview with one account that the store cannot open",
      code: 2,
      invalid: [],
      damaged: "acc-002",
      options: () => ({ args: PREVIEW }),
    },
    { what: "no account valid", code: 1, invalid: ["acc-001", "acc-002"] },
    {
      what: "a run that stops at sync",
      code: 2,
      invalid: [],
      options: (setup) => ({ fake: fakeFor(setup, { fault: failAt("sync", "unreachable") }) }),
    },
    {
      what: "--records beside stored records",
      code: 0,
      invalid: ["acc-002"],
      options: (setup) => ({ args: argsFor(setup) }),
    },
  ];

  for (const { what, code, invalid, damaged, options } of cases) {
    it(`${what}: gives ${String(code)}, every line has a form of the SPEC, no marker, and the same import data before and after`, async () => {
      const setup = setUp({ marked: true });
      usePassword(setup);
      for (const accountId of ["acc-001", "acc-002", "acc-003"] as const) {
        const [one, two] = [marked(accountId, 1), marked(accountId, 2)];
        const bad = invalid.some((id) => id === accountId);
        await store(setup, accountId, [docOf(one), bad ? spoiled(two) : docOf(two)]);
        await storeTheRest(setup, accountId, `note-${MARK.record}`);
        if (damaged === accountId) damage(setup, accountId, one.id);
      }
      const before = await importRowsOf(setup);
      // Per account: the state, two records, a raw response, an event and a balance.
      expect(before).toHaveLength(18);

      const ran = await runCommand(setup, { args: PUSH, ...options?.(setup) });

      expect(ran.code).toBe(code);
      expect(ran.out.length + ran.err.length).toBeGreaterThan(0);
      for (const line of ran.out)
        expect(
          OUT_FORMS.some((form) => form.test(line)),
          `out line of no allowed form: ${line}`,
        ).toBe(true);
      for (const line of ran.err)
        expect(
          ERR_FORMS.some((form) => form.test(line)),
          `err line of no allowed form: ${line}`,
        ).toBe(true);
      for (const line of [...ran.out, ...ran.err])
        for (const mark of ALL_MARKS) expect(line).not.toContain(mark);
      expect(await importRowsOf(setup)).toEqual(before);
    });
  }
});
