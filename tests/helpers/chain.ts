// Helpers for the tests of the chain import, check, push (T101; the SPECs of src/import-command, src/check-command and
// src/push-command). Test code only; nothing here is the implementation. A chain is one user's machine with one config
// and one store file, a fake bank under the real adapter, and one fake Actual server that keeps its entries. Only the
// consent is stored by the test, before the first command; after that only the commands write to the store.
//
// The fake bank follows fixtures/push-command/chain.json: two accounts and three days. Every value is synthetic.
//
// `importOn`, `check` and `push` run one command each. Those of the import and check commands also check the general
// rules of tests/helpers/import-command.ts and check-command.ts. Whatever the test is about, the lines of every command
// without an option that shows amounts or transfers hold no marker of the chain (CH8).
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import type { ActualClientOptions, ActualEntry } from "../../src/actual-sync/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { ore } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type { IngestRecord } from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/push-command
import { runPushCommand } from "../../src/push-command/index.js";
import { type Fake, fakeActual, STARTING_BALANCE } from "./actual-run.js";
import { command as checkCommand, type Edit, type Ran as CheckRan } from "./check-command.js";
import {
  credentialsText,
  MARK,
  profileIn,
  putSecret,
  type Reply,
  reply,
  withStore,
} from "./consent-give.js";
import { openFilesUnder } from "./files.js";
import {
  at,
  command as importCommand,
  consentDoc,
  CONSENTS,
  itemsBody,
  type Part,
  type Ran as ImportRan,
  saveConsent,
  type World,
  world,
} from "./import-command.js";
import { dumpStore } from "./import-data.js";
import { type JsonObject, readJson } from "./json.js";
import {
  ERR_FORMS as PUSH_ERR_FORMS,
  OUT_FORMS as PUSH_OUT_FORMS,
  STORE_KEY_HEX,
} from "./push-command.js";
import { listsOf } from "./pushed-lists.js";
import { okOf } from "./scenarios.js";

// ---- The fixture ----

export type AccountId = "acc-003" | "acc-004";
/** An index in the days of the fixture. */
export type Day = 0 | 1 | 2;
type Item = {
  readonly name: string;
  readonly account: AccountId;
  readonly days: readonly Day[];
  readonly ore: number;
  readonly item: JsonObject;
};
type ChainFile = {
  readonly _synthetic: boolean;
  readonly days: readonly [string, string, string];
  readonly accounts: Readonly<
    Record<AccountId, { readonly uid: string; readonly actual_id: string }>
  >;
  readonly secrets: Readonly<Record<"session" | "budget" | "api_key" | "server", string>>;
  readonly balances: Readonly<Record<AccountId, readonly string[]>>;
  readonly left_out: {
    readonly account: AccountId;
    readonly ore: number;
    readonly amount: string;
    readonly balances: readonly string[];
  };
  readonly items: readonly Item[];
};
export const CHAIN = readJson("fixtures/push-command/chain.json") as unknown as ChainFile;

export const ACCOUNTS: readonly AccountId[] = ["acc-003", "acc-004"];
export const dateOf = (day: Day): string => CHAIN.days[day];
const actualIdOf = (id: AccountId): string => CHAIN.accounts[id].actual_id;

/** The item of the fixture with this name. */
export function itemOf(name: string): Item {
  const found = CHAIN.items.find((i) => i.name === name);
  if (found === undefined) throw new Error(`test helper: no item ${name}`);
  return found;
}

/** The entry of a booked item, as Actual must hold it: without the ids. */
export const bookedAs = ({ item, ore }: Item) => ({
  date: item.booking_date,
  amount: ore,
  cleared: true,
});

/** The booked items of an account that the bank has delivered up to and including this day. */
export const bookedUpTo = (accountId: AccountId, day: Day): Item[] =>
  CHAIN.items.filter(
    (i) => i.account === accountId && i.item.status === "BOOK" && i.days.some((d) => d <= day),
  );

// ---- Markers (CH8) ----

/** `845.35` and `84535`: an amount as the bank writes it, and in øre. */
const amountMarks = (amount: string): string[] => [amount, amount.replace(".", "")];
const amountOf = ({ item }: Item): string =>
  (item.transaction_amount as { readonly amount: string }).amount;

/** Every amount and balance of the chain. */
export const AMOUNT_MARKS: readonly string[] = [
  ...CHAIN.items.map(amountOf),
  ...CHAIN.balances["acc-003"],
  ...CHAIN.balances["acc-004"],
  ...CHAIN.left_out.balances,
  CHAIN.left_out.amount.replace("-", ""),
].flatMap(amountMarks);

/** Every other text that no line may hold, by what it is a part of. */
export const TEXT_MARKS = {
  descriptions: ["DESCMARK"],
  transactions: ["refmark-"],
  bankAccounts: ["uidmark-"],
  actualAccounts: ["actmark-"],
  secrets: [
    ...Object.values(CHAIN.secrets),
    MARK.credentials,
    MARK.path,
    STORE_KEY_HEX.slice(0, 16),
    // A line of the private key, and the start of every token made with it.
    credentialsText().split("\n")[5] ?? "",
    "eyJ",
  ],
} as const;
const ALL_TEXT_MARKS: readonly string[] = Object.values(TEXT_MARKS).flat();
export const ALL_MARKS: readonly string[] = [...AMOUNT_MARKS, ...ALL_TEXT_MARKS];

// ---- The machine ----

export type Chain = {
  readonly world: World;
  readonly fake: Fake;
  /** The options with which each push made its client. */
  readonly created: ActualClientOptions[];
  /** Every line of the commands without an option that shows amounts or transfers, by command. */
  readonly lines: Readonly<Record<"import" | "check" | "push", string[]>>;
};

/** The section `reconcile`, with which the check command looks for transfers (CH6). */
export const withReconcile: Edit = (doc) => {
  doc.reconcile = { transfer_match_days: 2 };
};

/** The one config of the three commands: both accounts at `bank-b`, mapped to Actual, with a booked balance to check. */
const chainConfig: Edit = (doc) => {
  Object.assign(profileIn(doc), {
    balance_type: "ITBD",
    balance_check: { includes_pending: false, sign: "owed_negative" },
  });
  for (const account of doc.accounts as JsonObject[])
    account.actual = {
      account_id: actualIdOf(account.id as AccountId),
      start_date: "2026-03-01",
    };
  (doc.actual as JsonObject).server_url = `https://${CHAIN.secrets.server}.example`;
};

/**
 * The cleared starting balance in each Actual account: the first balance of the fixture minus the records of the first
 * day, in øre. So Actual agrees with the bank from the first push on (T114).
 */
const STARTS: Readonly<Record<AccountId, ActualEntry>> = {
  "acc-003": { ...STARTING_BALANCE, actualId: "start-acc-003", amount: ore(1_084_535) },
  "acc-004": { ...STARTING_BALANCE, actualId: "start-acc-004", amount: ore(584_535) },
};

export async function chainOf(...edits: readonly Edit[]): Promise<Chain> {
  const w = await world({ config: [chainConfig, ...edits], consents: [], marked: true });
  putSecret(w.setup, "actual-budget", `${CHAIN.secrets.budget}\n`);
  putSecret(w.setup, "actual-key", `${CHAIN.secrets.api_key}\n`);
  const links = ACCOUNTS.map((accountId) => ({
    accountId,
    uid: CHAIN.accounts[accountId].uid,
    matchKey: null,
  }));
  const consent = { ...CONSENTS["bank-b"], sessionId: CHAIN.secrets.session, links };
  await saveConsent(w.setup, "bank-b", consentDoc(consent));
  w.markers.push(...ALL_MARKS);
  const fake = fakeActual({
    entries: Object.fromEntries(ACCOUNTS.map((id) => [actualIdOf(id), [STARTS[id]]])),
  });
  return { world: w, fake, created: [], lines: { import: [], check: [], push: [] } };
}

// ---- The fake bank ----

/** Another answer of the bank for one part of one account on one day; undefined for the usual one. */
export type Bank = (accountId: AccountId, part: Part, day: Day) => Reply | undefined;

/** The booked balance of the profile, and one of another type that the commands must not use. */
const balancesReply = (amount: string, day: Day): Reply =>
  reply(200, {
    balances: [
      ["ITAV", "1.00"],
      ["ITBD", amount],
    ].map(([type = "", value = ""]) => ({
      balance_type: type,
      balance_amount: { currency: "NOK", amount: value },
      reference_date: dateOf(day),
    })),
  });

/** CH4: the balances of one account move by an item that the bank never delivers. */
export const leavesOut: Bank = (accountId, part, day) =>
  accountId === CHAIN.left_out.account && part === "balances"
    ? balancesReply(CHAIN.left_out.balances[day] ?? "", day)
    : undefined;

/** CH5: on the second day the transactions of acc-003 cannot be fetched. */
export const failsOnce: Bank = (accountId, part, day) =>
  accountId === "acc-003" && part === "transactions" && day === 1 ? reply(500) : undefined;

function usual(accountId: AccountId, part: Part, day: Day): Reply {
  if (part === "balances") return balancesReply(CHAIN.balances[accountId][day] ?? "", day);
  const items = CHAIN.items.filter((i) => i.account === accountId && i.days.includes(day));
  return reply(200, itemsBody(items.map(({ item }) => item)));
}

// ---- One command ----

/** The import command at 06:05 of this day. */
export async function importOn(
  chain: Chain,
  day: Day,
  bank: Bank = () => undefined,
): Promise<ImportRan> {
  chain.world.agg.on = (uid, part) => {
    const accountId = ACCOUNTS.find((id) => CHAIN.accounts[id].uid === uid);
    if (accountId === undefined) return reply(404);
    return bank(accountId, part, day) ?? usual(accountId, part, day);
  };
  const ran = await importCommand(chain.world, at("06:05", dateOf(day)));
  chain.lines.import.push(...ran.out, ...ran.err);
  return ran;
}

/** The check command: without arguments as from a scheduler, with them on a terminal. */
export async function check(chain: Chain, ...args: readonly string[]): Promise<CheckRan> {
  const shows = args.length > 0;
  const ran = await checkCommand(chain.world.setup, {
    args,
    stdoutIsTerminal: shows,
    markers: shows ? ALL_TEXT_MARKS : ALL_MARKS,
  });
  if (!shows) chain.lines.check.push(...ran.out, ...ran.err);
  return ran;
}

export type PushRan = {
  readonly code: 0 | 1 | 2;
  readonly out: readonly string[];
  readonly err: readonly string[];
  /** The calls of this command to the fake Actual server. */
  readonly calls: Fake["calls"];
};

export async function push(chain: Chain, ...args: readonly string[]): Promise<PushRan> {
  const { setup } = chain.world;
  const out: string[] = [];
  const err: string[] = [];
  const before = chain.fake.calls.length;
  const code = await runPushCommand({
    args,
    env: setup.env,
    repoDir: setup.repoDir,
    out: (line) => {
      out.push(line);
    },
    err: (line) => {
      err.push(line);
    },
    stdoutIsTerminal: false,
    stopped: new Promise<void>(() => undefined),
    createClient: (options) => {
      chain.created.push(options);
      return chain.fake.client;
    },
  });
  // Read at once: a store that is closed later than the command resolves is a fault.
  expect(openFilesUnder(setup.dataDir), "open files of the store").toEqual([]);
  const calls = chain.fake.calls.slice(before);
  expect(calls.at(-1), "the client is closed").toEqual({ method: "close" });
  for (const line of out)
    expect(
      PUSH_OUT_FORMS.some((f) => f.test(line)),
      line,
    ).toBe(true);
  for (const line of err)
    expect(
      PUSH_ERR_FORMS.some((f) => f.test(line)),
      line,
    ).toBe(true);
  for (const line of [...out, ...err])
    for (const mark of ALL_MARKS) expect(line).not.toContain(mark);
  chain.lines.push.push(...out, ...err);
  return { code, out, err, calls };
}

export type Round = {
  readonly imported: ImportRan;
  readonly checked: CheckRan;
  readonly pushed: PushRan;
};
/** The exit codes of a round, in the order of the commands. */
export const codesOf = ({ imported, checked, pushed }: Round): number[] => [
  imported.code,
  checked.code,
  pushed.code,
];

/** Import, check and push in that order, without arguments. */
export async function round(chain: Chain, day: Day, bank?: Bank): Promise<Round> {
  const imported = await importOn(chain, day, bank);
  const checked = await check(chain);
  const pushed = await push(chain);
  return { imported, checked, pushed };
}

// ---- What the commands left behind ----

/** Every row of the store, byte for byte: those of the saved lists, and the others. */
export function rowsOf(chain: Chain): {
  readonly lists: readonly string[];
  readonly others: readonly string[];
} {
  const rows = dumpStore(chain.world.setup.storePath);
  const isList = (row: string): boolean => row.startsWith("pushed_lists: ");
  return { lists: rows.filter(isList), others: rows.filter((row) => !isList(row)) };
}

/** What the store holds for one account, opened. Only reads. */
export type Stored = {
  readonly records: readonly IngestRecord[];
  readonly balances: unknown;
  readonly events: readonly unknown[];
  readonly pushed: readonly string[];
};
export const storedFor = (chain: Chain, accountId: AccountId): Promise<Stored> =>
  withStore(chain.world.setup, async (store) => ({
    records: okOf(await store.imports.records(accountId)).records.map(
      ({ document }) => document as IngestRecord,
    ),
    balances: okOf(await store.imports.balances(accountId)),
    events: okOf(await store.imports.events(accountId, 0)),
    pushed: okOf(await listsOf(store).get(accountId, actualIdOf(accountId))),
  }));

/** The entries on the fake Actual server that a push made in the Actual account of `accountId`, by record id. */
export const entriesOf = ({ fake }: Chain, accountId: AccountId): ActualEntry[] =>
  (fake.snapshot()[actualIdOf(accountId)] ?? [])
    .filter(({ actualId }) => actualId !== STARTS[accountId].actualId)
    .sort((a, b) => ((a.importedId ?? "") < (b.importedId ?? "") ? -1 : 1));

/** Entries without the ids that the fake server gives. */
export const withoutActualId = (entries: readonly ActualEntry[]) =>
  entries.map((entry) => ({ ...entry, actualId: "any" }));

/** Date, amount and cleared of each entry, in a fixed order, to compare with `bookedAs`. */
export const valuesOf = (
  entries: readonly {
    readonly date: unknown;
    readonly amount: number;
    readonly cleared: boolean;
  }[],
) =>
  entries
    .map(({ date, amount, cleared }) => ({ date, amount, cleared }))
    .sort((a, b) => a.amount - b.amount);
