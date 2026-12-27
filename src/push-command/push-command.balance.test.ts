// T114 push command, the balance in Actual, in a push of stored records (src/push-command/SPEC.md § Balance in Actual, "In
// the push command"; acceptance criteria BA8 and BA11). A real store in a temporary directory whose calls of the import
// data are noted, the fake client, and `runPush` in a spy that calls the real function. No arguments: a push.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failAt } from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { entry } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  B1,
  balanceLines,
  balanceOf,
  EARLY,
  fakeWith,
  first,
  FORM_CASES,
  GONE,
  linesOf,
  NO_USABLE,
  NOT_PUSHED,
  notValid,
  otherLines,
  prepareCase,
  second,
  setUpBalances,
  storedWith,
  typed,
  U2,
} from "../../tests/helpers/push-balance.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accountsIn,
  CLOSE_FAILED,
  holdCall,
  PREFIX,
  runCommand,
  type RunOptions,
  savedList,
  saveList,
  type Setup,
  signal,
  STOPPED,
} from "../../tests/helpers/push-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { A, A_NOT_VALID, docOf, importRowsOf } from "../../tests/helpers/push-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { notes } from "../../tests/helpers/push-watch.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readsOf, type StoredAccount } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { withRaw } from "../../tests/helpers/scenarios.js";
import { type PushAccountOutcome, runPush } from "../actual-sync/index.js";

vi.mock("../actual-sync/index.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../actual-sync/index.js")>();
  return { ...original, runPush: vi.fn(original.runPush) };
});
vi.mock("../store/index.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../store/index.js")>();
  const { watched } = await import("../../tests/helpers/push-watch.js");
  return { ...original, openStore: watched(original.openStore) };
});

const runPushSpy = vi.mocked(runPush);

beforeEach(() => {
  runPushSpy.mockReset(); // back to the real function
});
afterEach(removeTempDirs);

/** Balances that would give a `mismatch` with the typed entry of `TYPED`. */
const MISMATCH = storedWith([first(), second()]);
const TYPED = typed(-5_000);

describe("BA8 one line for each mapped account, with each form of `Lines`", () => {
  for (const c of FORM_CASES)
    it(`${c.what}: after all account lines, and no line for acc-003`, async () => {
      const { setup, options } = await prepareCase(c);
      const ran = await runCommand(setup, options);
      expect(ran.out.slice(-3)).toEqual(["acc-003: not pushed, unmapped", ...linesOf(c)]);
      expect(balanceLines(ran)).toHaveLength(2);
    });

  it("both accounts are compared, each with its own balances, records and Actual account", async () => {
    const setup = await setUpBalances({
      "acc-001": storedWith([first()]),
      "acc-002": storedWith([first(700)], [], "acc-002"),
    });
    const ran = await runCommand(setup, {
      args: ["--show-amounts"],
      stdoutIsTerminal: true,
    });
    expect(balanceLines(ran)).toEqual([
      balanceOf("acc-001", "equal, bank's balance of 2026-03-10, difference 0.00 kr"),
      balanceOf("acc-002", "unconfirmed, bank's balance of 2026-03-10, difference 7.00 kr"),
    ]);
  });

  it("the lines are in config order, also with acc-002 first and the account without actual in between", async () => {
    const setup = await setUpBalances(
      { "acc-001": storedWith([first()]) },
      {
        edit: (doc) => {
          const [one, two, three] = accountsIn(doc);
          if (one === undefined || two === undefined || three === undefined)
            throw new Error("the setup has three accounts");
          doc.accounts = [two, three, one];
        },
      },
    );
    const ran = await runCommand(setup, { args: [] });
    expect(ran.out.slice(-3)).toEqual([
      "acc-001: done, created 2, updated 0, deleted 0, kept 0, differences 0",
      U2,
      balanceOf("acc-001", "equal"),
    ]);
  });
});

// ---- not-pushed ----

type NotDone = {
  readonly what: string;
  /** The line of acc-001 before the lines about the balances. */
  readonly line: string;
  readonly records?: StoredAccount["records"];
  readonly edit?: (doc: JsonObject) => void;
  readonly prepare?: (setup: Setup) => Promise<void> | void;
  readonly options?: (setup: Setup) => RunOptions;
  /** What the line of acc-002 says; `NO_USABLE` unless given. */
  readonly other?: string;
};

const NOT_DONE: readonly NotDone[] = [
  {
    what: "invalid",
    line: "acc-001: invalid, missing-booking-date, record 0",
    // storedRecords has already checked what planPush checks, so the real run never gives this for stored records.
    prepare: async () => {
      const { runPush: real } =
        await vi.importActual<typeof import("../actual-sync/index.js")>("../actual-sync/index.js");
      runPushSpy.mockImplementationOnce(async (...args) => {
        const run = await real(...args);
        const invalid: PushAccountOutcome = {
          accountId: "acc-001",
          status: "invalid",
          error: { kind: "missing-booking-date", index: 0 },
        };
        return {
          ...run,
          accounts: run.accounts.map((a) => (a.accountId === "acc-001" ? invalid : a)),
        };
      });
    },
  },
  {
    what: "too-many-deletes",
    line: "acc-001: too many deletes, delete 1, limit 0",
    records: [docOf(B1), docOf(GONE)],
    edit: (doc) => setAt(doc, "actual.max_deletes_per_account", 0),
    prepare: (setup) => saveList(setup, "acc-001", "act-001", [GONE.id]),
    options: (setup) => ({
      fake: fakeWith(setup, [
        entry({ actualId: "gone-1", importedId: GONE.id, amount: GONE.amount, date: mar(8) }),
      ]),
    }),
  },
  {
    what: "not-done",
    line: "acc-001: not done",
    options: (setup) => ({
      fake: fakeWith(setup, [], { fault: failAt("entries act-001", "unreachable") }),
    }),
    other: NOT_PUSHED,
  },
  {
    what: "not-found",
    line: "acc-001: not pushed, not-found",
    options: (setup) => ({ fake: fakeWith(setup, [], { entries: { "act-002": [] } }) }),
  },
  {
    what: "closed",
    line: "acc-001: not pushed, closed",
    options: (setup) => ({ fake: fakeWith(setup, [], { closed: ["act-001"] }) }),
  },
  {
    what: "left out, because its stored records could not be read",
    line: "acc-001: not pushed, records not read",
    records: [docOf(B1), A_NOT_VALID],
  },
];

describe("BA8 an account that is not done is not-pushed", () => {
  /** What is stored about the balance of acc-001: the comparison would say something else for each. */
  const BALANCES: readonly (readonly [string, Pick<StoredAccount, "balances">, boolean])[] = [
    ["balances that can be used", MISMATCH, true],
    ["a balance that is not valid", { balances: [notValid(first())] }, true],
    ["no balance", { balances: [] }, true],
    ["an account without a balance check", MISMATCH, false],
  ];
  for (const { what, line, records, edit, prepare, options, other = NO_USABLE } of NOT_DONE)
    for (const [which, { balances }, configured] of BALANCES)
      it(`${what}, with ${which}: \`unknown, not-pushed\`, and 2`, async () => {
        const setup = await setUpBalances(
          { "acc-001": { ...MISMATCH, balances, ...(records !== undefined && { records }) } },
          {
            edit: (doc) => {
              edit?.(doc);
              if (!configured) setAt(doc, "accounts[0].bank", "bank-a");
            },
          },
        );
        await prepare?.(setup);
        const ran = await runCommand(setup, { args: [], ...options?.(setup) });
        expect(ran.out).toContain(line);
        expect(balanceLines(ran)).toEqual([
          balanceOf("acc-001", NOT_PUSHED),
          balanceOf("acc-002", other),
        ]);
        expect(ran.code).toBe(2);
      });
});

// ---- Reading ----

describe("BA8 when the import data is read", () => {
  /** The calls of the import data and `createClient`, in order, while the command runs. */
  async function readsIn(setup: Setup): Promise<string[]> {
    notes.length = 0;
    const fake = fakeWith(setup);
    const ran = await runCommand(setup, {
      args: [],
      fake,
      createClient: () => {
        notes.push("createClient");
        return fake.client;
      },
    });
    expect(balanceLines(ran)).toHaveLength(2);
    return [...notes];
  }

  it("the balances and the state of each mapped account once, right before its records, and nothing after createClient", async () => {
    const setup = await setUpBalances({
      "acc-001": MISMATCH,
      "acc-002": storedWith([first()], [], "acc-002"),
    });
    expect(await readsIn(setup)).toEqual([...readsOf("acc-001", "acc-002"), "createClient"]);
  });

  it("an account without rules: only its records", async () => {
    const setup = await setUpBalances(
      { "acc-001": MISMATCH },
      { edit: (doc) => setAt(doc, "accounts[0].bank", "bank-a") },
    );
    expect(await readsIn(setup)).toEqual([
      "records acc-001",
      ...readsOf("acc-002"),
      "createClient",
    ]);
  });
});

// ---- What is compared ----

describe("BA8 a done account is compared with what was given to the run and what Actual holds cleared", () => {
  const amounts = { args: ["--show-amounts"], stdoutIsTerminal: true } as const;

  it("a booked record from before the start date counts, although it is not pushed", async () => {
    const setup = await setUpBalances({ "acc-001": storedWith([first()], [A, B1, EARLY]) });
    const ran = await runCommand(setup, amounts);
    // The record came after the balance, and nobody added it to the starting balance in Actual.
    expect(balanceLines(ran)[0]).toBe(
      balanceOf("acc-001", "unconfirmed, bank's balance of 2026-03-10, difference -30.00 kr"),
    );
  });

  it("the start date of the account counts: a balance from before it is not used", async () => {
    const setup = await setUpBalances(
      { "acc-001": storedWith([first()]) },
      { edit: (doc) => setAt(doc, "accounts[0].actual.start_date", mar(11)) },
    );
    expect(balanceLines(await runCommand(setup, amounts))[0]).toBe(balanceOf("acc-001", NO_USABLE));
  });

  it("an entry that is not cleared does not count", async () => {
    const setup = await setUpBalances({ "acc-001": storedWith([first()]) });
    const fake = fakeWith(setup, [{ ...TYPED, cleared: false }]);
    const ran = await runCommand(setup, { args: [], fake });
    expect(balanceLines(ran)).toEqual([balanceOf("acc-001", "equal"), U2]);
  });

  it("with a kept entry: the deleted one is missing in Actual", async () => {
    const setup = await setUpBalances({ "acc-001": storedWith([first()]) });
    await saveList(setup, "acc-001", "act-001", [B1.id]);
    const ran = await runCommand(setup, amounts);
    expect(ran.out[1]).toMatch(/^acc-001: done, .* kept 1, differences 0 \(deleted 1\)$/);
    expect(balanceLines(ran)[0]).toBe(
      balanceOf("acc-001", "unconfirmed, bank's balance of 2026-03-10, difference -99.00 kr"),
    );
  });

  it("with differences above 0: an entry that a rule in Actual made uncleared is missing in the cleared balance", async () => {
    const setup = await setUpBalances({ "acc-001": storedWith([first()]) });
    const fake = fakeWith(setup, [], { rule: (created) => ({ ...created, cleared: false }) });
    const ran = await runCommand(setup, { ...amounts, fake });
    expect(ran.out[1]).toMatch(/^acc-001: done, .* differences 1$/);
    expect(balanceLines(ran)[0]).toBe(
      balanceOf("acc-001", "unconfirmed, bank's balance of 2026-03-10, difference -99.00 kr"),
    );
  });

  it("after a failed save", async () => {
    const setup = await setUpBalances({ "acc-001": storedWith([first()]) });
    withRaw(setup.storePath, (db) => {
      db.exec(
        "CREATE TRIGGER fail_insert BEFORE INSERT ON pushed_lists " +
          "WHEN NEW.account_id = 'acc-001' BEGIN SELECT RAISE(ABORT, 'synthetic'); END;",
      );
    });
    const ran = await runCommand(setup, { args: [] });
    expect(ran.err).toContain(`${PREFIX}acc-001: pushed list not saved: storage`);
    expect(balanceLines(ran)).toEqual([balanceOf("acc-001", "equal"), U2]);
    expect(ran.code).toBe(2);
  });

  it("after a closeError", async () => {
    const setup = await setUpBalances({ "acc-001": storedWith([first()]) });
    const fake = fakeWith(setup, [], { fault: failAt("close", "cleanup-failed") });
    const ran = await runCommand(setup, { args: [], fake });
    expect(ran.err).toContain(CLOSE_FAILED("cleanup-failed"));
    expect(balanceLines(ran)).toEqual([balanceOf("acc-001", "equal"), U2]);
    expect(ran.code).toBe(2);
  });

  it("after a signal: acc-001 was done and is compared, acc-002 is not-pushed", async () => {
    const setup = await setUpBalances({ "acc-001": storedWith([first()]) });
    const fake = fakeWith(setup);
    const { stopped, fire } = signal();
    const held = holdCall(fake, "entries act-002", fire);
    const ran = await runCommand(setup, { args: [], fake, client: held.client, stopped });
    expect(ran.err).toContain(STOPPED);
    expect(balanceLines(ran)).toEqual([
      balanceOf("acc-001", "equal"),
      balanceOf("acc-002", NOT_PUSHED),
    ]);
    expect(ran.code).toBe(2);
  });
});

// ---- Exit codes, and what does not change ----

describe("BA11 the exit code, and what the stored balances do not change", () => {
  for (const c of FORM_CASES)
    it(`${c.what}: gives ${String(c.code)} when all else is in order; the calls, the lists, err and the other lines are those without balances; the import data is unchanged`, async () => {
      const { setup, options } = await prepareCase(c);
      const before = await importRowsOf(setup);
      const ran = await runCommand(setup, options);
      expect(balanceLines(ran)).toEqual(linesOf(c));
      expect(ran.code).toBe(c.code);
      expect(await importRowsOf(setup)).toEqual(before);

      const plain = await prepareCase({
        what: "no balances",
        balances: [],
        ...(c.typedAmount !== undefined && { typedAmount: c.typedAmount }),
        says: NO_USABLE,
        code: 0,
      });
      const reference = await runCommand(plain.setup, plain.options);
      expect(reference.code).toBe(0);
      expect(ran.fake.calls).toEqual(reference.fake.calls);
      expect(ran.err).toEqual(reference.err);
      expect(otherLines(ran)).toEqual(otherLines(reference));
      for (const s of [setup, plain.setup]) {
        expect(await savedList(s, "acc-001", "act-001")).toEqual([B1.id, A.id]);
        expect(await savedList(s, "acc-002", "act-002")).toEqual([]);
      }
    });

  it("a mismatch in the last mapped account alone gives 2 too", async () => {
    const balances = [first(700), second(700)];
    const setup = await setUpBalances({
      "acc-001": storedWith([first()]),
      "acc-002": storedWith(balances, [], "acc-002"),
    });
    const ran = await runCommand(setup, { args: [] });
    expect(balanceLines(ran)).toEqual([
      balanceOf("acc-001", "equal"),
      balanceOf("acc-002", "mismatch"),
    ]);
    expect(ran.code).toBe(2);
  });
});
