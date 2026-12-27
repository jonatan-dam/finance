// T114 push command, the balance in Actual: the synthetic examples D11 to D21 (src/push-command/SPEC.md § Synthetic
// examples; acceptance criterion BA12). The setup of D1 to D10 with a balance check for both mapped accounts: `A` and `B`
// stored for acc-001, and a balance of 990100 of 2026-03-10. D11, D12 and D14 to D16 differ only in the values of
// fixtures/push-command/balance-examples.json; the others are written out here.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failAt } from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { entry, m } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  B1,
  balanceOf,
  fakeWith,
  first,
  NOT_PUSHED,
  notValid,
  second,
  setUpBalances,
  storedWith,
  TERMINAL_MESSAGE,
  typed,
  U2,
} from "../../tests/helpers/push-balance.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  argsFor,
  PREFIX,
  rowsOf,
  runCommand,
  savedList,
  SERVER_VERSION,
  type Setup,
} from "../../tests/helpers/push-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { A, A_NOT_VALID, docOf, LEFT_OUT, NOT_READ } from "../../tests/helpers/push-stored.js";

afterEach(removeTempDirs);

type Example = {
  readonly name: string;
  readonly args: readonly string[];
  readonly second_balance?: boolean;
  /** The amounts of the cleared entries in act-001 before the push; the starting balance unless given. */
  readonly entries?: readonly number[];
  readonly lines: readonly string[];
  readonly code: 0 | 2;
};
const { examples } = readJson("fixtures/push-command/balance-examples.json") as unknown as {
  readonly examples: readonly Example[];
};

const done = (id: string, created: number): string =>
  `${id}: done, created ${String(created)}, updated 0, deleted 0, kept 0, differences 0`;
const UNMAPPED = "acc-003: not pushed, unmapped";
const IDS = [B1.id, A.id];
/** The account lines and the calls of D1. */
const D1_LINES = [SERVER_VERSION, done("acc-001", 2), done("acc-002", 0), UNMAPPED];
const D1_CALLS = [
  "open",
  "accounts",
  "entries act-001",
  `create act-001 ${IDS.join(",")}`,
  "sync",
  "entries act-001",
  "entries act-002",
  "close",
];

/** The saved lists are those of D1. */
async function expectSavedAsD1(setup: Setup): Promise<void> {
  expect(await savedList(setup, "acc-001", "act-001")).toEqual(IDS);
  expect(await savedList(setup, "acc-002", "act-002")).toEqual([]);
}

/** The setup of D14: two balances, and an expense typed in by hand. */
const setUpD14 = (): Promise<Setup> =>
  setUpBalances({ "acc-001": storedWith([first(), second()]) });

describe("BA12 the examples of a push that compares", () => {
  for (const { name, args, second_balance, entries = [1_000_000], lines, code } of examples)
    it(`${name}: calls, prints and saves as D1, then the lines about the balances; gives ${String(code)}`, async () => {
      const balances = second_balance === true ? [first(), second()] : [first()];
      const setup = await setUpBalances({ "acc-001": storedWith(balances) });
      const held = entries.map((amount, i) =>
        entry({
          actualId: `held-${String(i)}`,
          importedId: null,
          amount: m(amount),
          date: mar(1),
          cleared: true,
        }),
      );
      const fake = fakeWith(setup, [], { entries: { "act-001": held, "act-002": [] } });
      const ran = await runCommand(setup, { args, fake, stdoutIsTerminal: true });
      expect(ran.out).toEqual([...D1_LINES, ...lines]);
      expect(ran.code).toBe(code);
      expect(ran.trace).toEqual(D1_CALLS);
      await expectSavedAsD1(setup);
    });
});

describe("BA12 the other examples", () => {
  it("D13 no terminal: --show-amounts without a terminal gives 1, only its message, and no client", async () => {
    const setup = await setUpBalances({ "acc-001": storedWith([first()]) });
    const ran = await runCommand(setup, { args: ["--show-amounts"], stdoutIsTerminal: false });
    expect(ran.code).toBe(1);
    expect(ran.out).toEqual([]);
    expect(ran.err).toEqual([TERMINAL_MESSAGE]);
    expect(ran.created).toEqual([]);
  });

  it("D17 preview: D14 with --preview gives the account lines of D3 and no line about a balance; gives 0", async () => {
    const setup = await setUpD14();
    const ran = await runCommand(setup, {
      args: ["--preview"],
      fake: fakeWith(setup, [typed(-5_000)]),
      stdoutIsTerminal: true,
    });
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: planned, create 2, update 0, delete 0, kept 0",
      "acc-002: planned, create 0, update 0, delete 0, kept 0",
      UNMAPPED,
    ]);
    expect(rowsOf(setup)).toEqual([]);
  });

  it("D18 records file: D14 with --records F gives the account lines of C1 and no line about a balance; gives 0", async () => {
    const setup = await setUpD14();
    const ran = await runCommand(setup, {
      args: argsFor(setup),
      fake: fakeWith(setup, [typed(-5_000)]),
      stdoutIsTerminal: true,
    });
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([SERVER_VERSION, done("acc-001", 1), done("acc-002", 0), UNMAPPED]);
  });

  it("D19 records not read: A′ in place of A gives `unknown, not-pushed` for acc-001; gives 2", async () => {
    const setup = await setUpBalances({
      "acc-001": { ...storedWith([first()]), records: [A_NOT_VALID, docOf(B1)] },
    });
    const ran = await runCommand(setup, { args: [], stdoutIsTerminal: true });
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      LEFT_OUT("acc-001"),
      done("acc-002", 0),
      UNMAPPED,
      balanceOf("acc-001", NOT_PUSHED),
      U2,
    ]);
    expect(ran.err).toContain(NOT_READ("acc-001", "stored-invalid"));
  });

  it("D20 balance not valid: `error, stored-invalid`; the calls, the account lines and the lists are those of D1; gives 2", async () => {
    const setup = await setUpBalances({
      "acc-001": { ...storedWith([first()]), balances: [notValid(first())] },
    });
    const ran = await runCommand(setup, { args: [], stdoutIsTerminal: true });
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([...D1_LINES, balanceOf("acc-001", "error, stored-invalid"), U2]);
    expect(ran.trace).toEqual(D1_CALLS);
    await expectSavedAsD1(setup);
  });

  it("D21 stopped: open gives unreachable, and both accounts are `unknown, not-pushed`; gives 2", async () => {
    const setup = await setUpBalances({ "acc-001": storedWith([first()]) });
    const fake = fakeWith(setup, [], { fault: failAt("open", "unreachable") });
    const ran = await runCommand(setup, { args: [], fake, stdoutIsTerminal: true });
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([
      "acc-001: not done",
      "acc-002: not done",
      UNMAPPED,
      balanceOf("acc-001", NOT_PUSHED),
      balanceOf("acc-002", NOT_PUSHED),
    ]);
    expect(ran.err).toContain(`${PREFIX}run stopped at open, account -: unreachable`);
  });
});
