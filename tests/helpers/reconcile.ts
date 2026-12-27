// Helpers for the balance check tests of src/reconcile (T089; src/reconcile/SPEC.md § Balance check). Test code
// only; nothing here is the implementation. Builders for balances, records and inputs, the examples B1 to B18,
// configs with a balance check, documents in the stored forms of src/ingest, and a repository that notes its calls.
// All data is synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { AccountConfig, InstanceConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import { parseConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { AccountBalance, IsoDate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type { FetchState } from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/reconcile
import type {
  BalanceCheckInput,
  BalanceCheckRules,
  BalanceComparison,
  BalanceGap,
  BalanceUnknown,
  BookedAmount,
  SavedBalance,
} from "../../src/reconcile/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { ImportDocument, ImportRepository, RepositoryError } from "../../src/store/index.js";
import { validConfig, valueOf } from "./config.js";
import { booked, bookedRecord, m, mar, pending, pendingRecord } from "./ingest.js";
import { clone, type Json, type JsonObject, readJson, setAt } from "./json.js";
import { okOf } from "./scenarios.js";
import { lastAt } from "./schedule.js";

/** The balance type of the examples. */
export const TYPE = "ITBD";

// ---- Balances, records and rules ----

/** Balance `number` of day 2026-03-`number`, type ITBD, no reference date. */
export const bal = (
  number: number,
  amount: number,
  over: Partial<Omit<SavedBalance, "number" | "amount">> = {},
): SavedBalance => ({
  number,
  day: mar(number),
  amount: m(amount),
  balanceType: TYPE,
  referenceDate: null,
  ...over,
});

/** A booked record: number, booking date, amount. */
export const rec = (number: number, bookingDate: IsoDate, amount: number): BookedAmount => ({
  number,
  bookingDate,
  amount: m(amount),
});

/** Tolerance 0, owed_negative, no first day. */
export const RULES: BalanceCheckRules = {
  balanceType: TYPE,
  sign: "owed_negative",
  from: null,
  toleranceOre: m(0),
};

/** An input with the default rules; `importedTo` is the latest day of a balance unless given. */
export function inputOf(
  balances: readonly SavedBalance[],
  records: readonly BookedAmount[] = [],
  over: { readonly importedTo?: IsoDate | null; readonly rules?: Partial<BalanceCheckRules> } = {},
): BalanceCheckInput {
  const last = balances.map(({ day }) => day).sort()[balances.length - 1] ?? null;
  return {
    balances,
    records,
    importedTo: over.importedTo === undefined ? last : over.importedTo,
    rules: { ...RULES, ...over.rules },
  };
}

/**
 * Balances 1, 2, 3 ... without any record. The amounts are 100000 plus each given value, so when the first value is 0,
 * each value is the drift of its balance.
 */
export const drifts = (values: readonly number[], tolerance = 0): BalanceCheckInput =>
  inputOf(
    values.map((value, i) => bal(i + 1, 100_000 + value)),
    [],
    { rules: { toleranceOre: m(tolerance) } },
  );

// ---- Expected results ----

/** A gap between the balances of 2026-03-`from` and 2026-03-`to`. */
export const gap = (
  from: number,
  to: number,
  difference: number,
  confirmed = true,
): BalanceGap => ({ from: mar(from), to: mar(to), difference: m(difference), confirmed });

export const TOO_FEW: BalanceUnknown = { kind: "unknown", reason: "too-few-balances" };

/** The comparison in a result; fails the test when nothing was compared. */
export function comparisonOf(result: BalanceComparison | BalanceUnknown): BalanceComparison {
  if (result.kind === "unknown") throw new Error(`expected a comparison, got ${result.reason}`);
  return result;
}

/** The open gaps of a result; an unknown result counts as an empty list (SPEC § Invariants). */
export const gapsOf = (result: BalanceComparison | BalanceUnknown): readonly BalanceGap[] =>
  result.kind === "unknown" ? [] : result.gaps;

// ---- Examples B1 to B18 ----

type RawExample = {
  readonly name: string;
  readonly balances: readonly number[];
  readonly types?: readonly string[];
  readonly referenceDates?: readonly IsoDate[];
  readonly records: readonly (readonly [number, IsoDate, number])[];
  readonly importedTo?: IsoDate;
  readonly tolerance?: number;
  readonly sign?: BalanceCheckRules["sign"];
  readonly from?: IsoDate;
  readonly expected: BalanceComparison | BalanceUnknown;
};

export type Example = {
  readonly name: string;
  readonly input: BalanceCheckInput;
  readonly expected: BalanceComparison | BalanceUnknown;
};

const FILE = readJson("fixtures/reconcile/balance-examples.json") as unknown as {
  readonly examples: readonly RawExample[];
};

export const EXAMPLES: readonly Example[] = FILE.examples.map((e) => ({
  name: e.name,
  input: inputOf(
    e.balances.map((amount, i) =>
      bal(i + 1, amount, {
        balanceType: e.types?.[i] ?? TYPE,
        referenceDate: e.referenceDates?.[i] ?? null,
      }),
    ),
    e.records.map((record) => rec(...record)),
    {
      ...(e.importedTo === undefined ? {} : { importedTo: e.importedTo }),
      rules: {
        toleranceOre: m(e.tolerance ?? 0),
        sign: e.sign ?? "owed_negative",
        from: e.from ?? null,
      },
    },
  ),
  expected: e.expected,
}));

/** The example whose name starts with `id`, for example "B3". */
export function example(id: string): Example {
  const found = EXAMPLES.find(({ name }) => name.startsWith(`${id} `));
  if (found === undefined) throw new Error(`no example ${id}`);
  return found;
}

// ---- Configs ----

export type Edit = readonly [path: string, value: Json];

/** Both accounts of fixtures/config/valid.json with a balance check: acc-001 and acc-002, at bank-b with profile-b. */
const CHECKED: readonly Edit[] = [
  ["accounts[0].bank", "bank-b"],
  ["profiles.profile-b.balance_type", TYPE],
  ["profiles.profile-b.balance_check", { includes_pending: false, sign: "owed_negative" }],
];

/** The valid fixture config after `edits`, loaded by src/config. */
export function loaded(...edits: readonly Edit[]): InstanceConfig {
  const document: JsonObject = validConfig();
  // A copy, so that a later edit inside `value` does not change a shared constant.
  for (const [path, value] of edits) setAt(document, path, clone(value));
  return valueOf(parseConfig(document, "/synthetic/instance.json"));
}

/** A config in which acc-001 and acc-002 can both be checked, after `edits`. */
export const checkedConfig = (...edits: readonly Edit[]): InstanceConfig =>
  loaded(...CHECKED, ...edits);

/** `checkedConfig` with these rules, and `rules.from` for both accounts. */
export const configFor = (rules: BalanceCheckRules): InstanceConfig =>
  checkedConfig(
    ["profiles.profile-b.balance_type", rules.balanceType],
    ["profiles.profile-b.balance_check.sign", rules.sign],
    ["alerts.balance_mismatch_tolerance_ore", rules.toleranceOre],
    ...(rules.from === null
      ? []
      : [
          ["accounts[0].balance_check_from", rules.from] as const,
          ["accounts[1].balance_check_from", rules.from] as const,
        ]),
  );

/** The configured account with this id. */
export function accountOf(config: InstanceConfig, id: string): AccountConfig {
  const found = config.accounts.find((account) => account.id === id);
  if (found === undefined) throw new Error(`no account ${id}`);
  return found;
}

/** `config` with exactly the accounts of these ids, in this order; each is a copy of the first account. */
export function withAccounts(config: InstanceConfig, ids: readonly string[]): InstanceConfig {
  const [first] = config.accounts;
  if (first === undefined) throw new Error("the config has no account");
  return { ...config, accounts: ids.map((id) => ({ ...first, id })) };
}

// ---- Stored forms (src/ingest) ----

export const rawRef = (accountId: string, number: number): string =>
  `raw:${accountId}:${String(number)}`;

export type StoredBalance = { readonly day: IsoDate; readonly document: unknown };

/** What the store holds for one account; `state` null means that nothing was saved for it. */
export type StoredAccount = {
  readonly balances: readonly StoredBalance[];
  readonly state: unknown;
  readonly records: readonly ImportDocument[];
};

export const NOTHING_STORED: StoredAccount = { balances: [], state: null, records: [] };

export function balanceDocument(accountId: string, balance: SavedBalance): AccountBalance {
  return {
    accountId,
    amount: balance.amount,
    balanceType: balance.balanceType,
    referenceDate: balance.referenceDate,
    rawRef: rawRef(accountId, balance.number),
  };
}

export const storedBalance = (accountId: string, balance: SavedBalance): StoredBalance => ({
  day: balance.day,
  document: balanceDocument(accountId, balance),
});

/** A booked record as src/ingest stores it; `index` makes its id unique. */
export function storedRecord(accountId: string, record: BookedAmount, index = 0): ImportDocument {
  const document = bookedRecord(
    booked(record.bookingDate, record.amount, `SYNTHETIC ${String(index)}`, {
      accountId,
      rawRef: rawRef(accountId, record.number),
      entryReference: `synthetic-ref-${String(index)}`,
    }),
  );
  return { id: document.id, document };
}

/** A pending or vanished record as src/ingest stores it, with any text as its `rawRef`. */
export function storedUnbooked(
  accountId: string,
  status: "pending" | "vanished",
  amount: number,
  ref: string,
): ImportDocument {
  const document = pendingRecord(
    pending(mar(1), amount, `SYNTHETIC ${status}`, { accountId, rawRef: ref }),
    { status },
  );
  return { id: document.id, document };
}

/** A valid fetch state that says transactions are imported up to `importedTo`. */
export const stateOf = (importedTo: IsoDate | null): FetchState =>
  lastAt(mar(28), "06:05", 1, { importedTo });

/** The data of `input` as the store holds it for one account after imports. */
export const storedOf = (accountId: string, input: BalanceCheckInput): StoredAccount => ({
  balances: input.balances
    .map((balance) => storedBalance(accountId, balance))
    .sort((a, b) => (a.day < b.day ? -1 : 1)),
  state: stateOf(input.importedTo),
  records: input.records.map((record, i) => storedRecord(accountId, record, i)),
});

/** Saves everything of `stored` for one account that has nothing in the store yet, by commits as an import makes. */
export async function save(
  imports: ImportRepository,
  accountId: string,
  stored: StoredAccount,
): Promise<void> {
  const { state } = stored;
  let revision = okOf(await imports.commit(accountId, 0, { state, insertRecords: stored.records }));
  for (const putBalance of stored.balances)
    revision = okOf(await imports.commit(accountId, revision, { state, putBalance }));
}

// ---- A repository that notes its calls ----

export type ReadName = "balances" | "state" | "records";
/** The reads of an account without a failure, in the order of the SPEC (§ Reading the stored data). */
export const READS: readonly ReadName[] = ["balances", "state", "records"];

/** The calls of `READS` for each account, one account after the other. */
export const readsOf = (...accountIds: readonly string[]): string[] =>
  accountIds.flatMap((id) => READS.map((read) => `${read} ${id}`));

/**
 * A repository that answers from `data` and notes each call as "<method> <account id>". `raw`, `events` and `commit`
 * are noted and reject. `fail` runs in place of the answer of one read of one account.
 */
export function fakeImports(
  data: Readonly<Record<string, StoredAccount>>,
  fail?: {
    readonly accountId: string;
    readonly read: ReadName;
    readonly answer: () => Promise<{ readonly ok: false; readonly error: RepositoryError }>;
  },
) {
  const calls: string[] = [];
  const answer = async <T>(read: ReadName, accountId: string, value: (a: StoredAccount) => T) => {
    // Later than any call of the same moment, so that two accounts at a time would show in `calls`.
    await new Promise((resolve) => setImmediate(resolve));
    return { ok: true as const, value: value(data[accountId] ?? NOTHING_STORED) };
  };
  const read =
    <T>(name: ReadName, value: (a: StoredAccount) => T) =>
    (accountId: string) => {
      calls.push(`${name} ${accountId}`);
      return fail?.accountId === accountId && fail.read === name
        ? fail.answer()
        : answer(name, accountId, value);
    };
  const refuse = (name: string) => (accountId: string) => {
    calls.push(`${name} ${accountId}`);
    return Promise.reject(new Error(`unexpected call of ${name}`));
  };
  const revisionOf = ({ state }: StoredAccount) => (state === null ? 0 : 3);
  const imports: ImportRepository = {
    balances: read("balances", ({ balances }) => balances),
    state: read("state", (a) => ({ revision: revisionOf(a), state: a.state })),
    records: read("records", (a) => ({ revision: revisionOf(a), records: a.records })),
    raw: refuse("raw"),
    events: refuse("events"),
    commit: refuse("commit"),
  };
  return { imports, calls };
}

/** `value` with every object in it frozen. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}
