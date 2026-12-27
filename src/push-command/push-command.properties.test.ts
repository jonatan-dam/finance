// T061 push command: property tests (src/push-command/SPEC.md § Invariants). Generated records files, saved
// lists, fake budgets, modes, delete limits and disturbances (a failing client call, a stop signal during a
// call, or a refusal before the client), run with the fake client of src/actual-sync's Connection tests in
// a marked setup. `runPush` is wrapped in a spy that calls the real function, so the test sees each run's
// outcomes. Deterministic: fast-check with a fixed seed.
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  holdCall,
  MARK,
  putSecret,
  type Ran,
  type RecordJson,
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
import type { ActualEntry, PushRun } from "../actual-sync/index.js";
import { runPush } from "../actual-sync/index.js";

vi.mock("../actual-sync/index.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../actual-sync/index.js")>();
  return { ...original, runPush: vi.fn(original.runPush) };
});

const runPushSpy = vi.mocked(runPush);

beforeEach(() => {
  runPushSpy.mockClear();
});
afterEach(removeTempDirs);

/** Each run opens real files and SQLite databases; the properties get an explicit time limit (as in T059). */
const SLOW = 120_000;
const SEED = 61_061;

const MAPPED: readonly AccountId[] = ["acc-001", "acc-002"];
const ID_POOL = ["r1", "r2", "r3", "r4", "r5"].map((id) => `${id}-${MARK.record}`);

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// ---- Generated scenarios ----

const recordArb: fc.Arbitrary<RecordJson> = fc
  .record({
    id: fc.constantFrom(...ID_POOL),
    accountId: fc.constantFrom("acc-001", "acc-002", "acc-002", "acc-001", "acc-003"),
    status: fc.constantFrom("pending", "booked", "booked", "vanished"),
    amount: fc.constantFrom(-12_000, -500, 2_500),
    early: fc.boolean(),
    noBookingDate: fc.integer({ min: 0, max: 9 }),
  })
  .map(({ id, accountId, status, amount, early, noBookingDate }) =>
    rec({
      id,
      accountId,
      status,
      amount,
      transactionDate: early ? "2026-02-20" : "2026-03-10",
      bookingDate: status === "booked" && noBookingDate > 0 ? "2026-03-12" : null,
      description: `${MARK.description} ${id}`,
    }),
  );

/** An app entry in Actual for one of the pool's ids. */
const entryArb = (prefix: string): fc.Arbitrary<ActualEntry> =>
  fc
    .record({
      n: fc.integer({ min: 0, max: 4 }),
      amount: fc.constantFrom(-12_000, -500, 2_500),
      cleared: fc.boolean(),
      reconciled: fc.integer({ min: 0, max: 5 }),
      split: fc.integer({ min: 0, max: 7 }),
    })
    .map(({ n, amount, cleared, reconciled, split }) =>
      entry({
        actualId: `${prefix}-${String(n)}`,
        importedId: ID_POOL[n] ?? null,
        amount: m(amount),
        date: cleared ? "2026-03-12" : "2026-03-10",
        cleared,
        reconciled: reconciled === 0,
        split: split === 0,
      }),
    );

const sortedIds = fc.subarray(ID_POOL).map((ids) => [...ids].sort(byCodeUnit));

type Disturbance =
  | { readonly kind: "none" }
  | { readonly kind: "fail"; readonly at: number; readonly how: Fault["how"] }
  | { readonly kind: "signal"; readonly at: number };

type Refusal = "stopped-before" | "not-synthetic" | "missing-secret" | "bad-arguments";

type Scenario = {
  readonly records: readonly RecordJson[];
  readonly entries: Readonly<Record<AccountId, readonly ActualEntry[]>>;
  readonly saved: Readonly<Record<AccountId, readonly string[] | null>>;
  readonly preview: boolean;
  readonly maxDeletes: number;
  readonly password: boolean;
  readonly closedAccount: boolean;
};

const scenarioArb: fc.Arbitrary<Scenario> = fc.record({
  records: fc.array(recordArb, { maxLength: 7 }),
  entries: fc.record({
    "acc-001": fc.uniqueArray(entryArb("e1"), { maxLength: 4, selector: (e) => e.actualId }),
    "acc-002": fc.uniqueArray(entryArb("e2"), { maxLength: 4, selector: (e) => e.actualId }),
  }),
  saved: fc.record({
    "acc-001": fc.option(sortedIds, { nil: null }),
    "acc-002": fc.option(sortedIds, { nil: null }),
  }),
  preview: fc.boolean(),
  maxDeletes: fc.integer({ min: 0, max: 3 }),
  password: fc.boolean(),
  closedAccount: fc.integer({ min: 0, max: 9 }).map((n) => n === 0),
});

const disturbanceArb: fc.Arbitrary<Disturbance> = fc.oneof(
  fc.constant({ kind: "none" as const }),
  fc.record({
    kind: fc.constant("fail" as const),
    at: fc.integer({ min: 0, max: 14 }),
    how: fc.constantFrom<Fault["how"]>("unreachable", "timeout", "throw", "reject", "failed"),
  }),
  fc.record({ kind: fc.constant("signal" as const), at: fc.integer({ min: 0, max: 14 }) }),
);

// ---- Running a scenario ----

/** A marked setup holding the scenario's records, saved lists and config. */
async function prepare(s: Scenario): Promise<Setup> {
  const setup = setUp({ marked: true });
  writeConfig(setup, (doc) => {
    const actual = doc.actual as Record<string, unknown>;
    actual.max_deletes_per_account = s.maxDeletes;
    if (s.password) actual.encryption_password_ref = "secret:actual-password";
  });
  if (s.password) putSecret(setup, "actual-password", `${setup.secrets.password}\n`);
  writeRecordsFile(setup, recordsDoc(s.records));
  for (const a of MAPPED) {
    const ids = s.saved[a];
    if (ids !== null) await saveList(setup, a, setup.actualIds[a], ids);
  }
  return setup;
}

/** The fake's server: the starting balance and the scenario's entries, keyed by the setup's Actual ids. */
function budgetOf(setup: Setup, s: Scenario): Record<string, ActualEntry[]> {
  return {
    [setup.actualIds["acc-001"]]: [STARTING_BALANCE, ...s.entries["acc-001"]],
    [setup.actualIds["acc-002"]]: [...s.entries["acc-002"]],
  };
}

const fakeOf = (
  setup: Setup,
  s: Scenario,
  budget: Record<string, ActualEntry[]>,
  fault?: Fault & { at: number },
): Fake =>
  fakeActual({
    entries: budget,
    closed: s.closedAccount ? [setup.actualIds["acc-002"]] : [],
    ...(fault === undefined
      ? {}
      : { fault: (_call, index) => (index === fault.at ? { how: fault.how } : undefined) }),
  });

const argsOf = (setup: Setup, s: Scenario): string[] =>
  s.preview ? ["--preview", "--records", setup.recordsPath] : ["--records", setup.recordsPath];

/** Runs the command once, with the disturbance; returns the run and the PushRun of runPush, if any. */
async function runOnce(
  setup: Setup,
  s: Scenario,
  budget: Record<string, ActualEntry[]>,
  d: Disturbance,
): Promise<{ readonly ran: Ran; readonly run: PushRun | null }> {
  runPushSpy.mockClear();
  let ran: Ran;
  if (d.kind === "signal") {
    const fake = fakeOf(setup, s, budget);
    const { stopped, fire } = signal();
    // The (at + 1)-th call of any kind waits, and the signal comes as it starts.
    const held = holdCall(fake, "", fire, d.at + 1, 200);
    ran = await runCommand(setup, { fake, client: held.client, stopped, args: argsOf(setup, s) });
  } else {
    const fake = fakeOf(setup, s, budget, d.kind === "fail" ? { how: d.how, at: d.at } : undefined);
    ran = await runCommand(setup, { fake, args: argsOf(setup, s) });
  }
  const result = runPushSpy.mock.results[0];
  const run = result?.type === "return" ? await result.value : null;
  return { ran, run };
}

/** The server's entries without the fake's own ids, in a stable order. */
function contentOf(snapshot: Record<string, ActualEntry[]>): string[] {
  return Object.entries(snapshot).flatMap(([account, es]) =>
    es.map(
      (e) =>
        `${account}:${JSON.stringify([e.importedId, e.amount, e.date, e.cleared, e.reconciled, e.split, e.transfer])}`,
    ),
  );
}

/** Record ids on more than one entry. */
function repeated(snapshot: Record<string, ActualEntry[]>): string[] {
  const seen = new Map<string, number>();
  for (const es of Object.values(snapshot))
    for (const e of es)
      if (e.importedId !== null) seen.set(e.importedId, (seen.get(e.importedId) ?? 0) + 1);
  return [...seen]
    .filter(([, n]) => n > 1)
    .map(([id]) => id)
    .sort(byCodeUnit);
}

function expectInvariants(
  setup: Setup,
  s: Scenario,
  ran: Ran,
  run: PushRun | null,
  rowsBefore: string[],
  rowsAfter: string[],
  saved: Readonly<Record<string, string[]>>,
): void {
  // Resolves with 0, 1 or 2.
  expect([0, 1, 2]).toContain(ran.code);
  // Exit code 1: no client and no list changed.
  if (ran.code === 1) {
    expect(ran.created).toEqual([]);
    expect(rowsAfter).toEqual(rowsBefore);
  }
  // Open was called: close came before the command resolved, and only close after it.
  if (ran.trace.includes("open")) {
    const first = ran.trace.indexOf("close");
    expect(first).toBeGreaterThan(0);
    expect(ran.trace.slice(first).every((t) => t === "close")).toBe(true);
  }
  // A preview changes no saved list and makes no write or sync call.
  if (s.preview) {
    expect(rowsAfter).toEqual(rowsBefore);
    expect(ran.trace.filter(isWriteOrSync)).toEqual([]);
  }
  // Push: each done account's list equals its pushed; every other row is unchanged.
  if (!s.preview && run !== null) {
    const done = new Map(
      run.accounts.flatMap((a) => (a.status === "done" ? [[a.accountId, a.pushed] as const] : [])),
    );
    for (const [accountId, pushed] of done) expect(saved[accountId]).toEqual([...pushed]);
    const untouched = (rows: string[]) => rows.filter((r) => !done.has(r.split("=")[0] ?? ""));
    expect(untouched(rowsAfter)).toEqual(untouched(rowsBefore));
  }
  // No output line holds a marker.
  for (const line of [...ran.out, ...ran.err])
    for (const mark of ALL_MARKS) expect(line).not.toContain(mark);
}

/** The saved lists after a run, under the configured Actual account ids. */
async function savedNow(setup: Setup): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const a of MAPPED) out[a] = await savedList(setup, a, setup.actualIds[a]);
  return out;
}

const rowsNow = (setup: Setup): string[] => {
  try {
    return rowsOf(setup);
  } catch {
    return [];
  }
};

describe("Invariants: exit codes, saved lists, previews, closing and output", () => {
  it(
    "for any scenario and disturbance: 0, 1 or 2; 1 changes nothing; done lists equal pushed; previews change nothing; close after open; no marker",
    async () => {
      await fc.assert(
        fc.asyncProperty(scenarioArb, disturbanceArb, async (s, d) => {
          const setup = await prepare(s);
          const before = rowsNow(setup);
          const { ran, run } = await runOnce(setup, s, budgetOf(setup, s), d);
          const after = rowsNow(setup);
          expectInvariants(setup, s, ran, run, before, after, await savedNow(setup));
          removeTempDirs();
        }),
        { numRuns: 40, seed: SEED },
      );
    },
    SLOW,
  );

  it(
    "a refusal gives 1: no client, no list changed, no marker",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          scenarioArb,
          fc.constantFrom<Refusal>(
            "stopped-before",
            "not-synthetic",
            "missing-secret",
            "bad-arguments",
          ),
          async (s, refusal) => {
            const setup = await prepare(s);
            const before = rowsNow(setup);
            if (refusal === "not-synthetic")
              writeRecordsFile(setup, { _synthetic: false, records: [] });
            if (refusal === "missing-secret") putSecret(setup, "actual-key", "");
            const ran = await runCommand(setup, {
              fake: fakeOf(setup, s, budgetOf(setup, s)),
              stopped: refusal === "stopped-before" ? Promise.resolve() : undefined,
              args:
                refusal === "bad-arguments"
                  ? [`--${MARK.arg}`, setup.recordsPath]
                  : argsOf(setup, s),
            });
            expect(ran.code).toBe(1);
            expectInvariants(setup, s, ran, null, before, rowsNow(setup), {});
            removeTempDirs();
          },
        ),
        { numRuns: 20, seed: SEED },
      );
    },
    SLOW,
  );
});

describe("Invariant: an interrupted command, run again, ends as one undisturbed command", () => {
  it(
    "the fake's entries equal those after one undisturbed command (apart from actualId), and no record id is on a new second entry",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          scenarioArb.map((s) => ({ ...s, preview: false })),
          fc.oneof(
            fc.record({
              kind: fc.constant("fail" as const),
              at: fc.integer({ min: 0, max: 14 }),
              how: fc.constantFrom<Fault["how"]>("unreachable", "timeout", "throw", "reject"),
            }),
            fc.record({
              kind: fc.constant("signal" as const),
              at: fc.integer({ min: 0, max: 14 }),
            }),
          ),
          async (s, d) => {
            // The undisturbed reference.
            const reference = await prepare(s);
            const once = await runOnce(reference, s, budgetOf(reference, s), { kind: "none" });
            const expected = once.ran.fake.snapshot();

            // Disturbed, then again without a disturbance, on the same store and budget.
            const setup = await prepare(s);
            const start = budgetOf(setup, s);
            const first = await runOnce(setup, s, start, d);
            const again = await runOnce(setup, s, first.ran.fake.snapshot(), { kind: "none" });
            const after = again.ran.fake.snapshot();

            // Both setups are marked the same way, so their Actual account ids are equal.
            expect(contentOf(after)).toEqual(contentOf(expected));
            const before = repeated(start);
            expect(repeated(after).filter((id) => !before.includes(id))).toEqual([]);
            removeTempDirs();
          },
        ),
        { numRuns: 25, seed: SEED },
      );
    },
    SLOW,
  );
});
