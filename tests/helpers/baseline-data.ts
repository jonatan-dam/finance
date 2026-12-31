// Shared helpers for the tests of `readBaselineData` and `baselineDebts` (src/planner-baseline/SPEC.md § Reading and
// debts, T173): a config with accounts of every kind, a store that notes its calls, and the loans of example E5. Test
// code only. Every value is invented.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import {
  type AccountConfig,
  type InstanceConfig,
  type LoanConfig,
  parseConfig,
} from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type { LoanBalance } from "../../src/loans/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/planner-baseline
import type { BaselineData } from "../../src/planner-baseline/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { ImportDocument, Store } from "../../src/store/index.js";
import { validConfig, valueOf } from "./config.js";
import { type Json, setAt } from "./json.js";
import { m, pct } from "./loans.js";
import { NOTHING_STORED, rawRef, type StoredAccount, storedRecord } from "./reconcile.js";
import { loanOf } from "./stored-baseline.js";

/** What `readBaselineData` is given of the store. */
export type ReadStore = Pick<Store, "imports" | "loanBalances">;

// ---- Config ----

/** On budget, at a bank without a profile. */
export const CHECKING = "acc-001";
/** Off budget. */
export const SAVINGS = "acc-002";
/** A card on budget, at a bank whose profile has rules for the balance. */
export const CARD = "acc-003";
/** Off budget, not a card, at the same bank as `CARD`: its balances are never read. */
export const OTHER = "acc-004";
/** A card off budget, at a bank without a profile: no rules for its balance. */
export const CARD_WITHOUT_RULES = "acc-005";

const account = (
  id: string,
  bank: "bank-a" | "bank-b",
  kind: AccountConfig["kind"],
  onBudget: boolean,
): Json => ({ id, bank, nickname: `nickname ${id}`, kind, on_budget: onBudget });

const configuredLoan = (id: string): Json => ({
  id,
  nickname: `nickname ${id}`,
  kind: "other",
  amortisation: "annuity",
  rate: { source: "config", value: "6" },
  monthly_payment_ore: 250_000,
  payment_day: 15,
  detection: { from_account: CHECKING, payee_account: `SYNTHETIC-${id}` },
  balance_entry: "monthly_manual",
});

export const PROFILE = "profiles.profile-b";
export const CHECK = `${PROFILE}.balance_check`;

/** Five accounts, one or more of every kind, and two loans, after `edits` by path. Parsed by src/config. */
export function readingConfig(edits: Readonly<Record<string, Json>> = {}): InstanceConfig {
  const document = validConfig();
  const values: Readonly<Record<string, Json>> = {
    accounts: [
      account(CHECKING, "bank-a", "checking", true),
      account(SAVINGS, "bank-a", "savings", false),
      account(CARD, "bank-b", "credit_card", true),
      account(OTHER, "bank-b", "other", false),
      account(CARD_WITHOUT_RULES, "bank-a", "credit_card", false),
    ],
    loans: [configuredLoan("loan-001"), configuredLoan("loan-002")],
    [`${PROFILE}.balance_type`]: "ITAV",
    [CHECK]: { includes_pending: false, sign: "owed_negative" },
    ...edits,
  };
  for (const [path, value] of Object.entries(values)) setAt(document, path, value);
  return valueOf(parseConfig(document, "/synthetic/instance.json"));
}

// ---- What the store holds ----

export type StoredData = {
  readonly accounts: Readonly<Record<string, StoredAccount>>;
  /** The documents of each loan, in the order in which they were added. */
  readonly loans: Readonly<Record<string, readonly unknown[]>>;
};

/** A document of the loan command; null withdraws the balance of the day. */
export const loanDocument = (loanId: string, day: IsoDate, balance: number | null) => ({
  version: 1,
  loanId,
  day,
  balance,
});

/** A stored balance of an account, as an import saves it. */
export const cardRow = (
  accountId: string,
  [number, day, balanceType, amount]: readonly [number, IsoDate, string, number],
  referenceDate: IsoDate | null = null,
) => ({
  day,
  document: {
    accountId,
    amount: m(amount),
    balanceType,
    referenceDate,
    rawRef: rawRef(accountId, number),
  },
});

/** A valid booked record of an account; `index` makes its id unique. */
export const storedBooked = (
  accountId: string,
  bookingDate: IsoDate,
  amount: number,
  index: number,
): ImportDocument => storedRecord(accountId, { number: 1, bookingDate, amount: m(amount) }, index);

// ---- A store that notes its calls ----

/** The call that `readBaselineData` makes on the store, for example `state acc-001`. */
export type Call = string;

/**
 * A store over `data`. Each answer comes later than the call, and `overlaps` holds each call that came before the one
 * before it had answered. `answers` replaces the answer of a call by its place in `calls`, from 0; it can also throw.
 */
export function fakeStore(
  data: StoredData,
  answers: Readonly<Record<number, () => Promise<unknown>>> = {},
) {
  const calls: Call[] = [];
  const overlaps: Call[] = [];
  let open = 0;
  const call = (name: string, id: string, value: () => unknown): Promise<never> => {
    const place = calls.length;
    calls.push(`${name} ${id}`);
    if (open > 0) overlaps.push(`${name} ${id}`);
    const replaced = answers[place];
    if (replaced !== undefined) return replaced() as Promise<never>;
    open += 1;
    return new Promise((resolve) => {
      setImmediate(() => {
        open -= 1;
        resolve({ ok: true, value: value() } as never);
      });
    });
  };
  const held = (id: string) => data.accounts[id] ?? NOTHING_STORED;
  const revisionOf = (id: string) => (held(id).state === null ? 0 : 3);
  const refuse = (name: string) => (id?: string) => {
    calls.push(`${name} ${String(id)}`);
    return Promise.reject(new Error(`unexpected call of ${name}`));
  };
  const store: ReadStore = {
    imports: {
      state: (id) => call("state", id, () => ({ revision: revisionOf(id), state: held(id).state })),
      records: (id) =>
        call("records", id, () => ({ revision: revisionOf(id), records: held(id).records })),
      balances: (id) => call("balances", id, () => held(id).balances),
      raw: refuse("raw"),
      events: refuse("events"),
      commit: refuse("commit"),
    },
    loanBalances: {
      list: (id) => call("list", id, () => data.loans[id] ?? []),
      add: refuse("add"),
    },
  };
  return { store, calls, overlaps };
}

/** `store` with `before` awaited ahead of each call, which gets the place of the call, from 0. */
export function hookedStore(store: ReadStore, before: (place: number) => Promise<void>): ReadStore {
  let place = 0;
  const hooked =
    <A extends readonly unknown[], R>(call: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const at = place;
      place += 1;
      await before(at);
      return call(...args);
    };
  const { imports, loanBalances } = store;
  return {
    imports: {
      ...imports,
      state: hooked((id: string) => imports.state(id)),
      records: hooked((id: string) => imports.records(id)),
      balances: hooked((id: string) => imports.balances(id)),
    },
    loanBalances: { ...loanBalances, list: hooked((id: string) => loanBalances.list(id)) },
  };
}

// ---- The loans of example E5 ----

/** Annuity with a fixed payment of 250000, 6 % from the config and no fee. */
export const LOAN_1: LoanConfig = loanOf("loan-001", { payee_account: "SYNTHETIC-LOAN-1" });

const { monthly_payment_ore: _payment, ...WITHOUT_PAYMENT } = loanOf("loan-002", {
  payee_account: "SYNTHETIC-LOAN-2",
});
if (_payment === undefined) throw new Error("loanOf gives a fixed payment");
/** Serial, 12 months from 2026-01-01, payment day 20, 6 % from the config and a fee of 5000. */
export const LOAN_2: LoanConfig = {
  ...WITHOUT_PAYMENT,
  amortisation: "serial",
  term_months: 12,
  start_date: "2026-01-01",
  payment_day: 20,
  rate: { source: "config", value: pct("6") },
  fees_per_payment_ore: m(5_000),
};

/** Entered balances of one loan, as `readLoanBalances` gives them. */
export const entered = (
  loanId: string,
  ...balances: readonly (readonly [day: IsoDate, balance: number])[]
): BaselineData["loans"][number] => ({
  loanId,
  balances: balances.map(([day, balance]): LoanBalance => ({ loanId, day, balance: m(balance) })),
});
