// Types of src/planner-baseline (SPEC.md § Public API, T130, built in T170; § Public API of the second part, T171,
// built in T173).
import type { InstanceConfig } from "../config/index.js";
import type { IsoDate, Money } from "../core/index.js";
import type { IngestRecord } from "../ingest/index.js";
import type { LoanBalance, ResolvedRate } from "../loans/index.js";
import type { Debt, Plan } from "../planner/index.js";

// ---- Input ----

/** What the store holds for one configured account: the answers of `storedImportedTo` and `storedRecords`. Financial data: never logged. */
export type StoredAccount = {
  readonly accountId: string;
  readonly importedTo: IsoDate | null;
  readonly records: readonly IngestRecord[];
};

/** A debt made from a configured loan, with the day of its balance and the rate that was used. */
export type LoanDebt = {
  readonly debt: Debt;
  readonly balanceDay: IsoDate;
  readonly rate: ResolvedRate;
};

/** Why a configured loan gives no debt. */
export type NoDebtReason = "no-balance" | "paid-off" | "no-rate" | "term-ended" | "no-schedule";

/** Each configured loan is in exactly one of the lists; both are in config order. `debt.id` is the id of the loan. */
export type LoanDebts = {
  readonly debts: readonly LoanDebt[];
  readonly absent: readonly { readonly loanId: string; readonly reason: NoDebtReason }[];
};

export type BaselineInput = {
  readonly config: InstanceConfig;
  /** One per configured account, in config order, whatever its `kind` or `on_budget`. */
  readonly accounts: readonly StoredAccount[];
  readonly debts: LoanDebts;
  /** What the user of the app entered by hand; five empty lists when nothing. */
  readonly manual: Plan;
  /** The current day in `sync.timezone`. */
  readonly today: IsoDate;
};

// ---- Result ----

/** A calendar month, `YYYY-MM`. */
export type Month = string;

/** The months that count, ascending and without a gap, or why there are none. */
export type BaselineMonths =
  /** `wanted` is `planner.past_spending_months`; there can be fewer `months` than that. */
  | { readonly kind: "counted"; readonly months: readonly Month[]; readonly wanted: number }
  | { readonly kind: "none"; readonly reason: "no-account" | "not-imported" | "no-whole-month" };

/** What the records of one rule add up to. */
export type RecordTotals = {
  /** The months that were used for the amount in the plan, ascending; for a category all counted months, also those that `historyMonths` cuts off. */
  readonly months: readonly Month[];
  /** One total per month of `months`, before a total below 0 is raised to 0. */
  readonly totals: readonly Money[];
  /** How many records are in `totals`. */
  readonly records: number;
};

export type BaselineNote =
  "no-records" | "none-in-newest-month" | "raised-to-zero" | "fits-several";

export type BaselineList = "incomes" | "debts" | "fixedCosts" | "categories" | "borrowers";

/** Where one item of the plan comes from. */
export type BaselineItem = {
  readonly list: BaselineList;
  readonly id: string;
  readonly origin: /** `stored` holds what the records of the rule with this id add up to; null when there is no such rule or no month to use for it. */
    | { readonly kind: "manual"; readonly stored: RecordTotals | null }
    | {
        readonly kind: "records";
        readonly stored: RecordTotals;
        readonly monthly: "average" | "newest" | "each-month";
      }
    | { readonly kind: "loan"; readonly balanceDay: IsoDate; readonly rate: ResolvedRate };
  /** In the order of the `BaselineNote` union; empty for the origins `manual` and `loan`. */
  readonly notes: readonly BaselineNote[];
};

/** An item of the config that is not in the plan, and why. */
export type AbsentItem =
  | { readonly list: "debts"; readonly id: string; readonly reason: NoDebtReason }
  | {
      readonly list: "incomes" | "fixedCosts" | "categories";
      readonly id: string;
      readonly reason: "no-months" | "only-special-months";
    };

/** Records and the sum of their signed amounts. */
export type RecordSum = { readonly records: number; readonly amount: Money };

/** What happened with the records of the counted months that are in no rule's item. */
export type BaselineRest = {
  /** Sides of a sure transfer. `fitsRule`: how many of them a rule would have taken. */
  readonly transfers: RecordSum & { readonly fitsRule: number };
  /** Sure payments on, and returns from, a loan that the debts hold or that is paid off. */
  readonly loanPayments: RecordSum;
  /** Money in that no rule fits, and all doubtful money in; one total per counted month. It is not in the plan. */
  readonly moneyIn: readonly Money[];
  /** Records that may be something else than ordinary ones. Those with money out are in an item, those with money in are in `moneyIn`. */
  readonly doubtful: readonly (RecordSum & {
    readonly reason: "unclear-loan" | "loan-without-debt" | "ambiguous-transfer";
  })[];
};

export type StoredBaseline = {
  readonly plan: Plan;
  readonly months: BaselineMonths;
  /** One per item of `plan`, in the order of its lists and items. */
  readonly items: readonly BaselineItem[];
  readonly absent: readonly AbsentItem[];
  /** How many past months every category of the plan has; null when `months` is `none`. */
  readonly historyMonths: number | null;
  /** Null when `months` is `none`. */
  readonly rest: BaselineRest | null;
};

export type BaselineBuildError =
  /** A category entered by hand has the id `unsorted`. */
  | { readonly kind: "reserved-id" }
  /** A category entered by hand has no past month while the stored ones have some. */
  | { readonly kind: "manual-history-empty"; readonly id: string }
  | { readonly kind: "amount-out-of-range" };

// ---- Reading and debts (T173) ----

/** The stored data of all configured accounts and loans, checked. Financial data: never logged. */
export type BaselineData = {
  /** One per configured account, in config order: `input.accounts` of `buildBaseline`. */
  readonly accounts: readonly StoredAccount[];
  /** One per configured loan, in config order. `balances` is what `readLoanBalances` gave. */
  readonly loans: readonly {
    readonly loanId: string;
    readonly balances: readonly LoanBalance[];
  }[];
  /** One per configured account of kind `credit_card`, in config order. For show only. */
  readonly cards: readonly CardBalance[];
};

/** What the bank says is owed on a card. `day` is the day on which it was fetched. `owed` below 0: the bank owes the user of the app. */
export type CardBalance =
  | {
      readonly kind: "balance";
      readonly accountId: string;
      readonly day: IsoDate;
      readonly owed: Money;
    }
  | {
      readonly kind: "unknown";
      readonly accountId: string;
      readonly reason: "not-configured" | "balance-includes-pending" | "no-balance";
    };

/** Which read failed. `id` is the id of the account or loan in the config. */
export type BaselineDataError = {
  readonly kind: "storage" | "stored-invalid";
  readonly part: "imported-day" | "records" | "loan-balances" | "card-balance";
  readonly id: string;
};
