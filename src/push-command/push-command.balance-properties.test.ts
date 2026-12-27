// T114 push command, the balance in Actual: property test (src/push-command/SPEC.md § Invariants, "For the command with
// generated stored balances, valid and not valid"). Each scenario runs twice from the same start: with its stored
// balances and without any. The property counts the cases it is about and requires at least one of each. Deterministic:
// fast-check with a fixed seed. An interrupted command that runs again is in push-command.stored-properties.test.ts: that
// the calls and the saved lists do not depend on the balances is checked here.
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Fault, isWriteOrSync } from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { booked, bookedRecord, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  balanceLines,
  CLEARED,
  fakeWith,
  hasOutForm,
  otherLines,
  setUpBalances,
  typed,
  withoutAmounts,
} from "../../tests/helpers/push-balance.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccountId,
  ALL_MARKS,
  argsFor,
  MARK,
  type Ran,
  rowsOf,
  runCommand,
  savedList,
  type Setup,
} from "../../tests/helpers/push-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docOf, importRowsOf, notARecord } from "../../tests/helpers/push-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bal,
  rawRef,
  stateOf,
  storedBalance,
  type StoredAccount,
} from "../../tests/helpers/reconcile.js";
import { type PushRun, runPush } from "../actual-sync/index.js";

vi.mock("../actual-sync/index.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../actual-sync/index.js")>();
  return { ...original, runPush: vi.fn(original.runPush) };
});
const runPushSpy = vi.mocked(runPush);

afterEach(removeTempDirs);

/** Each run opens real files and SQLite databases, so the property gets a time limit of its own. */
const SLOW = 120_000;
const MAPPED: readonly AccountId[] = ["acc-001", "acc-002"];

// ---- Generated scenarios ----

/** What the account's Actual account holds cleared when only the starting balance and record 1 are in it. */
const HELD: Readonly<Record<AccountId, number>> = { "acc-001": CLEARED, "acc-002": -9_900 };

type Spoil = "none" | "extra key" | "wrong account" | "number twice";

/** The balances of one account: at most four, near what Actual holds or far from it, and sometimes one not valid. */
const balancesArb = (accountId: AccountId): fc.Arbitrary<StoredAccount["balances"]> =>
  fc
    .record({
      offsets: fc.array(
        fc.oneof(
          { weight: 4, arbitrary: fc.constant(0) },
          { weight: 2, arbitrary: fc.integer({ min: -20_000, max: 20_000 }) },
          // The lowest amount there is, so that the difference can leave the safe range.
          { weight: 1, arbitrary: fc.constant(null) },
        ),
        { maxLength: 4 },
      ),
      spoil: fc.oneof(
        { weight: 6, arbitrary: fc.constant<Spoil>("none") },
        {
          weight: 1,
          arbitrary: fc.constantFrom<Spoil>("extra key", "wrong account", "number twice"),
        },
      ),
    })
    .map(({ offsets, spoil }) =>
      offsets.map((offset, i) => {
        const amount = offset === null ? -Number.MAX_SAFE_INTEGER : HELD[accountId] + offset;
        const number = spoil === "number twice" ? 1 : i + 1;
        const stored = storedBalance(accountId, bal(number, amount, { day: mar(10 + i) }));
        if (i > 0 || spoil === "none" || spoil === "number twice") return stored;
        const change = spoil === "extra key" ? { note: MARK.record } : { accountId: MARK.record };
        return { day: stored.day, document: { ...(stored.document as object), ...change } };
      }),
    );

type RecordsKind = "one" | "two" | "not valid";

function recordsOf(accountId: AccountId, kind: RecordsKind): StoredAccount["records"] {
  const record = (number: number, amount: number) => {
    const made = bookedRecord(
      booked(mar(6), amount, `${MARK.description} ${String(number)}`, {
        accountId,
        rawRef: rawRef(accountId, number),
        fields: { entry_reference: `ref-${MARK.record}`, amount: String(amount) },
      }),
    );
    return docOf({ ...made, id: `r${String(number)}-${accountId}-${MARK.record}` });
  };
  const one = record(1, -9_900);
  if (kind === "one") return [one];
  return kind === "two" ? [one, record(2, -700)] : [one, notARecord(MARK.record)];
}

type Account = { readonly balances: StoredAccount["balances"]; readonly records: RecordsKind };
const accountArb = (accountId: AccountId): fc.Arbitrary<Account> =>
  fc.record({
    balances: balancesArb(accountId),
    records: fc.oneof(
      { weight: 5, arbitrary: fc.constantFrom<RecordsKind>("one", "two") },
      { weight: 1, arbitrary: fc.constant<RecordsKind>("not valid") },
    ),
  });

type Scenario = {
  readonly accounts: Readonly<Record<AccountId, Account>>;
  /** Whether acc-001 has a balance check. */
  readonly configured: boolean;
  /** An entry typed into acc-001's Actual account. */
  readonly typedAmount: number;
  readonly mode: "push" | "preview" | "file";
  readonly showAmounts: boolean;
  /** The call that fails, counted from 0, or null. */
  readonly fail: { readonly at: number; readonly how: Fault["how"] } | null;
};
const scenarioArb: fc.Arbitrary<Scenario> = fc.record({
  accounts: fc.record({ "acc-001": accountArb("acc-001"), "acc-002": accountArb("acc-002") }),
  configured: fc.integer({ min: 0, max: 5 }).map((n) => n > 0),
  typedAmount: fc.constantFrom(0, 0, 0, -5_000),
  mode: fc.oneof(
    { weight: 6, arbitrary: fc.constant<Scenario["mode"]>("push") },
    { weight: 1, arbitrary: fc.constantFrom<Scenario["mode"]>("preview", "file") },
  ),
  showAmounts: fc.boolean(),
  fail: fc.option(
    fc.record({
      at: fc.integer({ min: 0, max: 10 }),
      how: fc.constantFrom<Fault["how"]>("unreachable", "timeout", "throw", "reject"),
    }),
    { nil: null, freq: 1 },
  ),
});

// ---- Running a scenario ----

type Result = {
  readonly setup: Setup;
  readonly ran: Ran;
  readonly run: PushRun | null;
  readonly lists: Readonly<Record<string, readonly string[]>>;
};

/** Runs the scenario from its start, with its balances or without any. The import data stays the same. */
async function runScenario(s: Scenario, withBalances: boolean): Promise<Result> {
  const stored = (id: AccountId): StoredAccount => ({
    balances: withBalances ? s.accounts[id].balances : [],
    state: stateOf(mar(13)),
    records: recordsOf(id, s.accounts[id].records),
  });
  const setup = await setUpBalances(
    { "acc-001": stored("acc-001"), "acc-002": stored("acc-002") },
    {
      marked: true,
      edit: (doc) => {
        if (!s.configured) setAt(doc, "accounts[0].bank", "bank-a");
      },
    },
  );
  const before = await importRowsOf(setup);
  const { fail } = s;
  const fake = fakeWith(setup, [typed(s.typedAmount)], {
    fault: (_call, i) => (fail !== null && i === fail.at ? { how: fail.how } : undefined),
  });
  runPushSpy.mockClear();
  const ran = await runCommand(setup, {
    args: [
      ...(s.mode === "preview" ? ["--preview"] : []),
      ...(s.mode === "file" ? argsFor(setup) : []),
      ...(s.showAmounts ? ["--show-amounts"] : []),
    ],
    fake,
    stdoutIsTerminal: true,
  });
  expect(await importRowsOf(setup)).toEqual(before);
  const result = runPushSpy.mock.results[0];
  const run = result?.type === "return" ? await result.value : null;
  const lists: Record<string, string[]> = {};
  for (const id of MAPPED) lists[id] = await savedList(setup, id, setup.actualIds[id]);
  return { setup, ran, run, lists };
}

describe("Invariants with generated stored balances", () => {
  it(
    "one line for each mapped account of a push and none else; no comparison of an account that is not done; 0 means no mismatch and no error; the balances change nothing else",
    async () => {
      const seen = new Map<string, number>(
        [
          ...["equal", "mismatch", "unconfirmed", "error, stored-invalid"],
          ...["error, amount-out-of-range", "unknown, not-pushed", "unknown, not-configured"],
          ...["unknown, no-usable-balance", "code 0", "code 1", "code 2", "preview", "file"],
          ...["push", "2 only for a balance"],
        ].map((what) => [what, 0]),
      );
      const note = (what: string): void => {
        seen.set(what, (seen.get(what) ?? 0) + 1);
      };
      await fc.assert(
        fc.asyncProperty(scenarioArb, async (s) => {
          const { setup, ran, run, lists } = await runScenario(s, true);
          const lines = balanceLines(ran);
          const says = lines.map((line) => withoutAmounts(line).split(": ")[1] ?? "");
          const done = new Map(
            (run?.accounts ?? []).flatMap((a) =>
              a.status === "done" ? [[a.accountId, a.pushed] as const] : [],
            ),
          );

          // Exactly one line for each mapped account, in config order, when a push prints account lines.
          const expected = s.mode === "push" && ran.out.length > 0 ? MAPPED : [];
          expect(lines.map((line) => line.replace(/^balance of ([^:]*): .*$/, "$1"))).toEqual(
            expected,
          );
          for (const [i, id] of expected.entries())
            expect(says[i] === "unknown, not-pushed", id).toBe(!done.has(id));

          // 0 means that no line says mismatch or error.
          const attention = says.some((text) => /^(mismatch|error)/.test(text));
          if (attention) expect(ran.code).toBe(2);

          // The invariants of every command.
          expect([0, 1, 2]).toContain(ran.code);
          if (ran.code === 1) {
            expect(ran.created).toEqual([]);
            expect(rowsOf(setup)).toEqual([]);
          }
          if (ran.trace.includes("open")) {
            const close = ran.trace.indexOf("close");
            expect(close).toBeGreaterThan(0);
            expect(ran.trace.slice(close).every((call) => call === "close")).toBe(true);
          }
          if (s.mode === "preview") {
            expect(rowsOf(setup)).toEqual([]);
            expect(ran.trace.filter(isWriteOrSync)).toEqual([]);
          }
          for (const id of MAPPED) expect(lists[id]).toEqual([...(done.get(id) ?? [])]);
          for (const line of [...ran.out, ...ran.err])
            for (const mark of ALL_MARKS) expect(line).not.toContain(mark);
          for (const line of ran.out)
            expect(hasOutForm(s.showAmounts ? withoutAmounts(line) : line), line).toBe(true);

          // Without any stored balance everything else is the same.
          const without = await runScenario(s, false);
          expect(ran.fake.calls).toEqual(without.ran.fake.calls);
          expect(ran.err).toEqual(without.ran.err);
          expect(otherLines(ran)).toEqual(otherLines(without.ran));
          expect(lists).toEqual(without.lists);
          expect(ran.code).toBe(attention ? 2 : without.ran.code);

          for (const text of [...says, `code ${String(ran.code)}`, s.mode]) note(text);
          if (attention && without.ran.code === 0) note("2 only for a balance");
          removeTempDirs();
        }),
        { numRuns: 60, seed: 114_114 },
      );
      for (const [what, count] of seen) expect(count, what).toBeGreaterThan(0);
    },
    SLOW,
  );
});
