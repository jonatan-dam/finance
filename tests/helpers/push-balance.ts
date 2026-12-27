// Helpers for the push command's tests about the balance in Actual (T114; src/push-command/SPEC.md § Balance in Actual,
// § Synthetic examples D11 to D21). Test code only; nothing here is the implementation. The setup of D1 to D10, with a
// balance check for both mapped accounts and stored balances in the store. All values are synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import type { ActualEntry } from "../../src/actual-sync/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type { IngestRecord } from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/reconcile
import type { SavedBalance } from "../../src/reconcile/index.js";
import { type Fake, type FakeOptions, STARTING_BALANCE } from "./actual-run.js";
import { entry, m } from "./actual-sync.js";
import { booked, bookedRecord, mar, pending, pendingRecord } from "./ingest.js";
import { type JsonObject, setAt } from "./json.js";
import {
  type AccountId,
  accountsIn,
  fakeFor,
  OUT_FORMS,
  PREFIX,
  type Ran,
  type RunOptions,
  setUp,
  type Setup,
  writeConfig,
} from "./push-command.js";
import { A, B, docOf, withStore } from "./push-stored.js";
import {
  bal,
  rawRef,
  save,
  stateOf,
  storedBalance,
  type StoredAccount,
  type StoredBalance,
  TYPE,
} from "./reconcile.js";
import { withRaw } from "./scenarios.js";

// ---- Lines ----

export const TERMINAL_MESSAGE = `${PREFIX}--show-amounts needs a terminal as standard output`;

/** A line about a balance, for example `balance of acc-001: equal`. */
export const balanceOf = (id: string, rest: string): string => `balance of ${id}: ${rest}`;
export const NOT_PUSHED = "unknown, not-pushed";
export const NO_USABLE = "unknown, no-usable-balance";
/** The line of acc-002 in the setup, because nothing is stored for it. */
export const U2 = balanceOf("acc-002", NO_USABLE);

/** What `--show-amounts` adds to a line. */
export const withAmounts = (day: string, kroner: string): string =>
  `, bank's balance of ${day}, difference ${kroner} kr`;

const isBalanceLine = (line: string): boolean => line.startsWith("balance of ");
export const balanceLines = (ran: Ran): string[] => ran.out.filter(isBalanceLine);
export const otherLines = (ran: Ran): string[] => ran.out.filter((line) => !isBalanceLine(line));

const ADDED =
  /^(balance of [a-z0-9][a-z0-9-]*: (?:equal|mismatch|unconfirmed)), bank's balance of [0-9]{4}-[0-9]{2}-[0-9]{2}, difference (?:-?[1-9][0-9]*\.[0-9]{2}|0\.[0-9]{2}|-0\.(?!00)[0-9]{2}) kr$/;
/** A line of `--show-amounts` without the day and the difference; every other line as it is. */
export const withoutAmounts = (line: string): string => ADDED.exec(line)?.[1] ?? line;
/** A line without the day and the difference has one of the forms of § Output. */
export const hasOutForm = (line: string): boolean => OUT_FORMS.some((form) => form.test(line));

// ---- Records and balances ----

/** `B` of the examples, first delivered as booked by raw response 1. */
export const B1: IngestRecord = { ...B, rawRef: rawRef("acc-001", 1) };
/** What acc-001's Actual account holds cleared after the push: 1000000 − 9900. */
export const CLEARED = 990_100;

/** Balance 1 of the examples, of 2026-03-10; it fits what Actual holds unless another amount is given. */
export const first = (amount = CLEARED, over: Partial<SavedBalance> = {}): SavedBalance =>
  bal(1, amount, { day: mar(10), ...over });
/** The "second balance" of the examples, of 2026-03-11. */
export const second = (amount = CLEARED): SavedBalance => bal(2, amount, { day: mar(11) });

/** Balances in their stored form, with `importedTo` the day of the last one, and records (`A` and `B` unless given). */
export function storedWith(
  balances: readonly SavedBalance[],
  records: readonly IngestRecord[] = [A, B1],
  accountId: AccountId = "acc-001",
): StoredAccount {
  return {
    balances: balances.map((balance) => storedBalance(accountId, balance)),
    state: stateOf(balances.at(-1)?.day ?? null),
    records: records.map(docOf),
  };
}

/** The stored form of a balance with an extra key, so it is not valid. */
export function notValid(balance: SavedBalance, note = "extra"): StoredBalance {
  const { day, document } = storedBalance("acc-001", balance);
  return { day, document: { ...(document as object), note } };
}

/** Damages every stored balance of an account, so that the store cannot open it (kind `storage`). */
export function damageBalances(setup: Setup, accountId: AccountId): void {
  const { changes } = withRaw(setup.storePath, (db) =>
    db
      .prepare("UPDATE balances SET document = ? WHERE account_id = ?")
      .run(Buffer.from("not a sealed blob, synthetic bytes"), accountId),
  );
  if (changes === 0) throw new Error("the test found no balance to damage");
}

// ---- Setup ----

/** Writes the setup's config with a balance check of tolerance 0 for both mapped accounts, after `edit`. */
export function useBalanceCheck(
  setup: Setup,
  edit: (doc: JsonObject) => void = () => undefined,
): void {
  writeConfig(setup, (doc) => {
    for (const account of accountsIn(doc))
      if (account.actual !== undefined) account.bank = "bank-b";
    setAt(doc, "profiles.profile-b.balance_type", TYPE);
    setAt(doc, "profiles.profile-b.balance_check", {
      includes_pending: false,
      sign: "owed_negative",
    });
    setAt(doc, "alerts.balance_mismatch_tolerance_ore", 0);
    edit(doc);
  });
}

export type Stored = Partial<Record<AccountId, StoredAccount>>;

/** The setup of D11 to D21 with this data in the store. */
export async function setUpBalances(
  stored: Stored,
  o: { readonly edit?: (doc: JsonObject) => void; readonly marked?: boolean } = {},
): Promise<Setup> {
  const setup = setUp({ marked: o.marked ?? false });
  useBalanceCheck(setup, o.edit);
  await withStore(setup, async ({ imports }) => {
    for (const [accountId, data] of Object.entries(stored)) await save(imports, accountId, data);
  });
  return setup;
}

/** A cleared entry that the user of the app typed in by hand. */
export const typed = (amount: number): ActualEntry =>
  entry({ actualId: "typed-1", importedId: null, amount: m(amount), date: mar(5), cleared: true });

/** The fake of the setup, with these entries in acc-001's Actual account next to the starting balance. */
export const fakeWith = (
  setup: Setup,
  entries: readonly ActualEntry[] = [],
  over: FakeOptions = {},
): Fake =>
  fakeFor(setup, {
    entries: {
      [setup.actualIds["acc-001"]]: [STARTING_BALANCE, ...entries],
      [setup.actualIds["acc-002"]]: [],
    },
    ...over,
  });

// ---- One case for each form of a line (BA8, BA10, BA11) ----

export type FormCase = {
  readonly what: string;
  readonly balances: readonly StoredBalance[];
  /** An entry typed into acc-001's Actual account; none unless given. */
  readonly typedAmount?: number;
  readonly edit?: (doc: JsonObject) => void;
  readonly spoil?: (setup: Setup) => void;
  /** What the line of acc-001 says without `--show-amounts`. */
  readonly says: string;
  /** What `--show-amounts` adds; nothing unless given. */
  readonly adds?: string;
  /** What the line of acc-002 says; `NO_USABLE` unless given. */
  readonly other?: string;
  readonly code: 0 | 2;
};

const [TEN, ELEVEN] = [mar(10), mar(11)];
const one = (amount?: number, over: Partial<SavedBalance> = {}): StoredBalance[] => [
  storedBalance("acc-001", first(amount, over)),
];
const two = (): StoredBalance[] => [...one(), storedBalance("acc-001", second())];

/** The three kinds of a comparison with every sign of the difference, the three reasons and the three codes. */
export const FORM_CASES: readonly FormCase[] = [
  { what: "equal", balances: one(), says: "equal", adds: withAmounts(TEN, "0.00"), code: 0 },
  {
    what: "equal, with a difference as large as the tolerance",
    balances: one(CLEARED - 100),
    edit: (doc) => setAt(doc, "alerts.balance_mismatch_tolerance_ore", 100),
    says: "equal",
    adds: withAmounts(TEN, "-1.00"),
    code: 0,
  },
  {
    what: "mismatch, positive",
    balances: two(),
    typedAmount: -5_000,
    says: "mismatch",
    adds: withAmounts(ELEVEN, "50.00"),
    code: 2,
  },
  {
    what: "mismatch, negative",
    balances: two(),
    typedAmount: 5,
    says: "mismatch",
    adds: withAmounts(ELEVEN, "-0.05"),
    code: 2,
  },
  {
    what: "unconfirmed, positive",
    balances: one(),
    typedAmount: -123_456,
    says: "unconfirmed",
    adds: withAmounts(TEN, "1234.56"),
    code: 0,
  },
  {
    what: "unconfirmed, negative",
    balances: one(),
    typedAmount: 5_000,
    says: "unconfirmed",
    adds: withAmounts(TEN, "-50.00"),
    code: 0,
  },
  {
    what: "unknown, not-configured",
    balances: two(),
    typedAmount: -5_000,
    edit: (doc) => setAt(doc, "accounts[0].bank", "bank-a"),
    says: "unknown, not-configured",
    code: 0,
  },
  {
    what: "unknown, balance-includes-pending",
    balances: two(),
    typedAmount: -5_000,
    edit: (doc) => setAt(doc, "profiles.profile-b.balance_check.includes_pending", true),
    says: "unknown, balance-includes-pending",
    other: "unknown, balance-includes-pending",
    code: 0,
  },
  {
    what: "unknown, no-usable-balance",
    balances: one(CLEARED, { balanceType: "CLBD" }),
    typedAmount: -5_000,
    says: NO_USABLE,
    code: 0,
  },
  {
    what: "error, storage",
    balances: one(),
    spoil: (setup) => {
      damageBalances(setup, "acc-001");
    },
    says: "error, storage",
    code: 2,
  },
  {
    what: "error, stored-invalid",
    balances: [notValid(first())],
    says: "error, stored-invalid",
    code: 2,
  },
  {
    what: "error, amount-out-of-range",
    // The difference would be this amount minus what Actual holds.
    balances: one(-Number.MAX_SAFE_INTEGER),
    says: "error, amount-out-of-range",
    code: 2,
  },
];

/** The setup and the fake of a case; nothing is stored for acc-002. */
export async function prepareCase(c: FormCase): Promise<{ setup: Setup; options: RunOptions }> {
  const setup = await setUpBalances(
    { "acc-001": { ...storedWith([first()]), balances: c.balances, state: stateOf(ELEVEN) } },
    c.edit === undefined ? {} : { edit: c.edit },
  );
  c.spoil?.(setup);
  const entries = c.typedAmount === undefined ? [] : [typed(c.typedAmount)];
  return { setup, options: { args: [], fake: fakeWith(setup, entries) } };
}

/** The lines about the balances that a case gives, with or without `--show-amounts`. */
export const linesOf = (c: FormCase, showAmounts = false): string[] => [
  balanceOf("acc-001", c.says + (showAmounts ? (c.adds ?? "") : "")),
  balanceOf("acc-002", c.other ?? NO_USABLE),
];

/** A booked record of acc-001 from before the start date, first delivered by raw response 2. It is not pushed. */
export const EARLY: IngestRecord = bookedRecord(
  booked("2026-02-28", -3_000, "RENT 0", { rawRef: rawRef("acc-001", 2) }),
);
/** A vanished record of acc-001. */
export const GONE: IngestRecord = pendingRecord(pending(mar(8), -4_400, "FUEL 1"), {
  status: "vanished",
});
