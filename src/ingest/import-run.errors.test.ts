// T069 ingest: stored states that are not valid, store errors, and what no outcome or message may hold
// (src/ingest/SPEC.md § Order of a run; acceptance criteria F20 and F22). A real store in a temporary
// directory with some calls made to fail. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC_2,
  type Answer,
  answer,
  bankOf,
  both,
  commitElsewhere,
  DAY,
  errorOf,
  FETCHED,
  firstRun,
  inputOf,
  NEXT,
  outcomeOf,
  routeOf,
  runAt,
  skipped,
  stateOf,
  storeError,
  withCommits,
} from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bothFailed,
  failed,
  fakePages,
  INGEST,
  PROFILE,
  SAVED,
  SHARED_STATE,
  stateWith,
  storeWith,
} from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC, booked, bookedRecord } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { consentWith, lastAt, winter } from "../../tests/helpers/schedule.js";
import type { ImportRepository } from "../store/index.js";
import {
  type AccountOutcome,
  type BankRoute,
  createEnableBankingRoute,
  type ImportDeps,
  runImport,
} from "./index.js";

installGuards();

const AFTERNOON = winter(DAY, "16:00");
/** `acc-002`, handled after the account at fault, is fetched as usual. */
const SECOND = outcomeOf(FETCHED, { accountId: ACC_2, imported: both(1) });
const LEFT = {
  day: DAY,
  transactions: fakePages([], { from: "2025-12-10", to: DAY }),
  balances: "120000",
};

/** `imports` whose `state` of `acc-001` fails once `broken()` is true. */
const withState = (
  imports: ImportRepository,
  broken: () => boolean,
  fail: () => ReturnType<ImportRepository["state"]>,
): ImportRepository => ({
  ...imports,
  state: (id) => (id === ACC && broken() ? fail() : imports.state(id)),
});

const STORE_FAILURES = [
  ["the error storage", () => storeError("storage")],
  ["a rejection", () => Promise.reject(new Error("synthetic"))],
  [
    "a throw",
    () => {
      throw new Error("synthetic");
    },
  ],
] as const;

describe("F20 a stored state that cannot be used gives error and no request", () => {
  it.each([
    ["an extra key", { ...SHARED_STATE, note: "synthetic" }],
    ["a saved null", null],
    ["attempts as a text", stateWith({ attempts: "1" as unknown as number })],
    ["pausedUntil without milliseconds", stateWith({ pausedUntil: "2026-03-10T10:00:00Z" })],
    ["a pointer without its response", stateWith({ raws: [] })],
  ])(
    "%s: stored-invalid, retried null, nothing overwritten; the next account goes on",
    async (_, state) => {
      const { imports } = (await freshStore()).store;
      okOf(await imports.commit(ACC, 0, { state }));
      const { route, accounts, parsed } = routeOf();
      const hooked = withCommits(imports, ACC, (_n, real) => real());
      const outcomes = await runAt(hooked.imports, AFTERNOON, [bankOf(route, [ACC, ACC_2])]);
      expect(outcomes).toStrictEqual([outcomeOf(errorOf("stored-invalid")), SECOND]);
      expect(accounts()).toEqual([ACC_2]);
      expect(parsed().every(([, accountId]) => accountId === ACC_2)).toBe(true);
      expect(hooked.seen).toEqual([]);
      expect(okOf(await imports.state(ACC))).toStrictEqual({ revision: 1, state });
    },
  );

  it("also without consent, and an expiredConsent in it does not count for the bank", async () => {
    const { imports } = (await freshStore()).store;
    const state = { ...lastAt(DAY, "06:00"), expiredConsent: "c1", note: "synthetic" };
    okOf(await imports.commit(ACC, 0, { state }));
    const { route } = routeOf();
    const error = outcomeOf(errorOf("stored-invalid"));
    const none = bankOf(route, [ACC], { consent: null });
    expect(await runAt(imports, AFTERNOON, [none])).toStrictEqual([error]);
    const two = bankOf(route, [ACC_2, ACC]);
    expect(await runAt(imports, AFTERNOON, [two])).toStrictEqual([SECOND, error]);
  });

  it("an importedTo that fetchWindow refuses: stored-invalid, and no attempt is saved", async () => {
    const { imports } = (await freshStore()).store;
    const state = lastAt(DAY, "06:00", 1, { importedTo: "0000-01-05" });
    await commitElsewhere(imports, state);
    const { route, accounts } = routeOf();
    const outcomes = await runAt(imports, AFTERNOON, [bankOf(route, [ACC, ACC_2])]);
    expect(outcomes).toStrictEqual([outcomeOf(errorOf("stored-invalid")), SECOND]);
    expect(accounts()).toEqual([ACC_2]);
    expect(await stateOf(imports)).toStrictEqual(state);
  });
});

describe("F20 a store error gives error, storage and no request", () => {
  it.each(STORE_FAILURES)("the state cannot be read: %s", async (_, fail) => {
    const { imports } = (await freshStore()).store;
    const { route, accounts } = routeOf();
    const broken = withState(imports, () => true, fail);
    const outcomes = await runAt(broken, AFTERNOON, [bankOf(route, [ACC, ACC_2])]);
    expect(outcomes).toStrictEqual([outcomeOf(errorOf("storage")), SECOND]);
    expect(accounts()).toEqual([ACC_2]);
  });

  it.each([
    [
      "storage",
      (imports: ImportRepository) =>
        withState(
          imports,
          () => true,
          () => storeError("storage"),
        ),
    ],
    ["stored-invalid", null],
  ] as const)(
    "step 2: the state read after the import gives %s; retried is kept",
    async (code, unread) => {
      const { imports } = await storeWith({ state: SHARED_STATE, raws: { 1: LEFT } });
      let done = false;
      const hooked = withCommits(imports, ACC, async (_, real) => {
        const result = await real();
        if (code === "stored-invalid")
          await commitElsewhere(imports, { note: "synthetic" } as Parameters<
            typeof commitElsewhere
          >[1]);
        done = true;
        return result;
      });
      const repository: ImportRepository = {
        ...hooked.imports,
        state: (id) => (done && unread !== null ? unread(imports) : imports).state(id),
      };
      const { route, accounts } = routeOf();
      const outcomes = await runAt(repository, AFTERNOON, [bankOf(route, [ACC, ACC_2])]);
      expect(outcomes).toStrictEqual([outcomeOf(errorOf(code), { retried: both(0) }), SECOND]);
      expect(accounts()).toEqual([ACC_2]);
    },
  );

  it.each(STORE_FAILURES)(
    "step 3: the commit that deletes fails: %s; retried is kept",
    async (_, fail) => {
      const old = "2026-01-10";
      const state = stateWith({
        raws: [{ number: 1, day: old }],
        lastAttempt: { at: { day: old, time: "06:00" }, countThatDay: 1 },
      });
      const raw = { ...LEFT, day: old };
      const { path, imports } = await storeWith({ state, raws: { 1: raw } });
      const hooked = withCommits(imports, ACC, (_n, real, changes) =>
        (changes.deleteRaws ?? []).length > 0 ? fail() : real(),
      );
      const { route, accounts } = routeOf();
      const [outcome] = await runAt(hooked.imports, AFTERNOON, [bankOf(route)]);
      expect(outcome).toStrictEqual(outcomeOf(errorOf("storage"), { retried: both(0) }));
      expect(accounts()).toEqual([]);
      okOf(await imports.raw(ACC, 1));
      // Again, now without a leftover: retried is null, and the store does not change at all.
      const before = dumpStore(path);
      const [again] = await runAt(hooked.imports, AFTERNOON, [bankOf(route)]);
      expect(again).toStrictEqual(outcomeOf(errorOf("storage")));
      expect(dumpStore(path)).toEqual(before);
    },
  );

  it("step 5: the attempt cannot be saved after a leftover was imported; retried is kept", async () => {
    const { imports } = await storeWith({ state: SHARED_STATE, raws: { 1: LEFT } });
    const hooked = withCommits(imports, ACC, (n, real) =>
      n === 1 ? real() : storeError("storage"),
    );
    const { route, accounts } = routeOf();
    const outcomes = await runAt(hooked.imports, AFTERNOON, [bankOf(route, [ACC, ACC_2])]);
    expect(outcomes).toStrictEqual([outcomeOf(errorOf("storage"), { retried: both(0) }), SECOND]);
    expect(accounts()).toEqual([ACC_2]);
    expect((await stateOf(imports)).attempts).toBe(1);
  });
});

describe("F20 an error inside importStored shows in retried or imported only", () => {
  it("the raw response cannot be read: retried failed, the account is fetched, imported failed", async () => {
    const { imports } = await storeWith({ state: SHARED_STATE, raws: { 1: LEFT } });
    const unread: ImportRepository = { ...imports, raw: () => storeError("storage") };
    const { route, requests } = routeOf();
    const [outcome] = await runAt(unread, AFTERNOON, [bankOf(route)]);
    expect(outcome).toStrictEqual(
      outcomeOf(FETCHED, { retried: bothFailed("storage"), imported: bothFailed("storage") }),
    );
    expect(requests).toHaveLength(1);
    expect(await stateOf(imports)).toMatchObject({ pendingTransactions: 2, pendingBalance: 2 });
  });

  it("the import commit fails: attempted, and imported failed", async () => {
    const { imports } = (await freshStore()).store;
    const hooked = withCommits(imports, ACC, (n, real) =>
      n <= 2 ? real() : storeError("storage"),
    );
    const [outcome] = await runAt(hooked.imports, AFTERNOON, [bankOf(routeOf().route)]);
    expect(outcome).toStrictEqual(outcomeOf(FETCHED, { imported: bothFailed("storage") }));
  });
});

describe("F22 no outcome, error or message holds a marker, and nothing goes to console", () => {
  const MARKER = "marker-Vq7";
  const AMOUNT = 987654321;
  const CONSENT = consentWith({ id: `consent-${MARKER}` });
  const fault = (): Error => new Error(MARKER, { cause: new Error(MARKER) });
  const ITEM = booked("2026-03-09", AMOUNT, MARKER, { entryReference: MARKER });

  /** One run for `acc-001` at 16:00; `text` is everything that it returned and reported. */
  async function textOf(
    imports: ImportRepository,
    route: BankRoute,
    deps: Partial<ImportDeps> = {},
  ): Promise<{ readonly outcomes: readonly AccountOutcome[]; readonly text: string }> {
    const reported: AccountOutcome[] = [];
    const outcomes = await runAt(imports, AFTERNOON, [bankOf(route, [ACC], { consent: CONSENT })], {
      deps: { report: (o) => void reported.push(o), ...deps },
    });
    return { outcomes, text: JSON.stringify([outcomes, reported]) };
  }
  const expectClean = (text: string): void => {
    expect(text).not.toContain(MARKER);
    expect(text).not.toContain(String(AMOUNT));
  };

  it("a successful run, then one that finds the record damaged", async () => {
    const { imports } = (await freshStore()).store;
    const { route } = routeOf((_, w) => answer(w, { items: [ITEM], balance: AMOUNT }));
    const first = await textOf(imports, route);
    expect(first.outcomes).toStrictEqual([outcomeOf(FETCHED, { imported: both(1) })]);
    expectClean(first.text);

    const record = bookedRecord(ITEM);
    const held = await storeWith({
      state: SHARED_STATE,
      raws: { 1: { ...LEFT, balances: String(AMOUNT) } },
      records: [{ id: record.id, document: { ...record, note: MARKER } }],
    });
    const second = await textOf(held.imports, route);
    const invalid = { transactions: failed("stored-invalid"), balance: SAVED };
    expect(second.outcomes).toStrictEqual([
      outcomeOf(FETCHED, { retried: invalid, imported: invalid }),
    ]);
    expectClean(second.text);
  });

  it("a route whose request or parsers throw, and an answer that is not the two results", async () => {
    const thrower = () => {
      throw fault();
    };
    for (const route of [
      routeOf(thrower).route,
      routeOf(() => Promise.reject(fault())).route,
      routeOf(() => ({ note: MARKER }) as unknown as Answer).route,
    ]) {
      const { outcomes, text } = await textOf((await freshStore()).store.imports, route);
      expect(outcomes[0]?.fetch).toStrictEqual({
        kind: "attempted",
        transactions: "unexpected",
        balances: "unexpected",
      });
      expectClean(text);
    }
    const parsers = routeOf(undefined, { parseTransactions: thrower, parseBalance: thrower });
    const { outcomes, text } = await textOf((await freshStore()).store.imports, parsers.route);
    expect(outcomes[0]?.imported).toStrictEqual(bothFailed("unexpected"));
    expectClean(text);
  });

  it("an adapter that rejects with a link's uid", async () => {
    const route = createEnableBankingRoute({
      adapter: { fetchAccounts: ([link]) => Promise.reject(new Error(link?.uid)) },
      profile: PROFILE,
      ingest: INGEST,
      links: [{ accountId: ACC, uid: MARKER }],
    });
    const { outcomes, text } = await textOf((await freshStore()).store.imports, route);
    expect(outcomes[0]?.fetch.kind).toBe("attempted");
    expectClean(text);
  });

  it("a store, a clock, stopped and report that throw", async () => {
    const { imports } = (await freshStore()).store;
    const { route } = routeOf();
    const rejecting = withCommits(imports, ACC, () => Promise.reject(fault()));
    const store = await textOf(rejecting.imports, route);
    expect(store.outcomes).toStrictEqual([outcomeOf(errorOf("storage"))]);
    expectClean(store.text);
    const thrower = () => {
      throw fault();
    };
    const stopped = await textOf(imports, route, { stopped: thrower });
    expect(stopped.outcomes).toStrictEqual([skipped("stopped")]);
    expectClean(stopped.text);
    expectClean((await textOf(imports, route, { report: thrower })).text);
  });

  it("the consent id and the state are not in the outcome of an expired consent", async () => {
    const { imports } = (await freshStore()).store;
    const expired = { kind: "consent-expired" } as const;
    const { route } = routeOf((_, w) => answer(w, { transactions: expired, balances: expired }));
    expectClean((await textOf(imports, route)).text);
    expect((await stateOf(imports)).expiredConsent).toBe(CONSENT.id);
    const again = await textOf(imports, route);
    expect(again.outcomes).toStrictEqual([skipped("consent-expired")]);
    expectClean(again.text);
  });

  it("a RangeError for a wiring error", async () => {
    const { imports } = (await freshStore()).store;
    const { route } = routeOf();
    const bank = bankOf(route, [ACC, ACC], { bankId: MARKER, consent: CONSENT });
    const clock = () => {
      throw fault();
    };
    for (const [input, now] of [
      [inputOf([bank]), () => AFTERNOON],
      [inputOf([bankOf(route), bank].slice(0, 1), { timezone: MARKER }), () => AFTERNOON],
      [inputOf([], { times: [MARKER] }), () => AFTERNOON],
      [inputOf([]), clock],
    ] as const) {
      const error: unknown = await runImport({ imports, now }, input).then(
        () => expect.fail("the run did not reject"),
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(RangeError);
      for (let e = error; e instanceof Error; e = e.cause)
        expectClean(`${e.message} ${e.stack ?? ""}`);
    }
  });

  it("the setup is real: the marker is in the store after the successful run", async () => {
    const { imports } = (await freshStore()).store;
    await firstRun(imports);
    const { route } = routeOf((_, w) => answer(w, { items: [ITEM], balance: AMOUNT }));
    await runAt(imports, winter(NEXT, "06:00"), [bankOf(route)]);
    const text = JSON.stringify([
      okOf(await imports.records(ACC)),
      okOf(await imports.raw(ACC, 2)),
    ]);
    expect(text).toContain(MARKER);
    expect(text).toContain(String(AMOUNT));
  });
});
