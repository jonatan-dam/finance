// Public types of src/config (SPEC.md § Instance config, T002).

import type { IsoDate, Money, Rate, RoundingMode } from "../core/index.js";

// ---- Results and errors ----

/** Same shape as core's MoneyResult; replaced by core's general Result when that lands. */
export type ConfigResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ConfigLoadError };

export type ConfigIssueKind =
  | "not-configured"
  | "not-found"
  | "unreadable"
  | "invalid-json"
  | "invalid-schema"
  | "invalid-reference";

/** One problem found while loading. `path` is "" for file-level problems, else e.g. "accounts[1].bank". */
export type ConfigIssue = {
  readonly kind: ConfigIssueKind;
  readonly file: string;
  readonly path: string;
  /** Names the rule that failed; never contains a value from the file. */
  readonly message: string;
};

/** Every problem found, never just the first; `issues` is non-empty. */
export type ConfigLoadError = { readonly issues: readonly ConfigIssue[] };

// ---- Shapes after validation ----

/** `secret:<name>`, name matching ^[a-z0-9][a-z0-9-]*$. A reference only; resolving it is a later task. */
export type SecretRef = string & { readonly __brand: "SecretRef" };

export type InstanceConfig = {
  readonly version: 1;
  readonly banks: readonly BankConfig[];
  readonly profiles: Readonly<Record<string, BankProfile>>;
  readonly accounts: readonly AccountConfig[];
  readonly loans: readonly LoanConfig[];
  readonly tax: TaxConfig;
  readonly ingest: IngestConfig;
  /** `{}` when the input has none (T011). */
  readonly adapters: AdaptersConfig;
  readonly sync: SyncConfig;
  readonly hosting: HostingConfig;
  readonly alerts: AlertsConfig;
  readonly actual: ActualConfig;
  readonly store: StoreConfig;
  /** Planner settings (T014, `src/planner/SPEC.md` § Config options); absent when the input has none. */
  readonly planner?: PlannerConfig;
  /** Local planner page settings (T014, `src/planner-web/SPEC.md` § Config options); absent when the input has none. */
  readonly planner_web?: PlannerWebConfig;
  /** Absent when the input has none; transfers are then not looked for (T091). */
  readonly reconcile?: ReconcileConfig;
  /** Absent when the input has none; no backup is then set up (T117). */
  readonly backup?: BackupConfig;
  /** Absent when the input has none; no baseline is then built from stored data (T131). */
  readonly planner_baseline?: PlannerBaselineConfig;
};

/** Rules for the baseline from stored data (T131, `src/planner-baseline/SPEC.md` § Config options). */
export type PlannerBaselineConfig = {
  /** First day from which the records of all on-budget accounts are complete. */
  readonly from: IsoDate;
  /** `[]` when absent. */
  readonly incomes: readonly IncomeRuleConfig[];
  /** `[]` when absent. */
  readonly fixed_costs: readonly FixedCostRuleConfig[];
  /** `[]` when absent. */
  readonly categories: readonly CategoryRuleConfig[];
};

/** A spending category. The order of the rules is kept, because the first rule that fits wins (T131). */
export type CategoryRuleConfig = {
  /** Id of the item in the plan; unique in its list; never `unsorted` for a category. */
  readonly id: string;
  /** Name shown; 1 to 100 UTF-16 code units. */
  readonly label: string;
  /** Non-empty; one matcher that fits is enough. */
  readonly match: readonly RecordMatcherConfig[];
};

/** A fixed monthly cost (T131). */
export type FixedCostRuleConfig = {
  readonly id: string;
  readonly label: string;
  readonly match: readonly RecordMatcherConfig[];
  /** How one monthly amount is made; "average" when absent. */
  readonly monthly: "average" | "newest";
};

/** A net income (T131). */
export type IncomeRuleConfig = {
  readonly id: string;
  readonly label: string;
  readonly match: readonly RecordMatcherConfig[];
  /** How one monthly amount is made; "average" when absent. */
  readonly monthly: "average" | "newest";
  /** Whether the holiday-pay month and the half-tax month are used; "leave-out" when absent. */
  readonly special_months: "leave-out" | "count";
};

/** All fields that are present must fit; at least one of the three texts is present (T131). */
export type RecordMatcherConfig = {
  /** Id of an account with `on_budget: true`. */
  readonly account?: string;
  readonly party_account?: string;
  readonly party_name_contains?: string;
  readonly description_contains?: string;
};

/** Settings of store backups (T117, `src/store/SPEC.md` § Backup). */
export type BackupConfig = {
  /** Absolute path of the directory for the backups, no `..` segment. */
  readonly dir: string;
  /** Reference to the backup key; never the secret that `store.key_ref` names. */
  readonly key_ref: SecretRef;
};

/** Settings of transfer matching (T091, `src/reconcile/SPEC.md` § Config options). */
export type ReconcileConfig = {
  /** Most calendar days between the booking dates of the two sides of a transfer; integer 0–31. */
  readonly transfer_match_days: number;
};

/** Planner settings; required when `planner_web` is present (T014). */
export type PlannerConfig = {
  readonly savings: SavingsTargetConfig;
  /** How many recent months of past spending count; integer ≥ 1; 6 when absent. */
  readonly past_spending_months: number;
};

/** Monthly savings target: a fixed amount, or a share of net income (0–100 %) (T014). */
export type SavingsTargetConfig =
  | { readonly kind: "amount"; readonly monthly_ore: Money }
  | { readonly kind: "percent"; readonly percent: Rate };

/** Local planner page settings; config fills in a default for every field but `baseline_path_ref`, `access_link_file` and `stored_baseline` (T014). */
export type PlannerWebConfig = {
  /** Loopback TCP port; integer 1024–65535; 8790 when absent. */
  readonly port: number;
  /** Extra accepted Host values, lower-case `host` or `host:port`, unique; `[]` when absent. */
  readonly allowed_hosts: readonly string[];
  /** Idle minutes before a session ends; integer 1–1440; 30 when absent. */
  readonly session_idle_minutes: number;
  /** Add `Secure` to the session cookie; false when absent. */
  readonly cookie_secure: boolean;
  /** Reference to the baseline file's path; required. */
  readonly baseline_path_ref: SecretRef;
  /** Absolute path of the private file for the access link when stdout is not a terminal; absent when the input has none (T032). */
  readonly access_link_file?: string;
  /** Present: the page is to build its baseline from stored data and the baseline file; absent when the input has none (T172). */
  readonly stored_baseline?: {
    /** A loan balance, a card balance on the planner page, or the newest month used, more days old than this is marked as old; integer 1–3650; 45 when absent. */
    readonly old_after_days: number;
  };
};

/** One access route to one institution (ADR 0003). */
export type BankConfig = {
  readonly id: string;
  readonly adapter: "sb1" | "enable-banking";
  /** Display name only; code never branches on it. */
  readonly institution: string;
  /** Key in `profiles`, or null for the adapter's defaults; never null for `enable-banking` (T011). */
  readonly profile: string | null;
  readonly credentials_ref: SecretRef;
  /** The bank as the aggregator lists it; present exactly when `adapter` is `enable-banking` (T011). */
  readonly aspsp?: AspspConfig;
  /** Names the bank within its group at the login of the SB1 route; only on a bank with `adapter` `sb1` (T154). */
  readonly bank_key?: string;
};

/** Bank name and country at the aggregator, used to start consent (T011). */
export type AspspConfig = {
  /** Non-empty. */
  readonly name: string;
  /** Two upper-case letters (ISO 3166-1 alpha-2 format; no list of codes is checked). */
  readonly country: string;
};

/** Adapter settings by route. `enable_banking` is required when any bank uses that route (T011); `sb1` is always optional (T154). */
export type AdaptersConfig = {
  readonly enable_banking?: EnableBankingConfig;
  /** Settings for the SB1 route (T154). */
  readonly sb1?: Sb1Config;
};

/** Settings for the SB1 route (`src/adapters/sb1/SPEC.md` § Config options, T154). Every field is required. */
export type Sb1Config = {
  /** Where the bank sends the user back after the login; the rule of `EnableBankingConfig.redirect_url`. */
  readonly redirect_url: string;
  /** How often a GET is sent again after a network error or 5xx; integer 0–10. */
  readonly max_retries: number;
  /** Wait before each of them in milliseconds; integer 0–60000. */
  readonly retry_backoff_ms: number;
  /** No effect: the API has no pages (T160). Still required, so that existing configs stay valid; integer 1–1000. */
  readonly max_pages: number;
  /** Time limit of one HTTP request in milliseconds; integer 1–600000. */
  readonly request_timeout_ms: number;
};

/** Settings for the Enable Banking route (`src/adapters/enable-banking/SPEC.md` § Config options, T011). */
export type EnableBankingConfig = {
  /** Where the bank sends the person back after consent; absolute https URL (http only for localhost). */
  readonly redirect_url: string;
  /** Retries of a GET after a network error or 5xx; integer ≥ 0. */
  readonly max_retries: number;
  /** Wait before each retry in milliseconds; integer ≥ 0. */
  readonly retry_backoff_ms: number;
  /** Most transaction pages fetched per account per call; integer ≥ 1. */
  readonly max_pages: number;
  /** Timeout for one HTTP request in milliseconds; integer ≥ 1. */
  readonly request_timeout_ms: number;
};

/** How to read the balance that the profile's `balance_type` names (T087, `src/reconcile/SPEC.md` § Config options). */
export type BalanceCheckConfig = {
  /** Whether that balance already includes pending items; with true it cannot be checked. */
  readonly includes_pending: boolean;
  /** Whether the bank gives a debt, such as a used credit card, as a negative or a positive balance. */
  readonly sign: "owed_negative" | "owed_positive";
};

/** Bank-specific behaviour behind an adapter (ADR 0003). */
export type BankProfile = {
  readonly consent_days: number;
  readonly dedup_fields: readonly string[];
  readonly pending_has_stable_id: boolean;
  readonly amount_sign: "debit_negative" | "debit_positive";
  readonly booking_date_field: string;
  /** Source field holding the bank's id that stays the same from pending to booked; present exactly when `pending_has_stable_id` is true (T010). */
  readonly stable_id_field?: string;
  /** Per-bank override of the `ingest` matching defaults; absent means no override (T010). */
  readonly pending_match?: PendingMatchOverride;
  /** Balance type code reported as the account balance; required when an `enable-banking` bank uses the profile (T011). */
  readonly balance_type?: string;
  /** Absent when the input has none; accounts at banks with this profile are then not checked (T087). */
  readonly balance_check?: BalanceCheckConfig;
};

/** Per-bank matching override; at least one field is present. A missing field falls back to `ingest` (T010). */
export type PendingMatchOverride = {
  readonly window_days?: number;
  readonly amount_tolerance_ore?: Money;
};

/** Instance-wide pending-to-booked matching settings (T010); required. */
export type IngestConfig = {
  /** A booking may be at most this many days after the pending item's date; integer ≥ 0. */
  readonly pending_match_window_days: number;
  /** Largest |booked − pending| amount still treated as the same purchase; Money ≥ 0. */
  readonly pending_amount_tolerance_ore: Money;
  /** A pending item older than this many days is flagged once; integer ≥ 1. */
  readonly pending_stale_after_days: number;
  /** Absent when the input has none; only the import command needs it (T066). */
  readonly fetch?: IngestFetchConfig;
};

/** Settings of the scheduled import (T066, `src/ingest/SPEC.md` § Schedule). */
export type IngestFetchConfig = {
  /** Days fetched again before the end of the last imported window; integer 0–3650. */
  readonly overlap_days: number;
  /** How many days back the first fetch of an account goes; integer 1–3650. */
  readonly first_fetch_days: number;
  /** Raw responses older than this many days are deleted; integer 1–3650. */
  readonly raw_retention_days: number;
};

export type AccountConfig = {
  readonly id: string;
  readonly bank: string;
  readonly nickname: string;
  readonly kind: "checking" | "savings" | "credit_card" | "other";
  readonly on_budget: boolean;
  /** The account's place in Actual; absent when the account is not pushed (T060). */
  readonly actual?: AccountActualConfig;
  /** First day whose balance the balance check uses; absent when the input has none, which means all (T087). */
  readonly balance_check_from?: IsoDate;
};

/** Where an account goes in Actual: the id of an account the user created there, and the first day pushed (T060). */
export type AccountActualConfig = { readonly account_id: string; readonly start_date: IsoDate };

export type LoanRate =
  | { readonly source: "fact"; readonly fact_prefix: string }
  | { readonly source: "config"; readonly value: Rate };

export type LoanDetection = {
  readonly from_account: string;
  readonly payee_account?: string;
  readonly kid?: string;
  readonly payee_name_contains?: string;
};

export type LoanConfig = {
  readonly id: string;
  readonly nickname: string;
  readonly kind: "student" | "mortgage" | "other";
  readonly amortisation: "annuity" | "serial";
  readonly rate: LoanRate;
  readonly principal_ore?: Money;
  readonly term_months?: number;
  readonly start_date?: IsoDate;
  /** Interest plus principal of each payment; the fee comes on top. Not enough alone for a serial loan (T033). */
  readonly monthly_payment_ore?: Money;
  /** ZERO when absent. */
  readonly fees_per_payment_ore: Money;
  readonly payment_day: number;
  /** How each month's interest is rounded to whole øre; "half-away-from-zero" when absent (T033). */
  readonly interest_rounding: RoundingMode;
  /** Longest schedule computed for this loan; integer ≥ 1; 1200 when absent (T033). */
  readonly max_schedule_rows: number;
  readonly detection: LoanDetection;
  readonly balance_entry: "monthly_manual";
  /** What a loan with a term keeps after an extra payment; "keep-term" when absent from config (T038). */
  readonly after_extra_payment: "keep-term" | "keep-payment";
  /** Whether payment holidays lengthen a loan with a term ("extend") or keep its last payment ("keep-end"); "extend" when absent (T038). */
  readonly after_payment_holiday: "extend" | "keep-end";
  /** Planned extra payments in strictly increasing date order; `[]` when absent (T038). */
  readonly extra_payments: readonly ExtraPaymentConfig[];
  /** Planned payment holidays in date order, without overlap; `[]` when absent (T038). */
  readonly payment_holidays: readonly PaymentHolidayConfig[];
  /** Largest difference between an entered balance and the forecast that is not called large; Money ≥ 0; ZERO when absent (T142). */
  readonly balance_tolerance_ore: Money;
  /** The share of the loan's interest that the user of the app deducts, 0 to 1 as a Rate; null when null or absent: unknown (T207). */
  // Stub: required in the SPEC (TJ11); optional only until the schema returns the field.
  readonly own_interest_percent?: Rate | null;
};

/** A planned extra principal payment of `amount_ore` (> 0), paid with the first planned payment on or after `date` (T038). */
export type ExtraPaymentConfig = { readonly date: IsoDate; readonly amount_ore: Money };

/** A planned payment holiday: every planned payment day from `from` to `to`, both included, is a holiday of kind `kind` (T038). */
export type PaymentHolidayConfig = {
  readonly from: IsoDate;
  readonly to: IsoDate;
  readonly kind: "principal" | "full";
};

export type TaxConfig = {
  readonly income_year: number;
  readonly withholding: "table" | "percent";
  readonly table_number?: string;
  readonly withholding_percent?: Rate;
  readonly finnmark_zone: boolean;
  readonly holiday_pay_rate: Rate;
  readonly expected_interest_ore: Money | null;
  /** Deductible interest that the tax card for `income_year` counts on; null when unknown or absent, 0 when none (T099). */
  readonly card_interest_ore: Money | null;
  /** Month the payer pays holiday pay, 1–12; 6 when absent (T003). */
  readonly holiday_pay_month: number;
  /** Month the payer takes half withholding (T003). */
  readonly half_tax_month: 11 | 12;
  /** Which holiday-month exemption the payer uses (T003). */
  readonly holiday_pay_rule: "holiday-pay-exempt" | "month-pay-exempt";
  /** Null when null or absent: no projection is made (T207). */
  // Stub: required in the SPEC (TJ11); optional only until the schema returns the field.
  readonly projection?: TaxProjectionConfig | null;
};

/** The amounts for the projection of `tax.income_year` (T207, `src/tax/SPEC.md` § Config options). In the amounts, null means unknown and 0 is known. */
export type TaxProjectionConfig = {
  /** The day on which the user of the app last checked these amounts. */
  readonly as_of: IsoDate;
  /** Expected wages before tax in an ordinary month; Money ≥ 0. */
  readonly monthly_wages_ore: Money | null;
  /** Expected wages before tax in the holiday-pay month, next to the holiday pay; Money ≥ 0. */
  readonly holiday_month_wages_ore: Money | null;
  /** The earnings that the holiday pay of the year is computed from; Money ≥ 0. */
  readonly holiday_pay_base_ore: Money | null;
};

/** When accounts are fetched (T002; T066 adds the last field). */
export type SyncConfig = {
  readonly times: readonly string[];
  readonly timezone: string;
  /** Lowers the number of fetch attempts per account and day; a safe integer ≥ 1; absent when the input has none (T066). */
  readonly max_fetches_per_day?: number;
};
export type HostingConfig = { readonly access: "vpn-only" };
export type AlertsConfig = {
  readonly channel: "email";
  readonly to: string;
  readonly consent_warn_days: readonly number[];
  readonly balance_mismatch_tolerance_ore: Money;
  readonly tax_card_gap_ore: Money;
  /** Most calendar days between the last imported day of an account and today that is not an alert; integer 1–3650; 3 when absent (T106). */
  readonly import_max_age_days: number;
  /** Absent when the input has none; the app can then send no alert (T162). */
  readonly mail_server?: MailServerConfig;
};
/** The mail submission server for alerts (T162, `src/alerts/SPEC.md` § Config options). Every field is required. */
export type MailServerConfig = {
  /** DNS name in lower case, with at least two labels; the name that the server's certificate must have. */
  readonly host: string;
  /** The port on which the server speaks TLS from the first byte; integer 1–65535. */
  readonly port: number;
  /** User name for the login; 1 to 254 characters from U+0021 to U+007E. */
  readonly user: string;
  /** The address of the sender. */
  readonly from: string;
  /** Reference to the password for the login; no other field of the config names the same secret. */
  readonly password_ref: SecretRef;
};
export type ActualConfig = {
  readonly server_url: string;
  readonly budget_ref: SecretRef;
  readonly api_key_ref: SecretRef;
  /** Most entries one run may delete in one account; a safe integer ≥ 0 (T060). */
  readonly max_deletes_per_account: number;
  /** Absolute path of the directory for the budget copy of a run, returned as written (T060). */
  readonly work_dir: string;
  /** Reference to the password of a budget with end-to-end encryption; absent when the input has none (T060). */
  readonly encryption_password_ref?: SecretRef;
  /** Time limit for one client call in milliseconds; an integer from 1 to 2147483647 (T060). */
  readonly step_timeout_ms: number;
};
export type StoreConfig = {
  readonly path_ref: SecretRef;
  readonly key_ref: SecretRef;
  /** Absolute path of the private directory for the withholding-table files; absent when the instance has none (T009). */
  readonly tables_dir?: string;
};
