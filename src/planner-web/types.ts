// Types of the planner-web Local server API (SPEC.md § Public API › Local server, T007, amended in T031).
import type { IsoDate, Money, MoneyResult, Rate } from "../core/index.js";
import type { Plan, PlannerContext, PlannerOptions } from "../planner/index.js";

// ---- Ports (implemented by store, T015; tests use in-memory fakes) ----

/** A saved scenario: the planner's version-1 JSON document with its revision (1 on create, +1 per update). */
export type ScenarioRecord = {
  readonly id: string;
  readonly revision: number;
  readonly document: unknown;
};

export type RepositoryError =
  | { readonly kind: "not-found" }
  | { readonly kind: "already-exists" }
  | { readonly kind: "revision-conflict" }
  | { readonly kind: "storage" };

/** Scenario persistence. Each call is atomic; store keeps documents encrypted at rest. */
export type ScenarioRepository = {
  /** Every saved scenario, sorted by id. */
  list(): Promise<MoneyResult<readonly ScenarioRecord[], RepositoryError>>;
  get(id: string): Promise<MoneyResult<ScenarioRecord, RepositoryError>>;
  /** Saves with revision 1; `already-exists` if the id is taken. */
  create(id: string, document: unknown): Promise<MoneyResult<ScenarioRecord, RepositoryError>>;
  /** Saves with `revision + 1` only if the stored revision equals `revision`, else `revision-conflict`. */
  update(
    id: string,
    revision: number,
    document: unknown,
  ): Promise<MoneyResult<ScenarioRecord, RepositoryError>>;
  /** Deletes only if the stored revision equals `revision`, else `revision-conflict`. */
  remove(id: string, revision: number): Promise<MoneyResult<null, RepositoryError>>;
};

export type BaselineReadError =
  | { readonly kind: "missing" }
  | { readonly kind: "unreadable" }
  | { readonly kind: "invalid-json" };

/** Reads the baseline document (parsed JSON) again on every call; there is no way to write it. */
export type BaselineSource = () => Promise<MoneyResult<unknown, BaselineReadError>>;

/** The entries about all funds (T141), with the same shape as store's port. Entries are only added. */
export type InvestmentEntryRepository = {
  /** Every document, in the order in which they were added. */
  list(): Promise<MoneyResult<readonly unknown[], RepositoryError>>;
  /** Adds the documents after all others: all of them or none. Called only when an investment form is sent (T215, T217). */
  add(documents: readonly unknown[]): Promise<MoneyResult<null, RepositoryError>>;
};

// ---- Baseline from stored data (T132; run.ts builds the function, tests use fakes) ----
// The first types have the shape of those of src/planner-baseline, which only run.ts imports. index.ts exports none.

/** A calendar month, `YYYY-MM`. */
export type Month = string;

/** The months that count, ascending and without a gap, or why there are none. */
export type BaselineMonths =
  /** `wanted` is `planner.past_spending_months`; there can be fewer `months` than that. */
  | { readonly kind: "counted"; readonly months: readonly Month[]; readonly wanted: number }
  | { readonly kind: "none"; readonly reason: "no-account" | "not-imported" | "no-whole-month" };

/** What the records of one rule add up to: one total per month of `months`. */
export type RecordTotals = {
  readonly months: readonly Month[];
  readonly totals: readonly Money[];
  readonly records: number;
};

export type BaselineNote =
  "no-records" | "none-in-newest-month" | "raised-to-zero" | "fits-several";

export type BaselineList = "incomes" | "debts" | "fixedCosts" | "categories" | "borrowers";

/** Where one item of the plan comes from. */
export type BaselineItem = {
  readonly list: BaselineList;
  readonly id: string;
  readonly origin:
    | { readonly kind: "manual"; readonly stored: RecordTotals | null }
    | {
        readonly kind: "records";
        readonly stored: RecordTotals;
        readonly monthly: "average" | "newest" | "each-month";
      }
    | {
        readonly kind: "loan";
        readonly balanceDay: IsoDate;
        readonly rate:
          | { readonly source: "config"; readonly annualRate: Rate }
          | {
              readonly source: "fact";
              readonly annualRate: Rate;
              readonly factId: string;
              /** Shown as it is, never as another one. */
              readonly label: "V" | "L" | "U" | "?";
            };
      };
  readonly notes: readonly BaselineNote[];
};

/** Why a configured loan gives no debt. */
export type NoDebtReason = "no-balance" | "paid-off" | "no-rate" | "term-ended" | "no-schedule";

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
  /** `fitsRule`: how many of them a rule would have taken. */
  readonly transfers: RecordSum & { readonly fitsRule: number };
  readonly loanPayments: RecordSum;
  /** One total per counted month. */
  readonly moneyIn: readonly Money[];
  readonly doubtful: readonly (RecordSum & {
    readonly reason: "unclear-loan" | "loan-without-debt" | "ambiguous-transfer";
  })[];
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

/** A card balance as the page shows it. `label` is the `nickname` of the account, `onBudget` its `on_budget`. */
export type ShownCard = CardBalance & { readonly label: string; readonly onBudget: boolean };

/** Why there is no baseline although the file was fine. `id` is an id from the config or the baseline file. */
export type StoredBaselineProblem =
  // `BaselineDataError`, the error of `readBaselineData`
  | {
      readonly kind: "storage" | "stored-invalid";
      readonly part: "imported-day" | "records" | "loan-balances" | "card-balance";
      readonly id: string;
    }
  // `BaselineBuildError`
  | { readonly kind: "reserved-id" }
  | { readonly kind: "manual-history-empty"; readonly id: string }
  | { readonly kind: "amount-out-of-range" };

/** The answer of `buildBaseline`, with what the page needs to show it. Financial data: never logged. */
export type StoredBaselineView = {
  readonly plan: Plan;
  readonly months: BaselineMonths;
  readonly items: readonly BaselineItem[];
  /** `label` is the rule's label, or the loan's nickname. */
  readonly absent: readonly (AbsentItem & { readonly label: string })[];
  readonly historyMonths: number | null;
  readonly rest: BaselineRest | null;
  /** `days` is `old_after_days`. A day before `oldBefore` (`YYYY-MM-DD`, today minus `days`) is old. */
  readonly age: { readonly days: number; readonly oldBefore: string };
  /** (T175) One per configured credit card, in config order; empty without one. For show only, never in `plan` (§ Card balances). */
  readonly cards: readonly ShownCard[];
};

/** Builds the baseline from the stored data and the parsed baseline file. Only reads. */
export type StoredBaselineSource = (
  manual: Plan,
) => Promise<MoneyResult<StoredBaselineView, StoredBaselineProblem>>;

// ---- Settings, requests and responses ----

/** Page settings, mapped from the instance config by `settingsFromConfig`. */
export type PlannerWebSettings = {
  /**
   * TCP port on 127.0.0.1. The handler uses it for the Host check and the access link; `startServer`
   * uses it only to listen, and also accepts 0 (any free port, for tests).
   */
  readonly port: number;
  /** Extra accepted Host header values (`host` or `host:port`, lower case), besides the loopback defaults. */
  readonly allowedHosts: readonly string[];
  /** A session ends after this many minutes without a request; integer ≥ 1. */
  readonly sessionIdleMinutes: number;
  /** Adds `Secure` to the session cookie; for access over HTTPS through a proxy. */
  readonly cookieSecure: boolean;
};

/** Route names: the only request detail that is ever logged. */
export type RouteName =
  | "login"
  | "logout"
  | "style"
  | "list"
  | "create"
  | "show"
  | "rename"
  | "duplicate"
  | "delete-confirm"
  | "delete"
  | "change-form"
  | "change-add"
  | "change-delete"
  | "change-move"
  | "edits"
  | "client-script"
  | "evaluation"
  | "preview-edits"
  | "preview-change"
  | "investments"
  | "investment-fund"
  | "investment-fund-form"
  | "investment-fund-add"
  | "investment-entry-form"
  | "investment-entry-add"
  | "investment-entry-edit-form"
  | "investment-entry-edit"
  | "investment-entry-withdraw-form"
  | "investment-entry-withdraw";

export type LogEvent =
  | "login"
  | "login-refused"
  | "logout"
  | "session-expired"
  | "host-refused"
  | "csrf-refused"
  | "baseline-error"
  | "storage-error"
  | "internal-error"
  | "investments-error";

/** One entry per request. Never holds a path, query, header, body, id, label, amount or token. */
export type LogEntry = {
  /** "GET", "POST" or "OTHER". */
  readonly method: "GET" | "POST" | "OTHER";
  readonly route: RouteName | "unmatched";
  readonly status: number;
  readonly event: LogEvent | null;
};

/** Everything the handler needs; injected so tests need no disk, socket, clock or global randomness. */
export type PlannerWebDeps = {
  readonly scenarios: ScenarioRepository;
  /** Read by the investment pages (T141) and by the investment forms, which also add to it (T215, T217). */
  readonly investmentEntries: InvestmentEntryRepository;
  readonly baseline: BaselineSource;
  /** Absent: the baseline file is the whole baseline. */
  readonly stored?: StoredBaselineSource;
  readonly context: PlannerContext;
  readonly options: PlannerOptions;
  readonly settings: PlannerWebSettings;
  /** Milliseconds since the epoch. */
  readonly now: () => number;
  /** The current calendar day in `sync.timezone`, worked out again at each call. */
  readonly today: () => IsoDate;
  /** Cryptographically strong random bytes (`node:crypto` `randomBytes` in production). */
  readonly randomBytes: (n: number) => Uint8Array;
  /** Shows the access link to the operator (stdout in production). Never routed through `log`. */
  readonly announce: (accessUrl: string) => void;
  readonly log: (entry: LogEntry) => void;
};

/** A request as the handler sees it; `startServer` builds it from `node:http`. */
export type WebRequest = {
  readonly method: string;
  /** Path and query as sent, e.g. "/scenarios/scn-0011223344556677". */
  readonly target: string;
  /** Header names in lower case. */
  readonly headers: Readonly<Record<string, string | undefined>>;
  /** Raw body, cut off after MAX_BODY_BYTES + 1 bytes; empty for every method but POST. */
  readonly body: Uint8Array;
};

export type WebResponse = {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
};

/** The request handler with its in-memory sessions; one per process. */
export type PlannerWeb = {
  /** Makes the first pending access token and announces its link. Call once, before serving. */
  start(): void;
  /** Answers one request. Never rejects: an unexpected exception becomes a 500 response. */
  handle(request: WebRequest): Promise<WebResponse>;
};

export type ServerStartError = { readonly kind: "listen-failed"; readonly code: string };

export type BaselineIssue = { readonly path: string; readonly message: string };
