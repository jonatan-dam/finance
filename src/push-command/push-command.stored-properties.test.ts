// T084 push command with stored records: property tests (src/push-command/SPEC.md § Invariants, "Also with generated
// stored records"). Generated valid records per account, of which one can be made not valid or impossible to open,
// with saved lists, fake budgets, modes, delete limits and disturbances, in a marked setup. `runPush` is wrapped in a
// spy that calls the real function, so the test sees each run's outcomes. Every property counts the cases it is about
// and requires at least one of each. Deterministic: fast-check with a fixed seed.
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Fake,
  type Fault,
  fakeActual,
  isWriteOrSync,
  STARTING_BALANCE,
} from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { entry, m } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_MARKS,
  type AccountId,
  argsFor,
  holdCall,
  MARK,
  type Ran,
  rec,
  recordsDoc,
  rowsOf,
  runCommand,
  savedList,
  saveList,
  setUp,
  type Setup,
  signal,
  writeConfig,
  writeRecordsFile,
} from "../../tests/helpers/push-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { damage, docOf, importRowsOf, LEFT_OUT, store } from "../../tests/helpers/push-stored.js";
import type { ActualEntry, PushRun } from "../actual-sync/index.js";
import { runPush } from "../actual-sync/index.js";
import type { IngestRecord } from "../ingest/index.js";
import type { ImportDocument } from "../store/index.js";

vi.mock("../actual-sync/index.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../actual-sync/index.js")>();
  return { ...original, runPush: vi.fn(original.runPush) };
});

const runPushSpy = vi.mocked(runPush);

afterEach(removeTempDirs);

/** Each run opens real files and SQLite databases, so the properties get a time limit of their own. */
const SLOW = 120_000;
const SEED = 84_084;

const MAPPED: readonly AccountId[] = ["acc-001", "acc-002"];
type AnyAccount = AccountId | "acc-003";
const ACCOUNTS: readonly AnyAccount[] = [...MAPPED, "acc-003"];
/** The record ids of one account; like real ones they hold the account id, so no two accounts share one. */
const idOf = (accountId: AnyAccount, n: number): string =>
  `r${String(n)}-${accountId}-${MARK.record}`;
const idsOf = (accountId: AnyAccount): string[] => [0, 1, 2, 3, 4].map((n) => idOf(accountId, n));

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// ---- Generated scenarios ----

/** A valid stored record (src/ingest/SPEC.md § Stored records) of `accountId`. */
const recordArb = (accountId: AnyAccount): fc.Arbitrary<IngestRecord> =>
  fc
    .record({
      n: fc.integer({ min: 0, max: 4 }),
      status: fc.constantFrom("pending" as const, "booked" as const, "vanished" as const),
      amount: fc.constantFrom(-12_000, -500, 0, 2_500),
      early: fc.integer({ min: 0, max: 4 }),
    })
    .map(({ n, status, amount, early }) => {
      const id = idOf(accountId, n);
      const date = early === 0 ? "2026-02-20" : "2026-03-12";
      return {
        id,
        accountId,
        status,
        pendingKey: status === "booked" ? null : `p-${id}`,
        bookedKey: status === "booked" ? `b-${id}` : null,
        stableId: null,
        amount: m(amount),
        bookingDate: status === "booked" ? date : null,
        transactionDate: date,
        description: `${MARK.description} ${id}`,
        fields: { entry_reference: `ref-${MARK.record}` },
        rawRef: `raw-${MARK.record}`,
        lastSeen: `seen-${MARK.record}`,
        staleFlagged: false,
      };
    });

const recordsArb = (accountId: AnyAccount): fc.Arbitrary<IngestRecord[]> =>
  fc.uniqueArray(recordArb(accountId), { maxLength: 4, selector: (r) => r.id });

/** What is done to one record of an account; "damaged" cannot be opened by the store, the others are not valid. */
type Spoil = {
  readonly at: number;
  readonly how: "extra key" | "missing key" | "amount" | "date" | "other account" | "damaged";
};

const spoilArb: fc.Arbitrary<Spoil | null> = fc.option(
  fc.record({
    at: fc.nat({ max: 3 }),
    how: fc.constantFrom<Spoil["how"]>(
      "extra key",
      "missing key",
      "amount",
      "date",
      "other account",
      "damaged",
    ),
  }),
  { nil: null, freq: 2 },
);

function spoiled(record: IngestRecord, how: Spoil["how"]): ImportDocument {
  const { rawRef, ...rest } = record;
  const document = {
    "extra key": { ...record, note: MARK.record },
    "missing key": rest,
    amount: { ...record, amount: -120.5 },
    date: { ...record, transactionDate: "2026-02-30" },
    "other account": { ...record, accountId: "acc-009", rawRef },
    damaged: record,
  }[how];
  return { id: record.id, document };
}

/** An app entry in Actual for one of the account's record ids. */
const entryArb = (accountId: AccountId): fc.Arbitrary<ActualEntry> =>
  fc
    .record({
      n: fc.integer({ min: 0, max: 4 }),
      amount: fc.constantFrom(-12_000, -500, 2_500),
      cleared: fc.boolean(),
      reconciled: fc.integer({ min: 0, max: 5 }),
    })
    .map(({ n, amount, cleared, reconciled }) =>
      entry({
        actualId: `entry-${accountId}-${String(n)}`,
        importedId: idOf(accountId, n),
        amount: m(amount),
        date: "2026-03-12",
        cleared,
        reconciled: reconciled === 0,
      }),
    );
const entriesArb = (accountId: AccountId): fc.Arbitrary<ActualEntry[]> =>
  fc.uniqueArray(entryArb(accountId), { maxLength: 3, selector: (e) => e.actualId });

const savedArb = (accountId: AccountId): fc.Arbitrary<string[] | null> =>
  fc.option(fc.subarray(idsOf(accountId)), { nil: null });

type Scenario = {
  readonly records: Readonly<Record<AnyAccount, readonly IngestRecord[]>>;
  readonly spoil: Readonly<Record<AnyAccount, Spoil | null>>;
  readonly entries: Readonly<Record<AccountId, readonly ActualEntry[]>>;
  readonly saved: Readonly<Record<AccountId, readonly string[] | null>>;
  readonly preview: boolean;
  readonly maxDeletes: number;
};

const scenarioArb: fc.Arbitrary<Scenario> = fc.record({
  records: fc.record({
    "acc-001": recordsArb("acc-001"),
    "acc-002": recordsArb("acc-002"),
    "acc-003": recordsArb("acc-003"),
  }),
  spoil: fc.record({ "acc-001": spoilArb, "acc-002": spoilArb, "acc-003": spoilArb }),
  entries: fc.record({ "acc-001": entriesArb("acc-001"), "acc-002": entriesArb("acc-002") }),
  saved: fc.record({ "acc-001": savedArb("acc-001"), "acc-002": savedArb("acc-002") }),
  preview: fc.boolean(),
  maxDeletes: fc.integer({ min: 0, max: 3 }),
});

const NOT_SPOILED = { "acc-001": null, "acc-002": null, "acc-003": null } as const;

type Disturbance =
  | { readonly kind: "none" }
  | { readonly kind: "stopped-before" }
  | { readonly kind: "fail"; readonly at: number; readonly how: Fault["how"] }
  | { readonly kind: "signal"; readonly at: number };

const failArb: fc.Arbitrary<Disturbance> = fc.record({
  kind: fc.constant("fail" as const),
  at: fc.integer({ min: 0, max: 12 }),
  how: fc.constantFrom<Fault["how"]>("unreachable", "timeout", "throw", "reject"),
});
const signalArb: fc.Arbitrary<Disturbance> = fc.record({
  kind: fc.constant("signal" as const),
  at: fc.integer({ min: 0, max: 12 }),
});

// ---- Running a scenario ----

/** The mapped accounts whose stored records cannot be read. */
const leftOutOf = (s: Scenario): AccountId[] =>
  MAPPED.filter((a) => s.spoil[a] !== null && s.records[a].length > 0);

/** A marked setup with the scenario's stored records, saved lists and delete limit. */
async function prepare(s: Scenario): Promise<Setup> {
  const setup = setUp({ marked: true });
  writeConfig(setup, (doc) => {
    (doc.actual as Record<string, unknown>).max_deletes_per_account = s.maxDeletes;
  });
  for (const a of ACCOUNTS) {
    const records = s.records[a];
    const spoil = s.spoil[a];
    const at = spoil === null ? -1 : spoil.at % Math.max(records.length, 1);
    await store(
      setup,
      a,
      records.map((r, i) => (spoil !== null && i === at ? spoiled(r, spoil.how) : docOf(r))),
    );
    const target = records[at];
    if (spoil?.how === "damaged" && target !== undefined) damage(setup, a, target.id);
  }
  for (const a of MAPPED) {
    const ids = s.saved[a];
    if (ids !== null) await saveList(setup, a, setup.actualIds[a], ids);
  }
  return setup;
}

type Budget = Record<string, ActualEntry[]>;

/** The fake's server: the starting balance and the scenario's entries, by the setup's Actual account ids. */
const budgetOf = (setup: Setup, s: Scenario): Budget => ({
  [setup.actualIds["acc-001"]]: [STARTING_BALANCE, ...s.entries["acc-001"]],
  [setup.actualIds["acc-002"]]: [...s.entries["acc-002"]],
});

const fakeOf = (budget: Budget, d: Disturbance): Fake =>
  fakeActual({
    entries: budget,
    ...(d.kind === "fail" && {
      fault: (_call, index) => (index === d.at ? { how: d.how } : undefined),
    }),
  });

/** Runs the command once, with the disturbance and from the stored records unless `source` gives a file's arguments. */
async function runOnce(
  setup: Setup,
  s: Scenario,
  budget: Budget,
  d: Disturbance,
  source: readonly string[] = [],
): Promise<{ readonly ran: Ran; readonly run: PushRun | null }> {
  runPushSpy.mockClear();
  const fake = fakeOf(budget, d);
  const args = [...(s.preview ? ["--preview"] : []), ...source];
  let ran: Ran;
  if (d.kind === "signal") {
    const { stopped, fire } = signal();
    // The (at + 1)-th call of any kind waits, and the signal comes as it starts.
    const held = holdCall(fake, "", fire, d.at + 1, 200);
    ran = await runCommand(setup, { args, fake, client: held.client, stopped });
  } else {
    const stopped = d.kind === "stopped-before" ? Promise.resolve() : undefined;
    ran = await runCommand(setup, { args, fake, stopped });
  }
  const result = runPushSpy.mock.results[0];
  return { ran, run: result?.type === "return" ? await result.value : null };
}

/** The saved lists of the mapped accounts, under their configured Actual account ids. */
async function savedNow(setup: Setup): Promise<Record<string, string[]>> {
  const lists: Record<string, string[]> = {};
  for (const a of MAPPED) lists[a] = await savedList(setup, a, setup.actualIds[a]);
  return lists;
}

/** The rows of the saved lists of the accounts that `keep` accepts. */
const rowsWhere = (rows: readonly string[], keep: (accountId: string) => boolean): string[] =>
  rows.filter((row) => keep(row.split("=")[0] ?? ""));

/** The server's entries without the fake's own ids. */
const contentOf = (snapshot: Budget): string[] =>
  Object.entries(snapshot).flatMap(([account, entries]) =>
    entries.map((e) =>
      JSON.stringify([account, e.importedId, e.amount, e.date, e.cleared, e.reconciled]),
    ),
  );

/** Record ids on more than one entry. */
function repeated(snapshot: Budget): string[] {
  const ids = Object.values(snapshot)
    .flat()
    .flatMap((e) => (e.importedId === null ? [] : [e.importedId]));
  return ids.filter((id, i) => ids.indexOf(id) !== i);
}

describe("Invariants with generated stored records", () => {
  it(
    "for any scenario and disturbance: the exit code, saved lists, previews, closing and output hold; an account that cannot be read is left out; the import data is unchanged",
    async () => {
      const seen = { allLeftOut: 0, someLeftOut: 0, done: 0, planned: 0, refused: 0 };
      await fc.assert(
        fc.asyncProperty(
          scenarioArb,
          fc.oneof(
            { weight: 3, arbitrary: fc.constant<Disturbance>({ kind: "none" }) },
            { weight: 1, arbitrary: fc.constant<Disturbance>({ kind: "stopped-before" }) },
            { weight: 2, arbitrary: failArb },
            { weight: 2, arbitrary: signalArb },
          ),
          async (s, d) => {
            const setup = await prepare(s);
            const imports = await importRowsOf(setup);
            const before = rowsOf(setup);
            const { ran, run } = await runOnce(setup, s, budgetOf(setup, s), d);
            const after = rowsOf(setup);
            const lists = await savedNow(setup);

            // Resolves with 0, 1 or 2; 1 means no client and no list changed.
            expect([0, 1, 2]).toContain(ran.code);
            if (ran.code === 1) {
              expect(ran.created).toEqual([]);
              expect(after).toEqual(before);
            }
            // Open was called: close came before the command resolved, and only close after it.
            if (ran.trace.includes("open")) {
              const close = ran.trace.indexOf("close");
              expect(close).toBeGreaterThan(0);
              expect(ran.trace.slice(close).every((call) => call === "close")).toBe(true);
            }
            // A preview changes no saved list and makes no write or sync call.
            if (s.preview) {
              expect(after).toEqual(before);
              expect(ran.trace.filter(isWriteOrSync)).toEqual([]);
            }
            // The list of each done account equals its `pushed`; every other row is unchanged.
            const done = new Map(
              (run?.accounts ?? []).flatMap((a) =>
                a.status === "done" ? [[a.accountId, a.pushed] as const] : [],
              ),
            );
            for (const [accountId, pushed] of done) expect(lists[accountId]).toEqual([...pushed]);
            const untouched = (id: string): boolean => !done.has(id);
            expect(rowsWhere(after, untouched)).toEqual(rowsWhere(before, untouched));

            // An account whose records cannot be read is never pushed and never looks done.
            const leftOut = leftOutOf(s);
            for (const a of leftOut) {
              const lines = ran.out.filter((line) => line.startsWith(`${a}: `));
              expect(lines).toEqual(ran.code === 1 ? [] : [LEFT_OUT(a)]);
              for (const call of ran.trace) expect(call).not.toContain(setup.actualIds[a]);
              const own = (id: string): boolean => id === a;
              expect(rowsWhere(after, own)).toEqual(rowsWhere(before, own));
              expect(ran.code).not.toBe(0);
            }
            if (leftOut.length === MAPPED.length) expect(ran.code).toBe(1);

            // No output line holds a marker, and no command changes the import data.
            for (const line of [...ran.out, ...ran.err])
              for (const mark of ALL_MARKS) expect(line).not.toContain(mark);
            expect(await importRowsOf(setup)).toEqual(imports);

            if (leftOut.length === MAPPED.length) seen.allLeftOut += 1;
            else if (leftOut.length > 0 && ran.code === 2) seen.someLeftOut += 1;
            if (d.kind === "stopped-before") seen.refused += 1;
            if (done.size > 0) seen.done += 1;
            if (run?.accounts.some((a) => a.status === "planned") ?? false) seen.planned += 1;
            removeTempDirs();
          },
        ),
        { numRuns: 40, seed: SEED },
      );
      for (const [what, count] of Object.entries(seen)) expect(count, what).toBeGreaterThan(0);
    },
    SLOW,
  );

  it(
    "the two sources agree: the same valid records, stored or in a records file, give the same client calls, saved lists, exit code and out, apart from the lines about the balances",
    async () => {
      const seen = { withRecords: 0, writes: 0, previews: 0, failures: 0 };
      await fc.assert(
        fc.asyncProperty(
          scenarioArb.map((s) => ({ ...s, spoil: NOT_SPOILED })),
          fc.oneof(fc.constant<Disturbance>({ kind: "none" }), failArb),
          async (s, d) => {
            const stored = await prepare(s);
            const fromStore = await runOnce(stored, s, budgetOf(stored, s), d);

            const filed = await prepare({
              ...s,
              records: { "acc-001": [], "acc-002": [], "acc-003": [] },
            });
            // The seven keys of a records file, and another order than the store's.
            const records = MAPPED.flatMap((a) => s.records[a])
              .sort((a, b) => byCodeUnit(b.id, a.id))
              .map(({ id, accountId, status, amount, bookingDate, transactionDate, description }) =>
                rec({ id, accountId, status, amount, bookingDate, transactionDate, description }),
              );
            writeRecordsFile(filed, recordsDoc(records));
            const fromFile = await runOnce(filed, s, budgetOf(filed, s), d, argsFor(filed));

            expect(fromStore.ran.fake.calls).toEqual(fromFile.ran.fake.calls);
            // Only a push of stored records has lines about the balances (T114). The config has no `balance_check`, so
            // none of them is `mismatch` or `error`, and the exit code is the same too.
            const isBalance = (line: string): boolean => line.startsWith("balance of ");
            expect(fromStore.ran.out.filter((line) => !isBalance(line))).toEqual(fromFile.ran.out);
            expect(fromFile.ran.out.filter(isBalance)).toEqual([]);
            expect(await savedNow(stored)).toEqual(await savedNow(filed));
            expect(fromStore.ran.code).toBe(fromFile.ran.code);

            if (records.length > 0) seen.withRecords += 1;
            if (fromStore.ran.trace.some(isWriteOrSync)) seen.writes += 1;
            if (s.preview) seen.previews += 1;
            if (fromStore.ran.code === 2) seen.failures += 1;
            removeTempDirs();
          },
        ),
        { numRuns: 25, seed: SEED },
      );
      for (const [what, count] of Object.entries(seen)) expect(count, what).toBeGreaterThan(0);
    },
    SLOW,
  );

  it(
    "interrupted at any one call and run again: the fake's entries are those after one undisturbed command, and no record id is on a new second entry",
    async () => {
      const seen = { fail: 0, signal: 0, leftOut: 0, changed: 0 };
      await fc.assert(
        fc.asyncProperty(
          scenarioArb.map((s) => ({ ...s, preview: false })),
          fc.oneof(failArb, signalArb),
          async (s, d) => {
            const reference = await prepare(s);
            const start = budgetOf(reference, s);
            const once = await runOnce(reference, s, start, { kind: "none" });
            const expected = once.ran.fake.snapshot();

            // Both setups are marked the same way, so their Actual account ids are equal.
            const setup = await prepare(s);
            const first = await runOnce(setup, s, start, d);
            const again = await runOnce(setup, s, first.ran.fake.snapshot(), { kind: "none" });
            const after = again.ran.fake.snapshot();
            expect(contentOf(after)).toEqual(contentOf(expected));
            const before = repeated(start);
            expect(repeated(after).filter((id) => !before.includes(id))).toEqual([]);

            if (d.kind === "fail" && first.ran.code === 2) seen.fail += 1;
            if (d.kind === "signal" && first.ran.code === 2) seen.signal += 1;
            if (leftOutOf(s).length === 1) seen.leftOut += 1;
            if (once.ran.trace.some(isWriteOrSync)) seen.changed += 1;
            removeTempDirs();
          },
        ),
        { numRuns: 25, seed: SEED },
      );
      for (const [what, count] of Object.entries(seen)) expect(count, what).toBeGreaterThan(0);
    },
    SLOW,
  );
});
