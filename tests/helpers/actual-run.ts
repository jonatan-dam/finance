// Shared helpers for the tests of `runPush` (src/actual-sync/run.*.test.ts, T050): an in-memory fake of
// `ActualClient` that records its calls, and builders for the accounts of a run. Test code only; all data
// is synthetic.
//
// The fake keeps two copies of the entries, like the real library: the budget on the server and the opened
// copy that the run reads and writes. `sync` sends the opened copy to the server.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import type {
  ActualClient,
  ActualClientErrorKind,
  ActualEntry,
  ClientResult,
  EntryCreate,
  EntryDelete,
  EntryUpdate,
  PushAccountConfig,
  PushAccountOutcome,
  PushLogEntry,
  PushRecord,
  PushRun,
  PushRunAccount,
  PushRunOptions,
} from "../../src/actual-sync/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import { runPush } from "../../src/actual-sync/index.js";
import { booked, bookedEntry, entry, m, vanished } from "./actual-sync.js";

// ---- Calls ----

/** One call of the client, with its arguments. */
export type Call =
  | { readonly method: "open" | "accounts" | "sync" | "close" }
  | { readonly method: "entries"; readonly actualAccountId: string }
  | {
      readonly method: "create";
      readonly actualAccountId: string;
      readonly creates: readonly EntryCreate[];
    }
  | { readonly method: "update"; readonly update: EntryUpdate }
  | { readonly method: "remove"; readonly entry: EntryDelete };

/** A call as a short text: "entries act-001", "create act-001 r1,r2", "update e3", "remove e5", "sync". */
export function callText(c: Call): string {
  switch (c.method) {
    case "entries":
      return `entries ${c.actualAccountId}`;
    case "create":
      return `create ${c.actualAccountId} ${c.creates.map((x) => x.importedId).join(",")}`;
    case "update":
      return `update ${c.update.actualId}`;
    case "remove":
      return `remove ${c.entry.actualId}`;
    default:
      return c.method;
  }
}

/** True for the text of a call that changes the budget or sends it to the server. */
export const isWriteOrSync = (text: string): boolean => /^(create|update|remove|sync)\b/.test(text);

// ---- Faults ----

/**
 * What goes wrong in a call: it returns an error kind, throws before it returns a promise ("throw"), or
 * returns a promise that rejects ("reject"). The call has had its effect only with `when: "after"`.
 * "ignored" is a write that reports success but has no effect.
 */
export type Fault = {
  readonly how: ActualClientErrorKind | "throw" | "reject" | "ignored";
  readonly when?: "before" | "after";
};

/** Decides for each call whether it fails. `index` counts the calls of this fake from 0. */
export type FaultRule = (call: Call, index: number) => Fault | undefined;

/** The text of every exception from the fake; it must not turn up in any result or log. */
export const EXCEPTION_TEXT = "MARK-exception at /synthetic/path";

/** A fault in the `nth` call (from 1) whose text starts with `start`, for example "entries act-002". */
export function failAt(start: string, how: Fault["how"], nth = 1): FaultRule {
  let seen = 0;
  return (call) => {
    if (!callText(call).startsWith(start)) return undefined;
    seen += 1;
    return seen === nth ? { how } : undefined;
  };
}

// ---- The fake ----

export type FakeOptions = {
  /** The entries of every account in the budget, by Actual account id. */
  readonly entries?: Readonly<Record<string, readonly ActualEntry[]>>;
  /** Actual account ids that are closed. */
  readonly closed?: readonly string[];
  /** "26.12.0" unless given. */
  readonly serverVersion?: string | null;
  /** The user's Actual rule: changes a new entry as it is created, or drops it (null). */
  readonly rule?: (created: ActualEntry) => ActualEntry | null;
  readonly fault?: FaultRule;
  /** When changes reach the server: with `sync` only (the default), or at once. */
  readonly sends?: "on-sync" | "at-once";
};

export type Fake = {
  readonly client: ActualClient;
  /** Every call so far, with copies of its arguments. */
  readonly calls: readonly Call[];
  /** The calls so far as texts (`callText`). */
  readonly trace: () => string[];
  /** The entries on the server, by Actual account id. */
  readonly snapshot: () => Record<string, ActualEntry[]>;
  /** The number of calls in progress now, and the highest number so far. */
  readonly active: () => number;
  readonly peak: () => number;
};

type Budget = Map<string, Map<string, ActualEntry>>;

const copyOf = (b: Budget): Budget => new Map([...b].map(([id, es]) => [id, new Map(es)]));
/** The entries of the Actual account that holds the entry `actualId`. */
const holderOf = (b: Budget, actualId: string) => [...b.values()].find((es) => es.has(actualId));

const ok = <T>(value: T): ClientResult<T> => ({ ok: true, value });
/** The fake's answer to a call that cannot be right, such as an update of an unknown entry. */
const FAILED = { ok: false, error: "failed" } as const;

export function fakeActual(options: FakeOptions = {}): Fake {
  let server: Budget = new Map(
    Object.entries(options.entries ?? {}).map(([id, es]) => [
      id,
      new Map(es.map((e) => [e.actualId, e])),
    ]),
  );
  let opened: Budget | null = null;
  const calls: Call[] = [];
  let active = 0;
  let peak = 0;
  let created = 0;

  /** Records the call and answers it a few ticks later, with the fault if there is one. */
  function perform<T>(
    call: Call,
    ignored: T,
    effect: () => ClientResult<T>,
  ): Promise<ClientResult<T>> {
    const fault = options.fault?.(call, calls.length);
    calls.push(structuredClone(call));
    if (fault?.how === "throw") {
      if (fault.when === "after") effect();
      throw new Error(EXCEPTION_TEXT);
    }
    active += 1;
    peak = Math.max(peak, active);
    const answer = async (): Promise<ClientResult<T>> => {
      for (let tick = 0; tick < 3; tick += 1) await Promise.resolve();
      active -= 1;
      if (fault === undefined) return effect();
      if (fault.how === "ignored") return ok(ignored);
      if (fault.when === "after") effect();
      if (fault.how === "reject" || fault.how === "throw") throw new Error(EXCEPTION_TEXT);
      return { ok: false, error: fault.how };
    };
    return answer();
  }

  /** A call that changes the opened copy; `change` returns false when that is not possible. */
  const write = (call: Call, change: (b: Budget) => boolean) =>
    perform(call, null, () => {
      if (opened === null || !change(opened)) return FAILED;
      if (options.sends === "at-once") server = copyOf(opened);
      return ok(null);
    });

  const newId = (b: Budget): string => {
    do created += 1;
    while (holderOf(b, `new-${String(created)}`) !== undefined);
    return `new-${String(created)}`;
  };

  const client: ActualClient = {
    open: () =>
      perform({ method: "open" }, { serverVersion: null }, () => {
        opened = copyOf(server);
        const { serverVersion = "26.12.0" } = options;
        return ok({ serverVersion });
      }),

    accounts: () =>
      perform({ method: "accounts" }, [], () => {
        if (opened === null) return FAILED;
        const isClosed = (id: string) => options.closed?.includes(id) ?? false;
        return ok([...opened.keys()].map((id) => ({ actualAccountId: id, closed: isClosed(id) })));
      }),

    entries: (actualAccountId) =>
      perform({ method: "entries", actualAccountId }, [], () => {
        const found = opened?.get(actualAccountId);
        return found === undefined ? FAILED : ok([...found.values()]);
      }),

    create: (actualAccountId, creates) =>
      write({ method: "create", actualAccountId, creates }, (b) => {
        const entries = b.get(actualAccountId);
        if (entries === undefined) return false;
        for (const { importedId, date, amount, cleared } of creates) {
          const plain = entry({ actualId: newId(b), importedId, date, amount, cleared });
          const e = options.rule === undefined ? plain : options.rule(plain);
          if (e !== null) entries.set(e.actualId, e);
        }
        return true;
      }),

    update: (update) =>
      write({ method: "update", update }, (b) => {
        const entries = holderOf(b, update.actualId);
        const before = entries?.get(update.actualId);
        if (before?.importedId !== update.importedId) return false;
        entries?.set(update.actualId, { ...before, ...update.changes });
        return true;
      }),

    remove: (removed) =>
      write({ method: "remove", entry: removed }, (b) => {
        const entries = holderOf(b, removed.actualId);
        if (entries?.get(removed.actualId)?.importedId !== removed.importedId) return false;
        return entries.delete(removed.actualId);
      }),

    sync: () =>
      perform({ method: "sync" }, null, () => {
        if (opened === null) return FAILED;
        server = copyOf(opened);
        return ok(null);
      }),

    close: () =>
      perform({ method: "close" }, null, () => {
        opened = null;
        return ok(null);
      }),
  };

  return {
    client,
    calls,
    trace: () => calls.map(callText),
    snapshot: () => Object.fromEntries([...server].map(([id, es]) => [id, [...es.values()]])),
    active: () => active,
    peak: () => peak,
  };
}

// ---- Accounts of a run ----

/** "acc-00n", mapped to "act-00n" from 2026-03-01. */
export function mapped(n: number): PushAccountConfig {
  return {
    id: `acc-00${String(n)}`,
    actual: { account_id: `act-00${String(n)}`, start_date: "2026-03-01" },
  };
}

/** The account `mapped(n)` with its stored data; every record gets its account id. */
export function account(
  n: number,
  records: readonly PushRecord[] = [],
  pushed: readonly string[] = [],
): PushRunAccount {
  const config = mapped(n);
  return { config, records: records.map((r) => ({ ...r, accountId: config.id })), pushed };
}

/** "acc-00n" without `actual`, with a record that would be created if the account were mapped. */
export function unmappedAccount(n: number): PushRunAccount {
  return { ...account(n, [booked()]), config: { id: `acc-00${String(n)}` } };
}

/** The starting balance that the user typed in: +1000000, cleared, no imported id. */
export const STARTING_BALANCE: ActualEntry = entry({
  actualId: "start-1",
  importedId: null,
  amount: m(1_000_000),
  date: "2026-03-01",
  cleared: true,
});

/**
 * An account with every kind of change. Its plan creates r1 and r2, updates r3 and r4, deletes r5 and r6,
 * and keeps r7 (locked). In account 1 the entry of r3 is "e13", in account 2 it is "e23", and so on.
 */
export function mixed(n: number): {
  readonly account: PushRunAccount;
  readonly entries: readonly ActualEntry[];
} {
  const own = (i: number) => ({
    actualId: `e${String(n)}${String(i)}`,
    importedId: `r${String(i)}`,
  });
  return {
    account: account(
      n,
      [
        booked({ id: "r1" }),
        booked({ id: "r2", amount: m(-5000) }),
        booked({ id: "r3" }),
        booked({ id: "r4", amount: m(-12550) }),
        vanished({ id: "r5" }),
        vanished({ id: "r6" }),
        booked({ id: "r7", amount: m(-12550) }),
      ],
      ["r3", "r4", "r5", "r6", "r7"],
    ),
    entries: [
      { ...STARTING_BALANCE, actualId: `start-${String(n)}` },
      entry(own(3)),
      entry(own(4)),
      entry(own(5)),
      entry(own(6)),
      bookedEntry({ ...own(7), reconciled: true }),
    ],
  };
}

/** The outcome of `mixed(n)` after an undisturbed push. */
export const mixedDone = (n: number): PushAccountOutcome => ({
  accountId: mapped(n).id,
  status: "done",
  counts: { creates: 2, updates: 2, deletes: 2 },
  kept: [{ importedId: "r7", reason: "locked" }],
  pushed: ["r1", "r2", "r3", "r4", "r7"],
  // 1000000 − 12000 (r1) − 5000 (r2) − 12000 (r3) − 12550 (r4) − 12000 (r7, as it was)
  balance: { cleared: m(946_450), uncleared: m(0) },
  differences: 0,
});

export const notDone = (n: number): PushAccountOutcome => ({
  accountId: mapped(n).id,
  status: "not-done",
});

// ---- Running ----

export const PUSH: PushRunOptions = { mode: "push", maxDeletes: 10 };
export const PREVIEW: PushRunOptions = { mode: "preview", maxDeletes: 10 };

/** Runs `runPush` and returns its result with the log lines. */
export async function run(
  fake: Fake,
  accounts: readonly PushRunAccount[],
  options: PushRunOptions = PUSH,
): Promise<{ readonly result: PushRun; readonly log: readonly PushLogEntry[] }> {
  const log: PushLogEntry[] = [];
  const result = await runPush(fake.client, accounts, options, (line) => {
    log.push(line);
  });
  return { result, log };
}
