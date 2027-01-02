# Config: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Instance-config schema (zod) and loader. Owner-specific values (which banks, accounts, loan terms, tax inputs, alert channel, sync times) live only in a private instance config outside this repository. `config/example.json` is the synthetic example.

## Public API (TypeScript signatures)

All exports go through `src/config/index.ts`.

### Instance config

```ts
import type { Money, Rate, RoundingMode } from "../core/index.js";

// ---- Results and errors ----

/** Same shape as core's MoneyResult; replaced by core's general Result when that lands. */
export type ConfigResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: ConfigLoadError };

/** One problem found while loading. `path` is "" for file-level problems, else e.g. "accounts[1].bank". */
export type ConfigIssue = {
  readonly kind: "not-configured" | "not-found" | "unreadable" | "invalid-json" | "invalid-schema" | "invalid-reference";
  readonly file: string;
  readonly path: string;
  /** Names the rule that failed; never contains a value from the file. */
  readonly message: string;
};

/** Every problem found, never just the first; `issues` is non-empty. */
export type ConfigLoadError = { readonly issues: readonly ConfigIssue[] };

// ---- Loading ----

/** Name of the environment variable that holds the instance-config path; read only by entry points. */
export const CONFIG_PATH_ENV: "FINANCE_CONFIG";

/** Path from the environment; unset or empty is a `not-configured` issue. No default path, no fallback. */
export function configPathFromEnv(env: Readonly<Record<string, string | undefined>>): ConfigResult<string>;

/** Read the file at `path` (read-only, UTF-8, plain JSON), validate it, and return a deeply frozen config. */
export function loadConfig(path: string): ConfigResult<InstanceConfig>;

/** Validate an already-parsed JSON value (pure; `file` is used only in issues). */
export function parseConfig(input: unknown, file: string): ConfigResult<InstanceConfig>;

/** One line per issue: `<file>: <path>: <message>` (path omitted when ""). */
export function formatConfigIssues(error: ConfigLoadError): string;

// ---- Shapes after validation ----

/** `secret:<name>`, name matching ^[a-z0-9][a-z0-9-]*$. A reference only; `src/secret-refs` resolves it (T032). */
export type SecretRef = string & { readonly __brand: "SecretRef" };

/**
 * Calendar date YYYY-MM-DD (a valid date). Defined in src/core (§Adapter output types, T023) as a
 * plain string alias; config re-exports it unchanged and validates dates as before.
 */
export type { IsoDate } from "../core/index.js";

export type InstanceConfig = {
  readonly version: 1;
  readonly banks: readonly BankConfig[];
  readonly profiles: Readonly<Record<string, BankProfile>>;
  readonly accounts: readonly AccountConfig[];
  readonly loans: readonly LoanConfig[];
  readonly tax: TaxConfig;
  readonly sync: SyncConfig;
  readonly hosting: HostingConfig;
  readonly alerts: AlertsConfig;
  readonly actual: ActualConfig;
  readonly store: StoreConfig;
  /** Pending-to-booked matching defaults for every bank (T010, `src/ingest/SPEC.md` §Config options). */
  readonly ingest: IngestConfig;
  /** Per-route adapter settings; always present, `{}` when the input has no `adapters` (T011). */
  readonly adapters: AdaptersConfig;
  /** Planner settings (T014, `src/planner/SPEC.md` §Config options); absent when the input has none. */
  readonly planner?: PlannerConfig;
  /** Local planner page settings (T014, `src/planner-web/SPEC.md` §Config options); absent when the input has none. */
  readonly planner_web?: PlannerWebConfig;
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
  /** Present: the page is to build its baseline from stored data and the baseline file; absent when the input has none (T172, § Stored baseline option). */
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
  /** Names the bank within its group at the login of the SB1 route; only on a bank with `adapter` `sb1` (T154, § SB1 route options). */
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
  /** Settings for the SB1 route; the type is in § SB1 route options (T154). */
  readonly sb1?: Sb1Config;
};

/** Settings for the Enable Banking route (`src/adapters/enable-banking/SPEC.md` §Config options, T011). */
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
};

/** Per-bank matching override; at least one field is present. A missing field falls back to `ingest` (T010). */
export type PendingMatchOverride = {
  readonly window_days?: number;
  readonly amount_tolerance_ore?: Money;
};

/** Instance-wide pending-to-booked matching settings (T010). */
export type IngestConfig = {
  /** A booking may be at most this many days after the pending item's date; integer ≥ 0. */
  readonly pending_match_window_days: number;
  /** Largest |booked − pending| amount still treated as the same purchase; Money ≥ 0. */
  readonly pending_amount_tolerance_ore: Money;
  /** A pending item older than this many days is flagged once; integer ≥ 1. */
  readonly pending_stale_after_days: number;
};

export type AccountConfig = {
  readonly id: string;
  readonly bank: string;
  readonly nickname: string;
  readonly kind: "checking" | "savings" | "credit_card" | "other";
  readonly on_budget: boolean;
};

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
};

export type TaxConfig = {
  readonly income_year: number;
  readonly withholding: "table" | "percent";
  readonly table_number?: string;
  readonly withholding_percent?: Rate;
  readonly finnmark_zone: boolean;
  readonly holiday_pay_rate: Rate;
  readonly expected_interest_ore: Money | null;
  /** Month the payer pays holiday pay, 1–12; 6 when absent (T003). */
  readonly holiday_pay_month: number;
  /** Month the payer takes half withholding (T003). */
  readonly half_tax_month: 11 | 12;
  /** Which holiday-month exemption the payer uses (T003). */
  readonly holiday_pay_rule: "holiday-pay-exempt" | "month-pay-exempt";
};

export type SyncConfig = { readonly times: readonly string[]; readonly timezone: string };
export type HostingConfig = { readonly access: "vpn-only" };
export type AlertsConfig = {
  readonly channel: "email";
  readonly to: string;
  readonly consent_warn_days: readonly number[];
  readonly balance_mismatch_tolerance_ore: Money;
  readonly tax_card_gap_ore: Money;
};
export type ActualConfig = { readonly server_url: string; readonly budget_ref: SecretRef; readonly api_key_ref: SecretRef };
export type StoreConfig = {
  readonly path_ref: SecretRef;
  readonly key_ref: SecretRef;
  /** Absolute path of the private directory for the withholding-table files; absent when the instance has none (T009). */
  readonly tables_dir?: string;
};
```

#### Validation rules

- Plain JSON only (no comments, no trailing commas). Unknown keys are rejected at every level. The
  top level may also carry `_comment` (string) and `_synthetic` (`true`); no other `_` keys anywhere.
- `version` must be `1`.
- Ids (`banks[].id`, `accounts[].id`, `loans[].id`, keys of `profiles`) match `^[a-z0-9][a-z0-9-]*$`
  and are unique within their list.
- Money fields (`*_ore`) are JSON integers that are safe integers (core `isMoney`); strings and
  fractions are rejected. All are ≥ 0; `principal_ore` and `monthly_payment_ore` are > 0.
- Rate fields (`loans[].rate.value`, `tax.holiday_pay_rate`, `tax.withholding_percent`) are decimal
  strings in percent, parsed with core `parsePercent`; JSON numbers and negative values are rejected.
- Secret fields (`credentials_ref`, `*_ref`) must be a `SecretRef`; any other string is rejected.
- Dates match YYYY-MM-DD and are valid calendar dates. Times match `HH:MM` (00:00–23:59).
- Integers: `consent_days` ≥ 1; `term_months` ≥ 1; `payment_day` 1–31; `income_year` 2000–2100;
  `consent_warn_days` non-empty, each ≥ 1, unique.
- `dedup_fields` non-empty and unique; `booking_date_field`, `nickname`, `institution` non-empty.
- `loans[]`: either `monthly_payment_ore`, or all of `principal_ore`, `term_months`, `start_date`
  (both allowed). `detection` has at least one of `payee_account`, `kid`, `payee_name_contains`.
  `rate.fact_prefix` matches the fact-id pattern of `src/facts` (its existence is not checked here).
- Loan schedule options (T033), all `invalid-schema`:
  - A loan with `amortisation: "serial"` needs all of `principal_ore`, `term_months` and `start_date`,
    also when it has `monthly_payment_ore`, because a fixed payment describes an annuity only. However
    many of them are missing, it is one issue, at `loans[i]`, like the rule above. A serial loan with
    all three may also have `monthly_payment_ore`; the loans module ignores it.
  - `loans[].interest_rounding` is optional and is one of core's five `RoundingMode` values. Default
    `"half-away-from-zero"`.
  - `loans[].max_schedule_rows` is optional, a safe integer ≥ 1 with no upper bound. Default 1200.
  - There is no rule between `term_months` and `max_schedule_rows`; the schedule function reports a term
    above the cap (`src/loans/SPEC.md` § Amortisation).
  - Defaults are filled in by config: every returned loan has both fields.
  - Config does not map a loan to schedule input; that is `scheduleInputFromConfig` in `src/loans`.
- `tax.withholding` `"table"` requires `table_number` (non-empty) and forbids `withholding_percent`;
  `"percent"` requires `withholding_percent` and forbids `table_number`.
- `tax.holiday_pay_month` is optional, an integer 1–12, default 6. `tax.half_tax_month` is required
  and is `11` or `12`. An explicit `holiday_pay_month` equal to `half_tax_month` is rejected at
  `tax.holiday_pay_month`. `tax.holiday_pay_rule` is required and is `"holiday-pay-exempt"` or
  `"month-pay-exempt"` (T003).
- `sync.times` non-empty, unique, strictly ascending; `sync.timezone` is an IANA zone name the runtime
  accepts.
- `alerts.to` is a syntactically valid e-mail address when `channel` is `"email"`.
- `actual.server_url` is an absolute `https:` URL; `http:` only for the host name `localhost`.
  In full (T020; the loader has applied the user-info, query and fragment part since T002's
  security round), the value is a JSON string that meets all of these:
  - It has no whitespace and no control character: no character that JavaScript's `\s` matches, and
    none in U+0000–U+001F or U+007F–U+009F.
  - It has no `?`, `#`, `@` or `\` anywhere, so there is no query, fragment or user info, not even
    an empty one, and no backslash for the parser to turn into `/`.
  - It starts with exactly `https://` (lower case) followed by a character other than `/`, or with
    exactly `http://localhost` (lower case) followed by the end of the string, `:` or `/`.
  - `new URL(value)` (WHATWG parser) succeeds. The parsed URL has protocol `https:`, or `http:` with
    host name `localhost`, and an empty user name, password, `search` and `hash`.
  - It meets the shared character, host and port rules below (T030).
  - A port, a path and a trailing `/` are allowed. The case of an `https` host name is not checked.
  - The value is returned exactly as written, with no normalising.
  - A value that breaks several of these rules gives exactly one `invalid-schema` issue, at
    `actual.server_url`. A missing value or a non-string gives one too.
- Shared character, host and port rules for `actual.server_url` and
  `adapters.enable_banking.redirect_url` (T030). They are checked on the raw string, in addition to
  each field's own rules, and are the same for both fields. Since T154 `adapters.sb1.redirect_url`
  follows the whole rule of `adapters.enable_banking.redirect_url`, these parts included. The *authority* is the text after `//` up
  to the first `/` or `?`, or to the end of the string. The *host* is the authority up to its first
  `:`, or the whole `[...]` part when the authority starts with `[`.
  - Every character of the value is ASCII: none is above U+007F. With the whitespace and control rule,
    only U+0021–U+007E remain. A host name with other characters is written in its ASCII (`xn--`)
    form, and such a character in a path or query is written percent-encoded.
  - The authority has no `%`. Percent-encoding in a path or query is allowed.
  - A port is optional. When a `:` follows the host, the rest of the authority is the port: decimal
    digits `0`–`9`, value 1–65535, with no leading zero. So `:0`, `:00`, `:0443` and a bare `:` are
    rejected. A scheme's default port (`:443`) may be written out. A `:` in a path or query does not
    start a port.
  - The fixed message for a string that breaks any rule of a field names the whole rule, these parts
    included, and no value from the file.
- `actual.api_key_ref` and `actual.budget_ref` are required `SecretRef`s like every other `*_ref`
  field. There is no rule between them; both may name the same secret (T020).
- Key names in issue paths (T020): an object key is written into `path` as it is only when it is
  1–64 characters from `[A-Za-z0-9_.-]`. Any other key is written as the fixed text
  `<unprintable key>`. This holds for unknown keys at every level and for keys of `profiles`. The
  key's own text then appears in no `path`, `message` or `formatConfigIssues` line. Two unknown keys
  in one object that both become `<unprintable key>` may be reported as one issue, because repeated
  (kind, path, message) issues are merged.
- `store.tables_dir` is optional; when present it is a non-empty string that starts with `/` and has
  no `..` path segment (T009).
- `ingest` is a required top-level object with three required fields (T010):
  `pending_match_window_days` (integer ≥ 0), `pending_amount_tolerance_ore` (Money ≥ 0) and
  `pending_stale_after_days` (integer ≥ 1). All are safe integers; fractions, strings and negatives
  are rejected. The optional fourth field `fetch` is in § Ingest fetch options (T066).
- `profiles.<id>.pending_match` is optional. When present it is an object with `window_days`
  (integer ≥ 0) and/or `amount_tolerance_ore` (Money ≥ 0), at least one of them. An empty object
  is rejected at `profiles.<id>.pending_match` (T010).
- `profiles.<id>.stable_id_field` is a non-empty string. It is required when `pending_has_stable_id`
  is `true` and rejected when it is `false`, both at `profiles.<id>.stable_id_field` (T010). Config
  does not check the name against the fields a route delivers.
- No cross-field rule links `pending_stale_after_days` to a match window, and the new fields have no
  upper bound beyond the safe-integer limit (T010).
- Cross-references (`invalid-reference`): `banks[].profile` names a key of `profiles`;
  `accounts[].bank` names a bank id; `loans[].detection.from_account` names an account id.
- Enable Banking options (T011), all `invalid-schema`:
  - `adapters` is an optional top-level object. Its keys are `enable_banking` and, since T154, `sb1`
    (§ SB1 route options). Both are optional, and any other key is rejected. When the input has no `adapters`, the returned config has `adapters: {}`.
  - When at least one bank has `adapter: "enable-banking"`, `adapters.enable_banking` is required. A
    missing one is reported at `adapters.enable_banking`, also when `adapters` itself is absent.
    When no bank uses that route, `adapters.enable_banking` may still be present, and it is validated
    and returned unchanged.
  - `adapters.enable_banking` has five required fields: `redirect_url`, `max_retries` (integer ≥ 0),
    `retry_backoff_ms` (integer ≥ 0), `max_pages` (integer ≥ 1) and `request_timeout_ms`
    (integer ≥ 1). The integers are safe integers with no upper bound. Fractions, strings, `null` and
    negative values are rejected.
  - `redirect_url` is an absolute URL with scheme `https:`, or `http:` only when the host name is
    `localhost`: the `actual.server_url` rule, except that a query string is allowed. In full (T028,
    which amends the T011 rule), the value is a JSON string that meets all of these:
    - It has no whitespace and no control character, as defined for `actual.server_url`.
    - It has no `#`, `@` or `\` anywhere, the query included. An `@` or `\` that belongs in the path
      or query is written percent-encoded (`%40`, `%5C`).
    - It starts with exactly `https://` (lower case) followed by a character other than `/`, or with
      exactly `http://localhost` (lower case) followed by the end of the string, `:`, `/` or `?`.
    - `new URL(value)` (WHATWG parser) succeeds. The parsed URL has protocol `https:`, or `http:`
      with host name `localhost`, and an empty user name, password and `hash`.
    - It meets the shared character, host and port rules given after `actual.server_url` (T030).
    - A port, a path, a trailing `/` and a query are allowed. The query may be empty (a bare `?`).
    - The value is returned exactly as written, with no normalising.
    - A value that breaks several of these rules gives exactly one `invalid-schema` issue, at
      `adapters.enable_banking.redirect_url`. A missing value or a non-string gives one too. The
      fixed message for a string that breaks the rule names the whole rule and no value from the file.
  - `banks[i].aspsp` is required when `banks[i].adapter` is `"enable-banking"` and rejected otherwise,
    both at `banks[i].aspsp`. It is an object with exactly `name` (non-empty string) and `country`
    (matches `^[A-Z]{2}$`).
  - `banks[i].profile` must not be `null` when `banks[i].adapter` is `"enable-banking"`, reported at
    `banks[i].profile`.
  - `profiles.<id>.balance_type` is optional, a non-empty string when present. It is required when an
    `enable-banking` bank names the profile; a missing one is reported once per profile at
    `profiles.<id>.balance_type`, however many banks name it. A profile that only `sb1` banks name, or
    that no bank names, may carry it or not.
  - Config does not check `aspsp` or `balance_type` against what the aggregator lists or delivers.
- Planner options (T014), all `invalid-schema`:
  - `planner` and `planner_web` are optional top-level objects. When the input has neither, the
    returned config has neither key. `planner` may be present without `planner_web`.
  - When `planner_web` is present, `planner` is required; a missing one is reported at `planner`.
    `planner_baseline` requires it in the same way (T131, § Baseline rules).
  - `planner.savings` is required. Its `kind` is `"amount"` or `"percent"`. `"amount"` requires
    `monthly_ore` (Money ≥ 0) and forbids `percent`; `"percent"` requires `percent` and forbids
    `monthly_ore`. A missing or forbidden field is reported at its own path
    (`planner.savings.monthly_ore` or `planner.savings.percent`), a bad or missing `kind` at
    `planner.savings.kind`.
  - `planner.savings.percent` is a decimal string in percent, parsed with core `parsePercent` like
    the other rate fields, and must be between 0 and 100 inclusive (compared with core
    `compareRates`). A share above 100 % is rejected.
  - `planner.past_spending_months` is optional, a safe integer ≥ 1 with no upper bound, default 6.
  - `planner_web.baseline_path_ref` is required and a `SecretRef`.
  - `planner_web.port` is optional, an integer 1024–65535, default 8790. `0` is rejected (only
    `startServer` in tests accepts it).
  - `planner_web.session_idle_minutes` is optional, an integer 1–1440, default 30.
  - `planner_web.cookie_secure` is optional, a JSON boolean, default `false`.
  - `planner_web.allowed_hosts` is optional, a list, default `[]`. Each entry is a host, optionally
    followed by `:` and a port. The host is a DNS name (such as `localhost` or `planner.example`) or an IPv4 address:
    - A DNS name is dot-separated labels of 1–63 characters from `[a-z0-9-]`, not starting or ending
      with `-`, at most 253 characters in all, with no empty label and no trailing dot.
    - A host whose labels are all digits must be an IPv4 address: exactly four decimal parts 0–255,
      without leading zeros.
    - The port is decimal 1–65535 without leading zeros.
    - Upper case, a scheme, a path, a query, a fragment, user info, whitespace, an IPv6 literal and
      an empty string are therefore rejected. A bad entry is reported at `planner_web.allowed_hosts[i]`.
    - Entries are unique; a repeat is reported at the index of the repeat. Config compares the strings
      only (`a.example` and `a.example:8790` are different entries).
  - Defaults are filled in by config: the returned `planner` always has `past_spending_months`, and
    the returned `planner_web` always has all five T014 fields.
  - `planner_web.access_link_file` (T032) is optional and has no default. When present it follows the
    rule of `store.tables_dir`: a non-empty string that starts with `/` and has no `..` segment. When
    it is absent, the returned `planner_web` has no such key. Whether it is needed depends on how the
    page is started, so planner-web checks that, not config.
  - `planner_web.stored_baseline` (T172) is optional and is not filled in when absent. Its rules are in
    § Stored baseline option. When its key is present, `planner_baseline` is required.
  - Config does not map these sections to `PlannerOptions` or `PlannerWebSettings`; that is
    `settingsFromConfig` in `src/planner-web`.

<a id="dated-extra-payments-and-payment-holidays"></a>

### Dated extra payments and payment holidays

Specified in T038. Each entry in `loans[]` may carry planned extra principal payments and payment
holidays by date, and the two per-loan rules of `src/loans/SPEC.md` § Extra payments and payment
holidays (T037). Config validates the fields, fills in defaults and returns them in `LoanConfig`. It maps
no date to a schedule row and builds no `SchedulePlan`; `loanScheduleFromConfig` does that
(`src/loans/SPEC.md` § Dated plan in the schedule from config, T040).

```ts
import type { IsoDate, Money } from "../core/index.js";

/** A planned extra principal payment of `amount_ore` (> 0), paid with the first planned payment on or after `date` (T038). */
export type ExtraPaymentConfig = { readonly date: IsoDate; readonly amount_ore: Money };

/** A planned payment holiday: every planned payment day from `from` to `to`, both included, is a holiday of kind `kind` (T038). */
export type PaymentHolidayConfig = {
  readonly from: IsoDate;
  readonly to: IsoDate;
  readonly kind: "principal" | "full";
};

/** (T002, T033; T038 adds the last four fields) A configured loan. Fields not shown are unchanged. */
export type LoanConfig = {
  // ...every field of LoanConfig above, unchanged...
  /** What a loan with a term keeps after an extra payment; "keep-term" when absent (T038). */
  readonly after_extra_payment: "keep-term" | "keep-payment";
  /** Whether payment holidays lengthen a loan with a term ("extend") or keep its last payment ("keep-end"); "extend" when absent (T038). */
  readonly after_payment_holiday: "extend" | "keep-end";
  /** Planned extra payments in strictly increasing date order; `[]` when absent (T038). */
  readonly extra_payments: readonly ExtraPaymentConfig[];
  /** Planned payment holidays in date order, without overlap; `[]` when absent (T038). */
  readonly payment_holidays: readonly PaymentHolidayConfig[];
};
```

`src/config/index.ts` exports the types `ExtraPaymentConfig` and `PaymentHolidayConfig`. No function is
added or changed.

#### Validation rules (T038)

All problems are `invalid-schema`, and all are reported together, as everywhere in config. Messages are
fixed and contain no value from the file. Paths below are for `loans[i]`.

| Field | Rule | Issue path |
|---|---|---|
| `after_extra_payment` | optional; `"keep-term"` or `"keep-payment"`; default `"keep-term"` | `loans[i].after_extra_payment` |
| `after_payment_holiday` | optional; `"extend"` or `"keep-end"`; default `"extend"` | `loans[i].after_payment_holiday` |
| `extra_payments` | optional; a JSON array (it may be empty); default `[]` | `loans[i].extra_payments` |
| `extra_payments[j]` | an object with exactly the keys `date` and `amount_ore`, both required | `loans[i].extra_payments[j]`; a missing or unknown key at `loans[i].extra_payments[j].<key>` |
| `extra_payments[j].date` | a date as in § Validation rules (`YYYY-MM-DD`, a valid calendar date) | `loans[i].extra_payments[j].date` |
| `extra_payments[j].amount_ore` | Money > 0 (a safe JSON integer) | `loans[i].extra_payments[j].amount_ore` |
| `payment_holidays` | optional; a JSON array (it may be empty); default `[]` | `loans[i].payment_holidays` |
| `payment_holidays[j]` | an object with exactly the keys `from`, `to` and `kind`, all required | `loans[i].payment_holidays[j]`; a missing or unknown key at `loans[i].payment_holidays[j].<key>` |
| `payment_holidays[j].from`, `.to` | a date as above | that field |
| `payment_holidays[j].kind` | `"principal"` or `"full"`; no default | `loans[i].payment_holidays[j].kind` |

**Order rules.** They compare two dates only when both are valid dates. A date that is invalid gets its
own issue and is compared with nothing. Dates are compared in calendar order (for valid `YYYY-MM-DD`
strings, this is the same as comparing the strings).
- *Extras:* for j ≥ 1, `extra_payments[j].date` is later than `extra_payments[j − 1].date`. Two extras on
  the same date are rejected. A violation is one issue at `loans[i].extra_payments[j].date`.
- *One holiday:* `to` is on or after `from` (a one-day holiday, `from` equal to `to`, is allowed). A
  violation is one issue at `loans[i].payment_holidays[j].to`.
- *Two holidays:* for j ≥ 1, `payment_holidays[j].from` is later than `payment_holidays[j − 1].to`, so
  holidays do not overlap and are in date order. Holidays that touch on one day overlap. A violation is
  one issue at `loans[i].payment_holidays[j].from`.

**No other rule.** Config does not check the new fields against `start_date`, `term_months`,
`payment_day`, `amortisation`, `monthly_payment_ore`, `max_schedule_rows`, a balance or today's date
(config reads no clock). The fields are allowed on both kinds of loan and both forms. There is no bound on
the number of entries or the sum of the amounts beyond the safe-integer rule for each amount. A holiday
whose range contains no payment day is valid.

**Returned value.** Every returned loan has all four fields. The lists keep the input's entries, in the
input's order, unchanged. An absent list and an empty list give the same returned loan. As for the whole
config, the lists and their entries are frozen.

**Meaning** (decided at the T038 interview and specified in `src/loans/SPEC.md` § Dated plan in the
schedule from config, T040; config computes none of it).
Payment days, the first payment and the payment on the balance date `asOf` are as in `src/loans/SPEC.md`
§ Mapping rules and § Row rate rules: row k is the k-th planned payment day after `asOf`.
- An extra goes with the first planned payment day on or after its `date`. An extra dated on a payment day
  goes with that payment. It is paid after that payment's regular payment (T037 rule). Two extras that go
  with the same payment are added together.
- A holiday makes every planned payment day `d` with `from ≤ d ≤ to` a holiday row of its `kind`.
- An extra dated on or before `asOf` is skipped, because the manual balance already includes it. Of a
  holiday, only the payment days after `asOf` become holiday rows.
- *Amended by T040:* for a loan with a term under `"extend"`, payment days up to `asOf` that are inside a
  holiday do not use up `term_months`. Past holidays therefore stay in the list for as long as the loan runs.
- An entry whose payment is beyond the last row of the schedule has no effect (T037 rule).
- `after_extra_payment` and `after_payment_holiday` become the plan's `afterExtra` and `afterHoliday`. For
  an annuity with a fixed payment (`monthly_payment_ore`), they are validated and have no effect (T037).

<a id="actual-sync-options"></a>

### Actual sync options

Specified in T060. These are the instance-config fields that `src/actual-sync/SPEC.md` § Config options
defines: each account may be mapped to an account in Actual, and the `actual` section gets the run
settings of a push. Config validates the fields and returns them. It does not resolve secrets, does not
touch the file system for `work_dir`, and does not build `PushAccountConfig`, `RunOptions` or
`ActualClientOptions`; the composition root (the follow-up push task) does that.

```ts
import type { IsoDate } from "../core/index.js";

/** Where an account goes in Actual: the id of an account the user created there, and the first day pushed (T060). */
export type AccountActualConfig = { readonly account_id: string; readonly start_date: IsoDate };

/** (T002; T060 adds `actual`) A configured account. Fields not shown are unchanged. */
export type AccountConfig = {
  // ...every field of AccountConfig above, unchanged...
  /** The account's place in Actual; absent when the account is not pushed (T060). */
  readonly actual?: AccountActualConfig;
};

/** (T002, T020; T060 adds the last four fields) Settings for Actual Budget. Fields not shown are unchanged. */
export type ActualConfig = {
  // ...server_url, budget_ref and api_key_ref, unchanged...
  /** Most entries one run may delete in one account; a safe integer ≥ 0 (T060). */
  readonly max_deletes_per_account: number;
  /** Absolute path of the directory for the budget copy of a run, returned as written (T060). */
  readonly work_dir: string;
  /** Reference to the password of a budget with end-to-end encryption; absent when the input has none (T060). */
  readonly encryption_password_ref?: SecretRef;
  /** Time limit for one client call in milliseconds; an integer from 1 to 2147483647 (T060). */
  readonly step_timeout_ms: number;
};
```

`src/config/index.ts` exports the type `AccountActualConfig`. No function is added or changed.
`AccountConfig` stays assignable to `PushAccountConfig` of `src/actual-sync` (its type test checks that;
config does not import actual-sync).

#### Validation rules (T060)

All problems are `invalid-schema`, and all are reported together, as everywhere in config. Messages are
fixed and contain no value from the file. Unknown keys are rejected as everywhere.

| Field | Rule | Issue path |
|---|---|---|
| `accounts[i].actual` | optional; an object with exactly the keys `account_id` and `start_date`, both required. When absent, the returned account has no `actual` key | `accounts[i].actual`; a missing or unknown key at `accounts[i].actual.<key>` |
| `accounts[i].actual.account_id` | a non-empty JSON string; no other format rule (any characters, any length) | `accounts[i].actual.account_id` |
| `accounts[i].actual.start_date` | a date as in § Validation rules (`YYYY-MM-DD`, a valid calendar date) | `accounts[i].actual.start_date` |
| `actual.max_deletes_per_account` | required; a safe JSON integer ≥ 0, no upper bound | `actual.max_deletes_per_account` |
| `actual.work_dir` | required; see "Work directory" below | `actual.work_dir` |
| `actual.encryption_password_ref` | optional; a `SecretRef`. When absent, the returned `actual` has no such key | `actual.encryption_password_ref` |
| `actual.step_timeout_ms` | required; a JSON integer from 1 to 2147483647 | `actual.step_timeout_ms` |

Fractions, strings, `null`, booleans and values out of range are rejected for both integers.

**Each Actual account once.** Two accounts must not map to the same Actual account. The check compares the
`account_id` strings exactly (code units, no trimming or case folding), and only those that are valid by
the row above. The first account with an id is not reported. Every later account with the same id gives
one issue at its own `accounts[i].actual.account_id`. The message names the rule and no id.

**Work directory.** The value is a JSON string that meets all of these:
- It is not empty and starts with `/`.
- It has no `..` path segment (a part between two `/`, or after the last one, that is exactly `..`).
  Segments `.` and `...`, a doubled `/` and a trailing `/` are allowed.
- It has no `*` anywhere: the permission model of the library's process would read it as "every path
  with this beginning" (`src/actual-sync/SPEC.md` § Library process).
- It has no whitespace and no control character, as defined for `actual.server_url`: nothing that
  JavaScript's `\s` matches, and nothing in U+0000–U+001F or U+007F–U+009F.

Other characters, non-ASCII ones included, are allowed. The value is returned exactly as written. A value
that breaks several of these rules gives exactly one issue, at `actual.work_dir`; a missing value or a
non-string gives one too.

**No other rule.** Config does not check that `work_dir` exists, is a directory, has mode 0700, is on a
local or memory-backed file system, is outside the repository, or has a `*` in its real path: config reads
no file but the config file, and `openWorkFolder` (T052) and the client (§ Library process) check these at
run time. Config does not compare `start_date` with today (it reads no clock), with another account, or
with a loan. There is no rule between `encryption_password_ref` and the other `*_ref` fields; it may name
the same secret. The one exception, since T162, is `alerts.mail_server.password_ref`, which must name another
secret (§ Alert mail server). An `account_id` is not compared with the app's own account ids. Whether the id exists in
the budget, or the account there is closed, is found at run time (`resolvePushTargets`).

<a id="ingest-fetch-options"></a>

### Ingest fetch options

Specified in T066. These are the instance-config fields that `src/ingest/SPEC.md` § Config options (Schedule,
T064) defines for the scheduled import: an optional lower daily limit in `sync`, and the optional section
`ingest.fetch`. Config validates the fields and returns them. It does not compute a fetch window, compare a
value with a fact, delete a raw response or build `ImportRunInput`; the import run and its composition root
(follow-up ingest tasks) do that.

```ts
/** (T002; T066 adds the last field) When accounts are fetched. */
export type SyncConfig = {
  readonly times: readonly string[];
  readonly timezone: string;
  /** Lowers the number of fetch attempts per account and day; a safe integer ≥ 1; absent when the input has none (T066). */
  readonly max_fetches_per_day?: number;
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

/** (T010; T066 adds `fetch`) Ingest settings. Fields not shown are unchanged. */
export type IngestConfig = {
  // ...every field of IngestConfig above, unchanged...
  /** Absent when the input has none; only the import command needs it (T066). */
  readonly fetch?: IngestFetchConfig;
};
```

`src/config/index.ts` exports the type `IngestFetchConfig`. No function is added or changed.

#### Validation rules (T066)

All problems are `invalid-schema`, and all are reported together, as everywhere in config. Messages are
fixed and contain no value from the file. Unknown keys are rejected as everywhere.

| Field | Rule | Issue path |
|---|---|---|
| `sync.max_fetches_per_day` | optional; a safe JSON integer ≥ 1, no upper bound here. When absent, the returned `sync` has no such key | `sync.max_fetches_per_day` |
| `ingest.fetch` | optional; an object with exactly the three keys below, all required. When absent, the returned `ingest` has no `fetch` key | `ingest.fetch`; a missing or unknown key at `ingest.fetch.<key>` |
| `ingest.fetch.overlap_days` | a JSON integer from 0 to 3650 | `ingest.fetch.overlap_days` |
| `ingest.fetch.first_fetch_days` | a JSON integer from 1 to 3650 | `ingest.fetch.first_fetch_days` |
| `ingest.fetch.raw_retention_days` | a JSON integer from 1 to 3650 | `ingest.fetch.raw_retention_days` |

Fractions, strings, `null`, booleans and values out of range are rejected for all four integers.

The upper bound 3650 (about ten years) is a technical range check. It keeps the import run's date
arithmetic inside valid dates, and it means that raw responses cannot be kept without limit. It is not a
bank's limit.

**No default is filled in.** The default of `sync.max_fetches_per_day` is the fact
`enable_banking.background_fetches_per_day`, which config may not read; the import run applies it. The three
fields of `ingest.fetch` have no default at all. A config without the new fields stays valid, and its
returned value is the same as before T066.

**No other rule.** These combinations load:
- More `sync.times` than `sync.max_fetches_per_day`. The import run refuses them (`too-many-sync-times`),
  so the rule stays in one place and other commands still start.
- A `sync.max_fetches_per_day` above the fact. The import run refuses it (`limit-above-fact`).
- `ingest.fetch.overlap_days` below `ingest.pending_stale_after_days`. It is advised against, because a
  pending item older than the fetch window is never marked as vanished, but config has no warning channel.
- Any relation between the three fields of `ingest.fetch`, and between them and `profiles.<id>.consent_days`.
- `ingest.fetch` without `sync.max_fetches_per_day`, and the other way round.

<a id="balance-check-options"></a>

### Balance check options

Specified in T087. These are the instance-config fields that `src/reconcile/SPEC.md` § Config options (T085)
defines for the balance check: how to read the balances of a bank, and the first day whose balance is used for an
account. Config validates the fields and returns them. It does not build `BalanceCheckRules`, read a stored
balance or decide whether an account can be checked; `balanceCheckRules` in `src/reconcile` does that (T089).

```ts
import type { IsoDate } from "../core/index.js";

/** How to read the balance that the profile's `balance_type` names (T087, `src/reconcile/SPEC.md` § Config options). */
export type BalanceCheckConfig = {
  /** Whether that balance already includes pending items; with true it cannot be checked. */
  readonly includes_pending: boolean;
  /** Whether the bank gives a debt, such as a used credit card, as a negative or a positive balance. */
  readonly sign: "owed_negative" | "owed_positive";
};

/** (T002, T010, T011; T087 adds `balance_check`) Bank-specific behaviour. Fields not shown are unchanged. */
export type BankProfile = {
  // ...every field of BankProfile above, unchanged...
  /** Absent when the input has none; accounts at banks with this profile are then not checked (T087). */
  readonly balance_check?: BalanceCheckConfig;
};

/** (T002, T060; T087 adds `balance_check_from`) A configured account. Fields not shown are unchanged. */
export type AccountConfig = {
  // ...every field of AccountConfig above, unchanged...
  /** First day whose balance the balance check uses; absent when the input has none, which means all (T087). */
  readonly balance_check_from?: IsoDate;
};
```

`src/config/index.ts` exports the type `BalanceCheckConfig`. No function is added or changed.

#### Validation rules (T087)

All problems are `invalid-schema`, and all are reported together, as everywhere in config. Messages are
fixed and contain no value from the file. Unknown keys are rejected as everywhere.

| Field | Rule | Issue path |
|---|---|---|
| `profiles.<id>.balance_check` | optional; an object with exactly the two keys below, both required. When absent, the returned profile has no `balance_check` key | `profiles.<id>.balance_check`; a missing or unknown key at `profiles.<id>.balance_check.<key>` |
| `profiles.<id>.balance_check.includes_pending` | a JSON boolean | `profiles.<id>.balance_check.includes_pending` |
| `profiles.<id>.balance_check.sign` | `"owed_negative"` or `"owed_positive"`, written exactly so | `profiles.<id>.balance_check.sign` |
| `accounts[i].balance_check_from` | optional; a date as in § Validation rules (`YYYY-MM-DD`, a valid calendar date). When absent, the returned account has no such key | `accounts[i].balance_check_from` |

**No default is filled in**, not even for one of the two fields when the other is present: a guessed `sign` would
turn the meaning of a stored amount round. A config without the new fields stays valid, and its returned value is
the same as before T087.

**No other rule.** These combinations load:
- `balance_check` on a profile without `balance_type`, on a profile that only `sb1` banks name and on a profile
  that no bank names. The balance check reports `not-configured` where it cannot use it.
- `includes_pending: true`. The balance check reports `balance-includes-pending`.
- `balance_check_from` on an account whose bank has no profile, or a profile without `balance_check`. It then has
  no effect.
- Any `balance_check_from`, in the past or the future: config reads no clock. It is not compared with
  `accounts[i].actual.start_date` or with a date of another account or a loan.
- Any `sign` with any `amount_sign`, `balance_type` or kind of account. `amount_sign` is about transactions, and
  `sign` is about balances.

<a id="transfer-matching-options"></a>

### Transfer matching options

Specified in T091. This is the instance-config section that `src/reconcile/SPEC.md` § Config options (T086) defines for
transfer matching: how many days may lie between the booking dates of the two sides of a transfer. Config validates
the section and returns it. It does not look for transfers or read a stored record; `findTransfers` in `src/reconcile`
does that (T092).

```ts
/** Settings of transfer matching (T091, `src/reconcile/SPEC.md` § Config options). */
export type ReconcileConfig = {
  /** Most calendar days between the booking dates of the two sides of a transfer; integer 0–31. */
  readonly transfer_match_days: number;
};

/** (T002; T091 adds `reconcile`) The instance config. Fields not shown are unchanged. */
export type InstanceConfig = {
  // ...every field of InstanceConfig above, unchanged...
  /** Absent when the input has none; transfers are then not looked for (T091). */
  readonly reconcile?: ReconcileConfig;
};
```

`src/config/index.ts` exports the type `ReconcileConfig`. No function is added or changed.

#### Validation rules (T091)

All problems are `invalid-schema`, and all are reported together, as everywhere in config. Messages are
fixed and contain no value from the file. Unknown keys are rejected as everywhere.

| Field | Rule | Issue path |
|---|---|---|
| `reconcile` | optional; an object with exactly the key below, which is required. When absent, the returned config has no `reconcile` key | `reconcile`; a missing or unknown key at `reconcile.<key>` |
| `reconcile.transfer_match_days` | a JSON integer from 0 to 31 | `reconcile.transfer_match_days` |

Fractions, strings, `null`, booleans, lists and values out of range are rejected. A JSON number counts by its value, so
`3.0` is the integer 3. A misspelled key gives two issues: one at the unknown key and one at the missing
`reconcile.transfer_match_days`.

The value `0` is valid and means that both sides must have the same booking date. The upper bound 31 is a technical
range check, not a bank's limit, so it is not a fact.

**No default is filled in**, neither for the section nor for the field: the number of days decides which stored records
are shown as one transfer, so it is never guessed. A config without the section stays valid, and its returned value is
the same as before T091. Since T131 the section is required when `planner_baseline` is present (§ Baseline rules).

**No other rule.** These combinations load:
- `reconcile` with one account or none. There is then nothing to match, and the section has no effect.
- `reconcile` without any `balance_check` or `balance_check_from`, and the other way round. The two parts of
  `src/reconcile` do not depend on each other's settings.
- Any relation between `transfer_match_days` and the day counts in `ingest` and `profiles.<id>.pending_match`. Those
  match a pending item with its booking in one account, not two accounts.

<a id="tax-card-interest"></a>

### Tax card interest

Specified in T099. This is the instance-config field that `src/tax/SPEC.md` § Config options (T097) defines for the
tax-card gap: the deductible interest that the tax card for `tax.income_year` counts on. The user of the app types it
in from the card. Config validates the amount and returns it. It does not compute a gap; `taxCardGap` in `src/tax` does
that (a follow-up task).

```ts
/** (T002; T099 adds `card_interest_ore`) The tax settings. Fields not shown are unchanged. */
export type TaxConfig = {
  // ...every field of TaxConfig above, unchanged...
  /** Deductible interest that the tax card for `income_year` counts on; null when unknown or absent, 0 when none (T099). */
  readonly card_interest_ore: Money | null;
};
```

`src/config/index.ts` exports `TaxConfig` already. No function or type is added.

#### Validation rules (T099)

A problem is `invalid-schema`, and all problems are reported together, as everywhere in config. The message is the fixed
one of the other money fields and contains no value from the file. Unknown keys are rejected as everywhere.

| Field | Rule | Issue path |
|---|---|---|
| `tax.card_interest_ore` | optional; `null`, or an amount like `tax.expected_interest_ore`: a JSON integer in øre that is a safe integer ≥ 0 | `tax.card_interest_ore` |

Fractions, strings, negative numbers, booleans, lists, objects and unsafe integers are rejected. So is `-0`, which is not
a core `Money`. There is no upper bound below the largest safe integer.

**The default is null.** When the field is absent, the returned `tax` has the key with the value `null`, so every returned
`tax` has the field. Absent and `null` mean the same: the amount is unknown. `0` is a known amount: the card counts on no
interest. The two are never turned into each other.

A config from before T099 stays valid. Its returned value differs from before in this one key only.

A misspelled key gives one issue, at the unknown key, because the field itself may be absent.

**No other rule.** These combinations load:
- An amount while `tax.expected_interest_ore` is `null`, and the other way round. `src/tax` then gives the gap as unknown.
- An amount above, below or equal to `tax.expected_interest_ore`.
- An amount with either value of `tax.withholding` or `tax.finnmark_zone`, and with any `tax.income_year` and
  `alerts.tax_card_gap_ore`. Config cannot see whether an amount belongs to the year.

<a id="import-age"></a>

### Import age

Specified in T106. This is the instance-config field that `src/alerts/SPEC.md` § Config options (T103) defines for the alert
"import stopped": how many calendar days an account may go without an import before that is an alert. Config validates the
number and returns it. It does not read how far an account is imported or decide whether an alert is due; `importAlerts` in
`src/alerts` does that (T108).

```ts
/** (T002; T106 adds `import_max_age_days`) The alert settings. Fields not shown are unchanged. */
export type AlertsConfig = {
  // ...every field of AlertsConfig above, unchanged...
  /** Most calendar days between the last imported day of an account and today that is not an alert; integer 1–3650; 3 when absent (T106). */
  readonly import_max_age_days: number;
};
```

`src/config/index.ts` exports `AlertsConfig` already. No function or type is added.

#### Validation rules (T106)

A problem is `invalid-schema`, and all problems are reported together, as everywhere in config. Messages are fixed and
contain no value from the file. Unknown keys are rejected as everywhere.

| Field | Rule | Issue path |
|---|---|---|
| `alerts.import_max_age_days` | optional; a JSON integer from 1 to 3650 | `alerts.import_max_age_days` |

Fractions, strings, `null`, booleans, lists, objects and values out of range are rejected. A JSON number counts by its
value, so `5.0` is the integer 5. The bounds are technical range checks, not a bank's limit, so they are not facts.

**The default is 3.** When the field is absent, the returned `alerts` has the key with the value `3`, so every returned
`alerts` has the field and the alert is always on. **No value turns it off**: `0` and `null` are rejected, and are never
read as "off" or as the default.

A config from before T106 stays valid. Its returned value differs from before in this one key only.

A misspelled key gives one issue, at the unknown key, because the field itself may be absent.

**No other rule.** These combinations load:
- A number below, equal to or above any of `alerts.consent_warn_days`. Those count the days before a consent ends.
- Any number with any `sync.times` and `sync.max_fetches_per_day`, and with `ingest.fetch` absent or with any day counts.

<a id="backup-options"></a>

### Backup options

Specified in T117. This is the instance-config section for backups of the store (`src/store/SPEC.md` § Backup and § Restore,
ADR 0022): the directory they go to, and the secret that holds the backup key. Config validates the section and returns it. It
does not write or restore a backup, touch the directory or resolve the reference.

```ts
/** Settings of store backups (T117, `src/store/SPEC.md` § Backup). */
export type BackupConfig = {
  /** Absolute path of the directory for the backups, no `..` segment. */
  readonly dir: string;
  /** Reference to the backup key; never the secret that `store.key_ref` names. */
  readonly key_ref: SecretRef;
};

/** (T002; T117 adds `backup`) The instance config. Fields not shown are unchanged. */
export type InstanceConfig = {
  // ...every field of InstanceConfig above, unchanged...
  /** Absent when the input has none; no backup is then set up (T117). */
  readonly backup?: BackupConfig;
};
```

`src/config/index.ts` exports the type `BackupConfig`. No function is added or changed.

#### Validation rules (T117)

All problems are `invalid-schema`, and all are reported together, as everywhere in config. Messages are fixed and contain no
value from the file. Unknown keys are rejected as everywhere.

| Field | Rule | Issue path |
|---|---|---|
| `backup` | optional; an object with exactly the two keys below, both required. When absent, the returned config has no `backup` key | `backup`; a missing or unknown key at `backup.<key>` |
| `backup.dir` | the rule of `store.tables_dir`: a non-empty string that starts with `/` and has no `..` path segment. Returned as written | `backup.dir` |
| `backup.key_ref` | a `SecretRef`, like every other `*_ref` field | `backup.key_ref` |
| `backup.key_ref` | names another secret than `store.key_ref` | `backup.key_ref` |

**Two keys.** The backup key is a secret of its own, so one secret for both is rejected. The rule compares the two references as
strings. It applies only when both are valid references: a reference that is not valid gives its own issue and no second one. It
applies also when other fields have problems, `backup.dir` included.

Config does not see what is in a secret, so two names whose files hold the same key load. `writeStoreBackup` and
`restoreStoreBackup` refuse such keys with `same-key` (`src/store/SPEC.md` § Backup).

**No default is filled in**, neither for the section nor for a field: where a copy of the store goes, and which key opens it, is
never guessed. A config without the section stays valid, and its returned value is the same as before T117.

A misspelled key gives two issues: one at the unknown key and one at the missing field.

**No other rule.** These combinations load:
- `dir` equal to `store.tables_dir` or `actual.work_dir`, or a directory inside or above one of them.
- `key_ref` equal to any reference other than `store.key_ref` and, since T162, `alerts.mail_server.password_ref` (§ Alert mail
  server). As with `actual.api_key_ref` and `actual.budget_ref`, config does not ask what the other secrets are for.

<a id="baseline-rules"></a>

### Baseline rules

Specified in T131. This is the instance-config section that `src/planner-baseline/SPEC.md` § Config options (T130) defines: the
rules by which stored records become the incomes, fixed costs and spending categories of the planner's baseline, and the first
day from which the records are complete. Config validates the section, fills in its defaults and returns it. It does not read a
stored record or apply a rule; `buildBaseline` in `src/planner-baseline` does that (a follow-up task). What a rule means, and how
a matcher compares, is only there.

```ts
import type { IsoDate } from "../core/index.js";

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

/** A spending category. The order of the rules is kept, because the first rule that fits wins. */
export type CategoryRuleConfig = {
  /** Id of the item in the plan; unique in its list; never `unsorted` for a category. */
  readonly id: string;
  /** Name shown; 1 to 100 UTF-16 code units. */
  readonly label: string;
  /** Non-empty; one matcher that fits is enough. */
  readonly match: readonly RecordMatcherConfig[];
};

/** A fixed monthly cost. */
export type FixedCostRuleConfig = {
  readonly id: string;
  readonly label: string;
  readonly match: readonly RecordMatcherConfig[];
  /** How one monthly amount is made; "average" when absent. */
  readonly monthly: "average" | "newest";
};

/** A net income. */
export type IncomeRuleConfig = {
  readonly id: string;
  readonly label: string;
  readonly match: readonly RecordMatcherConfig[];
  /** How one monthly amount is made; "average" when absent. */
  readonly monthly: "average" | "newest";
  /** Whether the holiday-pay month and the half-tax month are used; "leave-out" when absent. */
  readonly special_months: "leave-out" | "count";
};

/** All fields that are present must fit; at least one of the three texts is present. */
export type RecordMatcherConfig = {
  /** Id of an account with `on_budget: true`. */
  readonly account?: string;
  readonly party_account?: string;
  readonly party_name_contains?: string;
  readonly description_contains?: string;
};

/** (T002; T131 adds `planner_baseline`) The instance config. Fields not shown are unchanged. */
export type InstanceConfig = {
  // ...every field of InstanceConfig above, unchanged...
  /** Absent when the input has none; no baseline is then built from stored data (T131). */
  readonly planner_baseline?: PlannerBaselineConfig;
};
```

`src/config/index.ts` exports the five new types. No function is added or changed.

#### Validation rules (T131)

All problems are reported together, as everywhere in config. They are `invalid-schema`, except the two marked
`invalid-reference`. Messages are fixed and contain no value from the file: a rule can hold the name of a payee or an account
number. Unknown keys are rejected as everywhere. In the paths, `<list>` is `incomes`, `fixed_costs` or `categories`, and `i` and
`j` are indexes.

| Field | Rule | Issue path |
|---|---|---|
| `planner_baseline` | required when `planner_web.stored_baseline` is present (T172, § Stored baseline option), else optional; an object with the four keys below. When absent, the returned config has no such key | `planner_baseline` |
| `from` | required; a date as in § Validation rules | `planner_baseline.from` |
| `<list>` | optional, default `[]`; a list of objects | `planner_baseline.<list>`, or `planner_baseline.<list>[i]` for an entry that is no object |
| rule `id` | required; matches `^[a-z0-9][a-z0-9-]*$` and has at most 64 characters. In `categories` it is not `unsorted` | `planner_baseline.<list>[i].id` |
| rule `id` | unique in its list | the same path, for each repeat and not for the first use |
| rule `label` | required; a string of 1 to 100 UTF-16 code units (`length`), counted as given | `planner_baseline.<list>[i].label` |
| rule `match` | required; a list with at least one entry, each an object | `planner_baseline.<list>[i].match`, or `….match[j]` for an entry that is no object |
| rule `monthly` | only in `incomes` and `fixed_costs`; optional; `"average"` or `"newest"`, default `"average"` | `planner_baseline.<list>[i].monthly` |
| rule `special_months` | only in `incomes`; optional; `"leave-out"` or `"count"`, default `"leave-out"` | `planner_baseline.incomes[i].special_months` |
| matcher | has at least one of the keys `party_account`, `party_name_contains` and `description_contains` | `planner_baseline.<list>[i].match[j]` |
| matcher `party_account` | optional; a string with at least one character other than white space, `.` and `-` | `….match[j].party_account` |
| matcher `party_name_contains`, `description_contains` | optional; a string with at least one character other than white space | `….match[j].<field>` |
| matcher `account` | optional; an account id by its form (`^[a-z0-9][a-z0-9-]*$`) | `….match[j].account` |
| matcher `account` | is the id of an entry of `accounts`: `invalid-reference` | `….match[j].account` |
| matcher `account` | that account does not have `on_budget: false`: `invalid-reference` | `….match[j].account` |
| `planner` | required when `planner_baseline` is present | `planner` |
| `reconcile` | required when `planner_baseline` is present | `reconcile` |

**The three texts.** White space is what JavaScript's `\s` matches. A text without any other character is empty after the
rewriting of `src/planner-baseline/SPEC.md` § How a rule compares, and could never fit. Config repeats this rule because it may
not import that module. A text is returned exactly as written, not rewritten: the comparison does that.

**One problem, one issue.**
- A value that breaks several parts of one row of the table, such as an id that is too long and has a wrong character, gives one issue.
- Only an id that meets its first rule is compared with the others, so a wrong id that is there twice is not also a repeat.
- Only an `account` of the right form is looked up. When the account's `on_budget` is missing or not a boolean, there is
  only the issue at that field.
- A matcher whose only text has a wrong value or type has the issue at the text and none at the matcher.
- A missing `planner` is one issue, also when `planner_web` requires it too (T014).

**The two sections.** Presence of the key `planner_baseline` decides, whatever its value, as for `planner_web`. A `planner` or
`reconcile` that is present with a wrong value has its own issues only. Without `reconcile`, transfers would not be looked for,
and moving money between accounts would count as spending; without `planner` there is no number of months.

**Defaults** are filled in by config: the returned section always has the three lists, every income has `monthly` and
`special_months`, and every fixed cost has `monthly`. `from` has none, because nothing in the app can tell from when the records
are complete. A config without the section and without `planner_web.stored_baseline` (T172) stays valid, and its returned value is
the same as before T131. An absent section is never filled in. Lists, rules and matchers are returned in the order of the input.

A misspelled key gives an issue at the unknown key, and one more at the field that is then missing when that field is required.

**No other rule.** These combinations load:
- A section with no rule at all, or with empty lists. All spending is then without a rule.
- The same id in two of the lists, or equal to the id of a loan, account or bank; and `unsorted` as the id of an income or fixed cost.
- Two rules with the same label or the same matchers, and the same matcher twice in one rule. The first rule that fits wins.
- Any `from`, in the past or the future: config reads no clock. It is not compared with a date of an account or a loan.
- A matcher that also fits the payments of a loan, and any relation to `loans[].detection`.
- The section with or without `planner_web`, and with a `planner_web` that has no `stored_baseline`.

<a id="loan-balance-tolerance"></a>

### Loan balance tolerance

Specified in T142. This is the instance-config field that `src/loans/SPEC.md` § Config options (T127) defines for the comparison of
an entered balance with the forecast: the largest difference that is not called large. It is set per loan. Config validates the
amount and returns it. It compares no balances; `compareLoanBalances` in `src/loans` does that (T143).

```ts
/** (T002, T033, T038; T142 adds `balance_tolerance_ore`) A configured loan. Fields not shown are unchanged. */
export type LoanConfig = {
  // ...every field of LoanConfig above, unchanged...
  /** Largest difference between an entered balance and the forecast that is not called large; Money ≥ 0; ZERO when absent (T142). */
  readonly balance_tolerance_ore: Money;
};
```

`src/config/index.ts` exports `LoanConfig` already. No function or type is added.

#### Validation rules (T142)

A problem is `invalid-schema`, and all problems are reported together, as everywhere in config. The message is the fixed one of the
other money fields and contains no value from the file. Unknown keys are rejected as everywhere.

| Field | Rule | Issue path |
|---|---|---|
| `loans[].balance_tolerance_ore` | optional; an amount like `loans[].fees_per_payment_ore`: a JSON integer in øre that is a safe integer ≥ 0 | `loans[i].balance_tolerance_ore` |

Fractions, strings, `null`, negative numbers, booleans, lists, objects and unsafe integers are rejected. So is `-0`, which is not a
core `Money`. There is no upper bound below the largest safe integer.

**The default is 0.** When the field is absent, the returned loan has the key with the value `0`, so every returned loan has the
field. Absent and `0` mean the same: every difference is large. No value turns the comparison off, and `null` is never read as the
default.

A config from before T142 stays valid. Its returned value differs from before in this one key of each loan only.

A misspelled key gives one issue, at the unknown key, because the field itself may be absent.

**No other rule.** These combinations load:
- Different amounts on different loans, or the field on one loan only.
- The field on any `kind`, `amortisation` or form of loan.
- An amount above `principal_ore` or `monthly_payment_ore`.
- Any relation to `alerts.balance_mismatch_tolerance_ore`, which is about bank accounts and not about loans.

<a id="sb1-route-options"></a>

### SB1 route options

Specified in T154. These are the instance-config fields that `src/adapters/sb1/SPEC.md` § Config options (T133) defines for the SB1 route:
the optional section `adapters.sb1` and the optional field `banks[].bank_key`. Names, types and limits come from there. Config validates
the fields and returns them. It sends nothing, builds no login address and reads no fact.

```ts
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
```

`src/config/index.ts` exports the new type `Sb1Config`. `AdaptersConfig` gets the optional `sb1`, and `BankConfig` the optional `bank_key`
(§ Instance config). No function is added.

#### Validation rules (T154)

All problems are `invalid-schema`, and all are reported together, as everywhere in config. Messages are fixed and contain no value from the
file. Unknown keys are rejected as everywhere.

| Field | Rule | Issue path |
|---|---|---|
| `adapters.sb1` | optional; an object with exactly the five keys below, all required. When absent, the returned `adapters` has no `sb1` key | `adapters.sb1`; a missing or unknown key at `adapters.sb1.<key>` |
| `adapters.sb1.redirect_url` | the whole rule of `adapters.enable_banking.redirect_url` (T011, T028, T030; § Validation rules), with the same fixed messages; returned exactly as written | `adapters.sb1.redirect_url` |
| `adapters.sb1.max_retries` | a JSON integer from 0 to 10 | `adapters.sb1.max_retries` |
| `adapters.sb1.retry_backoff_ms` | a JSON integer from 0 to 60000 | `adapters.sb1.retry_backoff_ms` |
| `adapters.sb1.max_pages` | a JSON integer from 1 to 1000 | `adapters.sb1.max_pages` |
| `adapters.sb1.request_timeout_ms` | a JSON integer from 1 to 600000 | `adapters.sb1.request_timeout_ms` |
| `banks[].bank_key` | optional; a string that matches `^[A-Za-z0-9._-]{1,64}$` as a whole. When absent, the returned bank has no `bank_key` key | `banks[i].bank_key` |
| `banks[].bank_key` on a bank with `adapter` `"enable-banking"` | rejected, whatever its value | `banks[i].bank_key` |

Fractions, strings, `null`, booleans, lists, objects and values out of range are rejected for the four integers. A JSON number counts by its
value, so `3.0` is the integer 3. The upper limits are technical limits of the app, not the bank's, so they are not facts. The four
integers of `adapters.enable_banking` still have no upper limit.

A `bank_key` that breaks its form on an `enable-banking` bank breaks two rules and gives two issues, both at `banks[i].bank_key`. A bank
whose `adapter` is missing or is neither of the two values gives its issue at `banks[i].adapter`, and none about a well-formed `bank_key`.

**No default is filled in**, neither for the section nor for a field. A config from before T154 stays valid, and its returned value is the
same as before.

**No other rule.** These combinations load:
- An `sb1` bank without `adapters.sb1`, without `bank_key`, or without both. A command that needs one of them refuses the bank
  (`src/adapters/sb1/SPEC.md` § Config options).
- `adapters.sb1` when no bank has the adapter `sb1`. The section is then validated all the same.
- `adapters.sb1` with or without `adapters.enable_banking`, which keeps its own rule: it is required when an `enable-banking` bank exists.
- The same `redirect_url` in both sections, or two different ones.
- The same `bank_key` on two `sb1` banks.
- A `redirect_url` with a query parameter `state`, `code` or `error`. The command that starts a login refuses it
  (`src/consent-command/SPEC.md` § The commands for an SB1 bank).

<a id="stored-baseline-option"></a>

### Stored baseline option

Specified in T172. This is the instance-config field that `src/planner-web/SPEC.md` § Config options (T132) defines for the planner
page: the optional object `planner_web.stored_baseline`. Its presence says that the page is to build its baseline from stored data
together with the baseline file. Without it, the page uses the file alone. Names, types, limits and the default come from there. Config
validates the object, fills in the default of its field and returns it. It reads no stored data and decides nothing about age.

The planner page reads the option when it starts (T174, `src/planner-web/SPEC.md` § Baseline from stored data). Nothing else reads it.

```ts
/** (T014, T032; T172 adds `stored_baseline`) Local planner page settings. Fields not shown are unchanged. */
export type PlannerWebConfig = {
  // ...every field of PlannerWebConfig above, unchanged...
  /** Present: the page is to build its baseline from stored data and the baseline file; absent when the input has none (T172). */
  readonly stored_baseline?: {
    /** A loan balance, a card balance on the planner page, or the newest month used, more days old than this is marked as old; integer 1–3650; 45 when absent. */
    readonly old_after_days: number;
  };
};
```

`src/config/index.ts` exports `PlannerWebConfig` already. The type of the field is written inline, so no function or type is added.

#### Validation rules (T172)

All problems are `invalid-schema`, and all are reported together, as everywhere in config. Messages are fixed and contain no value from
the file. Unknown keys are rejected as everywhere.

| Field | Rule | Issue path |
|---|---|---|
| `planner_web.stored_baseline` | optional; an object with at most the key below, so also `{}`. When absent, the returned `planner_web` has no such key | `planner_web.stored_baseline`; an unknown key at `planner_web.stored_baseline.<key>` |
| `planner_web.stored_baseline.old_after_days` | optional; a JSON integer from 1 to 3650, default 45 | `planner_web.stored_baseline.old_after_days` |
| `planner_baseline` | required when the key `planner_web.stored_baseline` is present | `planner_baseline` |

Fractions, strings, `null`, booleans, lists, objects and values out of range are rejected for `old_after_days`. A JSON number counts by
its value, so `45.0` is the integer 45. The limits and the default are choices of the app, not public facts.

**Present or absent.** The key alone turns the option on, and `{}` means the same as `{"old_after_days": 45}`. No value turns it off:
`null` and `false` are rejected, and are never read as "off".

**The section it needs.** Presence of the key decides, whatever its value, as for `planner_web` and `planner_baseline`. So a
`stored_baseline` with a problem of its own and no section `planner_baseline` give two issues. A missing section is one issue, at
`planner_baseline`. `reconcile` is not reported then, because it is `planner_baseline` that needs it (§ Baseline rules). A
`planner_baseline` that is present with a wrong value has its own issues only. When `planner_web` itself is no object, there is no such
key, and the section is not asked for.

**Defaults.** Only `old_after_days` is filled in, and only when the object is there. A config without the object stays valid, and its
returned value is the same as before T172.

A misspelled key gives one issue, at the unknown key, because both keys may be absent. A misspelled `stored_baseline` does not ask for
the section.

**No other rule.** These combinations load:
- A `planner_baseline` without rules, or with any `from`.
- Any number with any `planner.past_spending_months` or `alerts.import_max_age_days`.
- The object with or without the other optional fields of `planner_web`. `baseline_path_ref` stays required.
- `planner_baseline` without the object. The section alone changes nothing on the page.

<a id="alert-mail-server"></a>

### Alert mail server

Specified in T162. This is the optional object `alerts.mail_server` that `src/alerts/SPEC.md` § Config options (T161, ADR 0025) defines: the one
mail submission server that sends the alerts. Names, types and rules come from there, except the rule "a secret of its own" below. Config
validates the object and returns it. It does not resolve the password, look up the host or connect to it; `sendAlertMail` in `src/alerts`
(T163) and the alert command (a follow-up task there) do that.

```ts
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

/** (T002, T106; T162 adds `mail_server`) The alert settings. Fields not shown are unchanged. */
export type AlertsConfig = {
  // ...every field of AlertsConfig above, unchanged...
  /** Absent when the input has none; the app can then send no alert (T162). */
  readonly mail_server?: MailServerConfig;
};
```

`src/config/index.ts` exports the new type `MailServerConfig`. No function is added or changed.

#### Validation rules (T162)

All problems are `invalid-schema`, and all are reported together, as everywhere in config. Messages are fixed and contain no value from the
file. Unknown keys are rejected as everywhere.

| Field | Rule | Issue path |
|---|---|---|
| `alerts.mail_server` | optional; an object with exactly the five keys below, all required. When absent, the returned `alerts` has no such key | `alerts.mail_server`; a missing or unknown key at `alerts.mail_server.<key>` |
| `alerts.mail_server.host` | a *mail host name*, see below | `alerts.mail_server.host` |
| `alerts.mail_server.port` | a JSON integer from 1 to 65535 | `alerts.mail_server.port` |
| `alerts.mail_server.user` | a string of 1 to 254 characters, each from U+0021 to U+007E | `alerts.mail_server.user` |
| `alerts.mail_server.from` | a *sender address*, see below | `alerts.mail_server.from` |
| `alerts.mail_server.password_ref` | a `SecretRef`, like every other `*_ref` field | `alerts.mail_server.password_ref` |
| `alerts.mail_server.password_ref` | names a secret of its own, see below | `alerts.mail_server.password_ref` |

**Mail host name.** At least two labels, joined by dots, and at most 253 characters in all. Each label has 1 to 63 characters from
`[a-z0-9-]` and does not start or end with `-`. The last label is not only digits. So an IP address, `localhost`, upper case, a port, a scheme,
a trailing dot and white space are rejected. This is stricter than a host in `planner_web.allowed_hosts`.

**Sender address.** At most 254 characters in all: 1 to 64 characters from `A–Z a–z 0–9` and ``. ! # $ % & ' * + / = ? ^ _ ` { | } ~ -``, one
`@`, and a mail host name whose letters may also be upper case. There is no rule about where dots may be before the `@`. So a display name,
`<`, `>`, quotes, white space and non-ASCII characters are rejected. `alerts.to` keeps its own rule.

These are the rules of `src/alerts/SPEC.md` § Input. Config repeats them because it may not import that module. A value that breaks several
parts of one row gives one issue. Every value is returned exactly as written. The numbers are technical limits of the app and of the
protocols, not rates, limits or tax values in the sense of `data/`, so they are not facts.

**A secret of its own.** The password is sent to a server outside the app. If `password_ref` named the secret of another field, a key of the
store or a login of a bank would be sent there. So `password_ref` must differ from every other reference in the config: each
`banks[].credentials_ref`, `actual.budget_ref`, `actual.api_key_ref`, `actual.encryption_password_ref`, `store.path_ref`, `store.key_ref`,
`backup.key_ref` and `planner_web.baseline_path_ref`. The references are compared as strings, and only valid ones: a `password_ref` that is not
valid gives its own issue and no second one. Equal to one or to several of them, it gives one issue. The rule applies also when other fields
have problems. Config does not see what is in a secret, so two names whose files hold the same text load.

**Older rules that this limits.** Each of them says so at its own place since T162:
- `actual.encryption_password_ref` (T060) and `backup.key_ref` (T117) may name the secret of another field as before, but not the one that
  `password_ref` names. The issue is at `password_ref`.
- Two T117 invariants, on the names of the two keys and on `store.path_ref`, hold as long as `password_ref` is not equal to a reference in them.

Without `mail_server` all of them hold as before. Their approved tests use no `mail_server`, so none of them changes. Between two references
of which neither is `password_ref`, T162 adds no rule: `actual.api_key_ref` and `actual.budget_ref` may still name one secret (T020).

**All or nothing.** A missing field is an issue at that field. `null` and `{}` are rejected, and are never read as "no mail server".

**No default is filled in**, neither for the object nor for a field. The port has to be written, because servers differ. A config without the
object stays valid, and its returned value is the same as before T162. What the alert command then does is in `src/alerts/SPEC.md` § What the
alert command does with it.

**No way around TLS.** No field allows STARTTLS, plain text, an unchecked certificate, another certificate authority or a sending without a
login. A key that looks like one, such as `secure`, `starttls` or `reject_unauthorized`, is rejected as unknown. So is `password`: a password
has no place in the config.

A misspelled key gives two issues: one at the unknown key and one at the missing field. A misspelled `mail_server` gives one, at the unknown
key, because the object may be absent.

**No other rule.** These combinations load:
- `from`, `user` and `alerts.to` that are equal, or `from` and `host` with different domains.
- Any port in the range, also one on which mail servers usually start without encryption. The app only speaks TLS from the first byte, so a
  wrong port sends nothing unencrypted.
- A `user` so long that it and the password together break the limit of `src/alerts/SPEC.md` § Input. Config does not see the password.

<a id="tax-projection"></a>

### Tax projection

Specified in T207. These are the fields that `src/tax/SPEC.md` § Config options (T157) defines for the projection of a year's tax: the optional
object `tax.projection` with the amounts that the user of the app expects, and, per loan, the optional `own_interest_percent`. Names, types,
limits and defaults come from there. Config validates the fields and returns them. It projects no tax and reads no loan interest; `projectTax`
in `src/tax` and the part that reads the stored interest do that (follow-up tasks there).

```ts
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

/** (T002, T099; T207 adds `projection`) The tax settings. Fields not shown are unchanged. */
export type TaxConfig = {
  // ...every field of TaxConfig above, unchanged...
  /** Null when null or absent: no projection is made (T207). */
  readonly projection: TaxProjectionConfig | null;
};

/** (T002, T033, T038, T142; T207 adds `own_interest_percent`) A configured loan. Fields not shown are unchanged. */
export type LoanConfig = {
  // ...every field of LoanConfig above, unchanged...
  /** The share of the loan's interest that the user of the app deducts, 0 to 1 as a Rate; null when null or absent: unknown (T207). */
  readonly own_interest_percent: Rate | null;
};
```

`src/config/index.ts` exports the new type `TaxProjectionConfig`. No function is added or changed.

#### Validation rules (T207)

All problems are `invalid-schema`, and all are reported together, as everywhere in config. Messages are fixed and contain no value from the
file. Unknown keys are rejected as everywhere.

| Field | Rule | Issue path |
|---|---|---|
| `tax.projection` | optional; `null`, or an object with exactly the four keys below, all required | `tax.projection`; a missing or unknown key at `tax.projection.<key>` |
| `tax.projection.as_of` | a valid calendar date `YYYY-MM-DD`, like every other date in config; not `null` | `tax.projection.as_of` |
| `tax.projection.monthly_wages_ore` | `null`, or an amount like `tax.expected_interest_ore`: a JSON integer in øre that is a safe integer ≥ 0 | `tax.projection.monthly_wages_ore` |
| `tax.projection.holiday_month_wages_ore` | the same | `tax.projection.holiday_month_wages_ore` |
| `tax.projection.holiday_pay_base_ore` | the same | `tax.projection.holiday_pay_base_ore` |
| `loans[].own_interest_percent` | optional; `null`, or a decimal string in percent from 0 to 100, both included, by the rule of `planner.savings.percent` | `loans[i].own_interest_percent` |

In the amounts, fractions, strings, negative numbers, `-0`, booleans, lists, objects and unsafe integers are rejected. There is no upper bound
below the largest safe integer. The share is parsed with core `parsePercent`, so a JSON number, a sign, an exponent, a `%`, white space and more
than 18 decimals are rejected.

**The two defaults are null.** When `projection` or a loan's `own_interest_percent` is absent, the returned object has the key with the value
`null`. So every returned `tax` and every returned loan has its key, and absent and `null` mean the same. A missing share is unknown. It is never
read as 100, because the app cannot see who deducts the interest of a loan. `"0"` is a known share.

**No default inside the object.** An unknown amount is written as `null`. A missing one is an issue at that field, so a forgotten amount is never
taken for an unknown one. `{}` gives four issues. `null` and `0` are never turned into each other.

A config from before T207 stays valid. Its returned value differs from before in these two keys only.

A misspelled key in `tax.projection` gives two issues: one at the unknown key and one at the missing field. A misspelled `projection` or
`own_interest_percent` gives one, at the unknown key, because the field itself may be absent.

The limit of 100 is the whole of a share. It is not a rate, limit or tax value in the sense of `data/`, so it is not a fact.

**No other rule.** These combinations load:
- `as_of` in any year, before or after `tax.income_year`, and in the future. Config has no clock.
- `holiday_month_wages_ore` above `monthly_wages_ore`, and any relation between two of the amounts.
- Any of the amounts as `null`, also all three.
- The object with any value of the other fields of `tax`. Config cannot see whether the amounts belong to the year.
- Different shares on different loans, a share on one loan only, and a share on any `kind`, `amortisation` or form of loan. Two shares need not
  add up to anything, because each belongs to another loan.
- A share with or without `tax.projection` and `tax.expected_interest_ore`.

## Acceptance criteria

### Instance config (T002)

- [ ] `config/example.json` loads with `loadConfig` and returns `ok: true` (it is updated to this schema: `tax_card_gap_ore`, `loans[].kind` + `amortisation`, no `sync.times_per_day`).
- [ ] `loadConfig` on a missing file returns one `not-found` issue; a directory or unreadable file returns `unreadable`; malformed JSON returns `invalid-json`; JSON with comments or trailing commas returns `invalid-json`.
- [ ] `configPathFromEnv` returns the value of `FINANCE_CONFIG`; unset or empty returns a `not-configured` issue; it never returns the example path or any default.
- [ ] A config with several independent problems returns all of them in one error (e.g. three broken fields → at least three issues, each with the right `path`).
- [ ] An unknown key at any level returns `invalid-schema` with the key's path; `_comment` and `_synthetic` are accepted only at the top level.
- [ ] `version` other than `1` is rejected.
- [ ] A money field given as a fraction, a string, a negative number or an unsafe integer is rejected; `principal_ore: 0` and `monthly_payment_ore: 0` are rejected.
- [ ] A rate given as a JSON number, an empty string, a negative or a non-decimal string is rejected; `"5.25"` parses to the same `Rate` as core `parsePercent("5.25")`.
- [ ] A secret field holding anything other than `secret:<name>` (e.g. an inline token or `secret:` with uppercase or empty name) is rejected.
- [ ] No issue `message` contains any string or number value taken from the input file (checked with distinctive synthetic values in every field type, including a fake inline secret and invalid JSON text).
- [ ] Duplicate ids in `banks`, `accounts` or `loans`, and ids not matching the id pattern, are rejected.
- [ ] `invalid-reference` is returned for a bank profile not in `profiles`, an account whose bank does not exist, and a loan whose `detection.from_account` does not exist.
- [ ] Loan rules: neither `monthly_payment_ore` nor the full principal/term/start set is rejected; `detection` without any matcher is rejected; `amortisation` outside `annuity`/`serial` is rejected; `fees_per_payment_ore` defaults to `ZERO`.
- [ ] Tax rules: `table` without `table_number`, `percent` without `withholding_percent`, and either with the other's field are rejected.
- [ ] Sync rules: unsorted, duplicate or malformed times, an empty list, and an unknown time zone are rejected.
- [ ] Invalid dates (e.g. `2026-02-30`), `payment_day` 0 or 32, `consent_days` 0 and an empty `consent_warn_days` are rejected.
- [ ] `actual.server_url` with `http:` and a host other than `localhost`, or a relative URL, is rejected.
- [ ] The returned config is deeply frozen (assigning to a nested field throws in strict mode).
- [ ] `formatConfigIssues` prints one line per issue as `<file>: <path>: <message>`.
- [ ] `src/config` reads only the file passed to `loadConfig`, never writes, and imports only `src/core/index.ts` (checked by test or lint rule).
- [ ] Everything above is exported from `src/config/index.ts`.

### Store tables directory (T009)

- [ ] `store.tables_dir` is optional. When present it must be an absolute path (it starts with `/`)
      with no `..` segment; a relative path, `..`, an empty string or a non-string is rejected with
      `invalid-schema` at `store.tables_dir`.
- [ ] `config/example.json` carries `store.tables_dir` with a synthetic value and still loads with
      `ok: true`; a config without it also loads.

<a id="ingest-matching"></a>

### Ingest matching options (T010)

- [ ] M1 `config/example.json` loads with `ok: true`. It carries an `ingest` section with all three
      fields, a profile with `pending_match`, and a profile with `pending_has_stable_id: true` and
      `stable_id_field`. The returned config holds these values unchanged.
- [ ] M2 A config without `ingest` returns `invalid-schema` at `ingest`. Removing any one of
      `pending_match_window_days`, `pending_amount_tolerance_ore` or `pending_stale_after_days`
      returns `invalid-schema` at `ingest.<field>`.
- [ ] M3 `ingest.pending_match_window_days` and `ingest.pending_amount_tolerance_ore` accept `0`;
      `ingest.pending_stale_after_days` accepts `1` and rejects `0`. All three reject `-1`, a
      fraction (`2.5`), a string (`"5"`), `null` and an unsafe integer (`2**53`), each at its own path.
- [ ] M4 An unknown key inside `ingest` or inside `profiles.<id>.pending_match` returns
      `invalid-schema` at that key's path.
- [ ] M5 `pending_match` is optional. A profile without it loads, and the returned profile has no
      `pending_match` key. A profile with only `window_days`, or only `amount_tolerance_ore`, loads.
      `pending_match: {}` returns `invalid-schema` at `profiles.<id>.pending_match`. `window_days` and
      `amount_tolerance_ore` follow the M3 rules for window and tolerance (`0` accepted; `-1`, fraction,
      string, `null` and unsafe integer rejected at `profiles.<id>.pending_match.<field>`).
- [ ] M6 `pending_has_stable_id: true` without `stable_id_field` returns `invalid-schema` at
      `profiles.<id>.stable_id_field`. `pending_has_stable_id: false` with a `stable_id_field` returns
      `invalid-schema` at the same path. `true` with `stable_id_field: "entry_reference"` loads, and
      the returned profile carries the value; `false` without it loads, and the returned profile has
      no `stable_id_field` key.
- [ ] M7 `stable_id_field` as `""`, `null`, a number or a list is rejected at
      `profiles.<id>.stable_id_field`.
- [ ] M8 No cross-field check: `pending_stale_after_days: 1` with `pending_match_window_days: 30`,
      and with a profile override `window_days: 30`, loads with `ok: true`. Large safe integers (e.g.
      `100000` days, `1000000000` øre) load too.
- [ ] M9 Problems in the new fields are reported together with others: a config missing
      `ingest.pending_stale_after_days`, with `pending_match: {}` in one profile and a missing
      `stable_id_field` in another returns at least those three issues, each at its path.
- [ ] M10 No issue `message` contains a value from the new fields. Checked with distinctive
      synthetic values that fail validation, e.g. `stable_id_field: "zz-distinct-field-zz"` under
      `pending_has_stable_id: false`, and `pending_stale_after_days: 987654.5`.
- [ ] M11 The returned `ingest` object and each returned `pending_match` object are frozen.
- [ ] M12 `IngestConfig` and `PendingMatchOverride` are exported from `src/config/index.ts`;
      `InstanceConfig.ingest`, `BankProfile.stable_id_field` and `BankProfile.pending_match` have the
      types in §Public API (type-level test).

<a id="enable-banking-options"></a>

### Enable Banking options (T011)

The tests phase updates the shared fixture `fixtures/config/valid.json`. Its `enable-banking` bank
gets `aspsp`, that bank's profile gets `balance_type`, and the fixture gets `adapters.enable_banking`,
all with synthetic values. The existing T002 and T010 tests then pass unchanged, except the setup of
the T002 AC12 test "profile: null needs no entry in profiles", which makes `banks[1]` an `sb1` bank
because of E7. "EB bank" below means
a bank with `adapter: "enable-banking"`.

- [ ] E1 `config/example.json` and `fixtures/config/valid.json` load with `ok: true`. Each carries
      `adapters.enable_banking` with all five fields, an EB bank with `aspsp`, and `balance_type` on
      that bank's profile. The returned config holds these values unchanged.
- [ ] E2 With an EB bank present: a config without `adapters`, and a config with `adapters: {}`, each
      return `invalid-schema` at `adapters.enable_banking`. With no EB bank (the EB bank removed along
      with its accounts), the config loads in three forms: without `adapters` (the returned config
      has `adapters` equal to `{}`), with `adapters: {}`, and with a full `adapters.enable_banking`
      (returned unchanged).
- [ ] E3 Removing any one of `redirect_url`, `max_retries`, `retry_backoff_ms`, `max_pages` or
      `request_timeout_ms` returns `invalid-schema` at `adapters.enable_banking.<field>`. An unknown
      key inside `adapters`, inside `adapters.enable_banking` or inside `banks[i].aspsp` returns
      `invalid-schema` at that key's path.
- [ ] E4 `max_retries` and `retry_backoff_ms` accept `0`. `max_pages` and `request_timeout_ms` accept
      `1` and reject `0`. All four reject `-1`, `2.5`, `"5"`, `null` and `2**53`, each at its own path,
      and accept `1000000`.
- [ ] E5 `redirect_url` accepts `"https://app.example/consent/callback"`,
      `"https://app.example/cb?x=1"` and `"http://localhost:8080/cb"`. It rejects
      `"http://app.example/cb"`, `"/consent/callback"`, `""`, `"ftp://app.example/cb"`,
      `"https://app.example/cb#top"`, `"https://user:pw@app.example/cb"`, `"https://user@app.example/cb"`,
      `42` and `null`, each at `adapters.enable_banking.redirect_url`.
- [ ] E6 An EB bank without `aspsp`, and an `sb1` bank with `aspsp`, each return `invalid-schema` at
      `banks[i].aspsp`. `aspsp.name` as `""`, `null` or a number is rejected at `banks[i].aspsp.name`.
      `aspsp.country` as `"no"`, `"NOR"`, `"N"`, `""` or `47` is rejected at `banks[i].aspsp.country`.
      `"NO"`, `"SE"` and `"ZZ"` are accepted (format only). A missing `name` or `country` is reported
      at `banks[i].aspsp.name` or `banks[i].aspsp.country`; an `aspsp` that is not an object at
      `banks[i].aspsp`.
- [ ] E7 An EB bank with `profile: null` returns `invalid-schema` at `banks[i].profile`. An `sb1` bank
      with `profile: null` still loads. An EB bank naming a missing profile still returns
      `invalid-reference` at `banks[i].profile`.
- [ ] E8 A profile named by an EB bank without `balance_type` returns `invalid-schema` at
      `profiles.<id>.balance_type`, exactly once when two EB banks name it. A profile named only by
      `sb1` banks, or by no bank, loads with or without `balance_type`. Without it the returned
      profile has no `balance_type` key. `"ITAV"` is accepted and returned unchanged. `""`, `null`, a
      number and a list are rejected at `profiles.<id>.balance_type`.
- [ ] E9 The new problems are reported together. A config whose EB bank has no `aspsp`, with
      `adapters.enable_banking.max_pages: 0` and with `balance_type: ""` in a profile, returns at least
      those three issues, each at its path.
- [ ] E10 No issue `message` contains a value from the new fields. This is checked with distinctive
      synthetic values that fail validation, for example `redirect_url:
      "http://zz-distinct-host-zz.example/cb"`, `aspsp.country: "zzq"`, an `sb1` bank with
      `aspsp.name: "ZZ-DISTINCT-BANK-ZZ"`, and `max_retries: 987654.5`.
- [ ] E11 The returned `adapters` object, `adapters.enable_banking` and each `aspsp` object are frozen.
- [ ] E12 `AspspConfig`, `AdaptersConfig` and `EnableBankingConfig` are exported from
      `src/config/index.ts`. `InstanceConfig.adapters`, `BankConfig.aspsp` and `BankProfile.balance_type`
      have the types in §Public API (type-level test). Since T154 `AdaptersConfig` has two optional
      fields, `enable_banking` and `sb1` (SO1).

<a id="planner-options"></a>

### Planner options (T014)

The tests phase adds a `planner` section and a `planner_web` section, with synthetic values, to the
shared fixture `fixtures/config/valid.json`. The existing T002, T010 and T011 tests then pass
unchanged. "Page config" below means a config with `planner_web` present. IPv4 values use the
documentation range `192.0.2.0/24` only.

- [ ] PL1 `config/example.json` and `fixtures/config/valid.json` load with `ok: true`. Each carries
      `planner` with `savings` and `past_spending_months`, and `planner_web` with all five fields.
      The returned config holds these values unchanged; `planner.savings.percent` (when the kind is
      `percent`) equals `parsePercent` of the file's string by `rateEquals`.
- [ ] PL2 A config with neither `planner` nor `planner_web` loads, and the returned config has no
      `planner` key and no `planner_web` key. A config with `planner` and no `planner_web` loads. A
      page config without `planner` returns `invalid-schema` at `planner`.
- [ ] PL3 `savings: {"kind": "amount", "monthly_ore": 400000}` loads and is returned unchanged.
      `savings: {"kind": "percent", "percent": "10"}` loads. `amount` without `monthly_ore`, and
      `percent` with `monthly_ore`, each return `invalid-schema` at `planner.savings.monthly_ore`.
      `percent` without `percent`, and `amount` with `percent`, each return `invalid-schema` at
      `planner.savings.percent`. A missing `kind`, `"fixed"`, `null` and `1` are rejected at
      `planner.savings.kind`. `planner` without `savings` is rejected at `planner.savings`; `savings`
      that is not an object at `planner.savings`.
- [ ] PL4 `planner.savings.monthly_ore` accepts `0` and `1000000000`. It rejects `-1`, `2.5`, `"5"`,
      `null` and `2**53`, each at `planner.savings.monthly_ore`.
- [ ] PL5 `planner.savings.percent` accepts `"0"`, `"10"`, `"12.5"` and `"100"`. It rejects
      `"100.01"`, `"150"`, `"-1"`, `""`, `"abc"`, `10` (a number) and `null`, each at
      `planner.savings.percent`.
- [ ] PL6 Without `past_spending_months` the returned `planner.past_spending_months` is `6`. It
      accepts `1` and `100000`, and rejects `0`, `-1`, `2.5`, `"6"`, `null` and `2**53`, each at
      `planner.past_spending_months`.
- [ ] PL7 A `planner_web` with only `baseline_path_ref` loads, and the returned `planner_web` has
      `port` 8790, `allowed_hosts` `[]`, `session_idle_minutes` 30 and `cookie_secure` false. Without
      `baseline_path_ref` it returns `invalid-schema` at `planner_web.baseline_path_ref`;
      `"abc123token"`, `"secret:"`, `"secret:Upper"`, `42` and `null` are rejected at the same path.
- [ ] PL8 `port` accepts `1024`, `8790` and `65535`, and rejects `1023`, `0`, `65536`, `-1`, `8790.5`,
      `"8790"` and `null` at `planner_web.port`. `session_idle_minutes` accepts `1` and `1440`, and
      rejects `0`, `1441`, `2.5`, `"30"` and `null` at `planner_web.session_idle_minutes`.
      `cookie_secure` accepts `true` and `false`, and rejects `"true"`, `1` and `null` at
      `planner_web.cookie_secure`.
- [ ] PL9 `allowed_hosts` accepts `[]`, `["planner.example"]`, `["planner.example:8443"]`,
      `["localhost"]`, `["192.0.2.10"]`, `["192.0.2.10:8790"]`, `["a-b.example", "c.example"]` and
      `["planner.example", "planner.example:8790"]`, each returned unchanged. Each of these entries,
      put at index 1 after a valid entry, is rejected at `planner_web.allowed_hosts[1]`: `""`,
      `"Planner.example"`, `"https://planner.example"`, `"planner.example/"`,
      `"planner.example/path"`, `"planner.example?x=1"`, `"planner.example#x"`,
      `"user@planner.example"`, `" planner.example"`, `"planner.example:"`, `"planner.example:0"`,
      `"planner.example:65536"`, `"planner.example:080"`, `"[::1]"`, `"[fd00::1]:8790"`,
      `"-bad.example"`, `"bad-.example"`, `"a..example"`, `"planner.example."`, a label of 64
      characters, a name of 254 characters, `"192.0.2.256"` (a part above 255), `192.0.2.10` with a
      leading zero added to its last part, `"192.0.2"` (three all-digit parts), `42` and `null`.
      `["planner.example", "planner.example"]` is rejected at `planner_web.allowed_hosts[1]`.
      `allowed_hosts: "planner.example"` (not a list) is rejected at `planner_web.allowed_hosts`.
- [ ] PL10 An unknown key inside `planner`, `planner.savings` or `planner_web` returns
      `invalid-schema` at that key's path.
- [ ] PL11 The new problems are reported together. A page config with
      `planner.past_spending_months: 0`, `planner_web.port: 80` and
      `planner_web.allowed_hosts: ["Bad.Example"]` returns at least those three issues, each at its
      path.
- [ ] PL12 No issue `message` contains a value from the new fields. This is checked with distinctive
      synthetic values that fail validation, for example `baseline_path_ref: "zz-distinct-token-zz"`,
      `allowed_hosts: ["ZZ-DISTINCT-HOST-ZZ"]`, `percent: "987.5"` and
      `past_spending_months: 987654.5`.
- [ ] PL13 The returned `planner`, `planner.savings`, `planner_web` and `planner_web.allowed_hosts`
      are frozen.
- [ ] PL14 `PlannerConfig`, `SavingsTargetConfig` and `PlannerWebConfig` are exported from
      `src/config/index.ts`. `InstanceConfig.planner` and `InstanceConfig.planner_web` have the types
      in §Public API (type-level test).

<a id="server-url-and-keys"></a>

### Server URL and keys (T020)

Public API: no change. `ActualConfig` keeps its type. `safeKey` stays internal to `src/config` and is
tested only through `parseConfig` and `formatConfigIssues`. The tests phase adds to the existing
tests and fixtures and does not edit the approved T002 AC9 and AC17 tests. Every case starts from
`fixtures/config/valid.json` with one field changed. "Rejected" means `ok: false` with an
`invalid-schema` issue at `actual.server_url`. All hosts are `*.example` or `localhost`.

- [ ] U1 `actual.server_url` accepts each of these, and the returned value equals the input string
      exactly: `"https://actual.example"`, `"https://actual.example/"`,
      `"https://actual.example:5006"`, `"https://actual.example:5006/budget"`,
      `"https://actual.example/budget/"`, `"https://actual.example/a%20b"`,
      `"https://Actual.Example"`, `"https://localhost:5006"`, `"http://localhost"`,
      `"http://localhost/"`, `"http://localhost:5006"` and `"http://localhost:5006/budget"`.
- [ ] U2 A query, fragment or user info, even an empty one, is rejected:
      `"https://actual.example/?"`, `"https://actual.example?x=1"`, `"https://actual.example/#"`,
      `"https://actual.example/#top"`, `"https://u@actual.example"`, `"https://u:pw@actual.example"`,
      `"https://:pw@actual.example"`, `"https://@actual.example"`, `"https://actual.example/a@b"` and
      `"http://localhost:5006/?x=1"`.
- [ ] U3 Whitespace or a control character anywhere is rejected: a leading space, a trailing space,
      a space inside the path, a tab inside the path, a trailing `\n`, a trailing `\r\n`, U+0000
      inside the path, U+007F inside the path, U+00A0 (no-break space) at the end, and U+2028 at the
      end, each added to `"https://actual.example/budget"`.
- [ ] U4 A wrong prefix is rejected: `"HTTPS://actual.example"`, `"Https://actual.example"`,
      `"https:actual.example"`, `"https:/actual.example"`, `"https:///actual.example"`,
      `"https://actual.example\\budget"` (one backslash), `"https:\\\\actual.example"` (two
      backslashes), `"//actual.example"`, `"actual.example"`, `"/relative/path"`, `""`,
      `"ftp://actual.example"` and `"wss://actual.example"`.
- [ ] U5 Plain `http` to any host but `localhost`, written exactly so, is rejected:
      `"http://actual.example"`, `"http://actual.example:5006"`, `"http://127.0.0.1:5006"`,
      `"http://[::1]:5006"`, `"http://localhost.:5006"`, `"http://localhost.example"`,
      `"http://localhostx:5006"`, `"http://LOCALHOST:5006"` and `"http://Localhost"`.
- [ ] U6 A missing `actual.server_url`, and the values `42`, `null`, `true`,
      `["https://actual.example"]` and `{}`, are each rejected.
- [ ] U7 A value that breaks several rules at once, `" HTTP://u@actual.example/?#"`, gives exactly one
      issue in total for the otherwise valid config, at `actual.server_url`.
- [ ] U8 No issue `message`, and no line of `formatConfigIssues`, contains a value from a rejected
      `server_url`. Checked with distinctive synthetic values:
      `"https://zz-distinct-user-zz@actual.example"`, `"https://actual.example/?zz-distinct-query-zz"`
      and `"http://zz-distinct-host-zz.example"`.
- [ ] U9 `adapters.enable_banking.redirect_url` keeps its T011 rule: `"https://app.example/cb?x=1"`
      is still accepted. The T011 E5 tests pass unchanged. (T028 later tightens that rule, see below;
      this case keeps its outcome.)
- [ ] A1 A missing `actual.api_key_ref` returns `invalid-schema` at `actual.api_key_ref`, and a
      missing `actual.budget_ref` at `actual.budget_ref`. `"abc123token"`, `"secret:"`,
      `"secret:Upper"`, `"secret:under_score"`, `""`, `42` and `null` are each rejected at
      `actual.api_key_ref`. `"secret:actual-api-key"` is accepted and returned unchanged.
- [ ] A2 `actual.api_key_ref` and `actual.budget_ref` both set to `"secret:actual-shared"` load with
      `ok: true`, because there is no rule between them. With `api_key_ref: "zz-distinct-apikey-zz"`,
      no issue `message` or `formatConfigIssues` line contains `zz-distinct-apikey-zz`.
- [ ] K1 An unknown key inside `actual` whose name is plain is shown as it is: the key
      `"zz_extra-key.1"` gives an `invalid-schema` issue at `actual.zz_extra-key.1`. A key of exactly
      64 `a` characters gives an issue at `actual.` followed by those 64 characters.
- [ ] K2 Each of these unknown keys inside `actual` gives an `invalid-schema` issue at
      `actual.<unprintable key>`, and no issue `path` or `message` contains the key's text (except
      the literal key `"<unprintable key>"`, whose text is the placeholder): 65 `a` characters,
      `"bad key"`, `"x\nf.json: forged: line"`, `""`, `"nøkkel"`, `"a:b"`, `"a/b"`, `"a\"b"` and
      `"<unprintable key>"`. Two such keys in one object give at least one issue at that path.
- [ ] K3 The placeholder is used at every level. The unknown key `"bad key"` at the top level gives an
      issue at `<unprintable key>`, inside `banks[0]` at `banks[0].<unprintable key>`, and inside
      `adapters.enable_banking` at `adapters.enable_banking.<unprintable key>`. A `profiles` entry
      under the key `"Bad Key"` (a copy of a valid profile) gives at least one issue at
      `profiles.<unprintable key>`, and no issue `path` contains `Bad Key`.
- [ ] K4 A key cannot forge a line. For a config whose only problem is the unknown key
      `"x\nf.json: forged: line"` inside `actual`, `formatConfigIssues` returns as many lines as
      there are issues, and its output does not contain `forged`.

<a id="redirect-url"></a>

#### Redirect URL (T028)

Public API: no change. `EnableBankingConfig` keeps its type, and the checks are tested only through
`parseConfig` and `formatConfigIssues`. The tests phase adds tests and does not edit approved ones.
Every case starts from `fixtures/config/valid.json` with one field changed. "Rejected" means
`ok: false` with an `invalid-schema` issue at `adapters.enable_banking.redirect_url`. All hosts are
`*.example` or `localhost`, apart from the loopback addresses in R6. The key-name criteria for
`src/facts` are in `src/facts/SPEC.md` § Key names in issue paths.

- [ ] R1 `redirect_url` accepts each of these, and the returned value equals the input string exactly:
      `"https://app.example"`, `"https://app.example/"`, `"https://app.example/consent/callback"`,
      `"https://app.example:8443/cb"`, `"https://App.Example/cb"`, `"https://app.example/a%20b"`,
      `"https://localhost:8080/cb"`, `"http://localhost"`, `"http://localhost/"`,
      `"http://localhost:8080"` and `"http://localhost:8080/cb"`.
- [ ] R2 A query string is accepted and returned exactly as written, also when it is empty or comes
      right after the host: `"https://app.example/cb?x=1"`, `"https://app.example/cb?"`,
      `"https://app.example?x=1"`, `"http://localhost?x=1"`, `"http://localhost:8080?x=1"`,
      `"https://app.example/cb?x=1?y=2"`, `"https://app.example/cb?u=a%40b"` and
      `"https://app.example/cb?u=https://b.example/x"`.
- [ ] R3 Whitespace or a control character anywhere is rejected: a leading space, a trailing space, a
      space inside the path, a space inside the query, a tab inside the path, a tab inside the query,
      a trailing `\n`, a trailing `\r\n`, U+0000 inside the path, U+007F inside the query, U+0085 at
      the end, U+00A0 (no-break space) at the end, and U+2028 at the end, each added to
      `"https://app.example/cb?x=1"`.
- [ ] R4 A `#`, `@` or `\` anywhere is rejected, the query included: `"https://app.example/cb#"`,
      `"https://app.example/cb?x=1#top"`, `"https://@app.example/cb"`, `"https://:pw@app.example/cb"`,
      `"https://app.example/a@b"`, `"https://app.example/cb?u=a@b"`, `"https://u?@app.example/cb"`,
      `"http://localhost@app.example/cb"`, `"http://localhost:8080@app.example/cb"`,
      `"https://app.example\\cb"` and `"https://app.example/cb?x=a\\b"` (one backslash each).
- [ ] R5 A wrong prefix is rejected: `"HTTPS://app.example/cb"`, `"Https://app.example/cb"`,
      `"https:app.example/cb"`, `"https:/app.example/cb"`, `"https:///app.example/cb"`,
      `"https:\\\\app.example/cb"` (two backslashes), `"//app.example/cb"`, `"app.example/cb"`,
      `"https://"`, `"https://?x=1"` and `"wss://app.example/cb"`.
- [ ] R6 Plain `http` to any host but `localhost`, written exactly so, is rejected:
      `"http://127.0.0.1:8080/cb"`, `"http://[::1]:8080/cb"`, `"http://localhost.:8080/cb"`,
      `"http://localhost.example/cb"`, `"http://localhostx/cb"`, `"http://LOCALHOST:8080/cb"` and
      `"http://app.example/cb?u=http://localhost"`.
- [ ] R7 A missing `redirect_url`, and the values `42`, `null`, `true`,
      `["https://app.example/cb"]` and `{}`, each give exactly one issue, at
      `adapters.enable_banking.redirect_url`. So does a value that breaks several rules at once,
      `" HTTP://u@app.example\\cb#"` (one backslash).
- [ ] R8 No issue `message`, and no line of `formatConfigIssues`, contains a value from a rejected
      `redirect_url`. Checked with distinctive synthetic values:
      `"https://zz-distinct-user-zz@app.example/cb"`, `"https://app.example/cb?u=zz-distinct-query-zz@"`
      and `"https:zz-distinct-host-zz.example"`.
- [ ] R9 The rule does not depend on whether a bank uses the route: with no EB bank, an
      `adapters.enable_banking` whose `redirect_url` is `" https://app.example/cb"` is rejected too.
- [ ] R10 The T011 E5 and T020 U1–U9 tests, and the T011 property tests, pass unchanged.

<a id="url-port-and-characters"></a>

#### URL port and characters (T030)

Public API: no change. `ActualConfig` and `EnableBankingConfig` keep their types, and the checks are
tested only through `parseConfig` and `formatConfigIssues`. The tests phase adds tests and does not
edit approved ones. Every case starts from `fixtures/config/valid.json` with one field changed. "Both
fields" means that each value is set in turn as `actual.server_url` and as
`adapters.enable_banking.redirect_url`, with the same outcome. "Redirect only" values hold a `?`, which
`actual.server_url` rejects anyway. "Rejected" means `ok: false` with exactly one issue,
`invalid-schema`, at the changed field. "Accepted" means `ok: true` with the returned value equal to
the input string. All hosts are `*.example` or `localhost`, apart from the loopback literal `[::1]`.
`<U+XXXX>` in a value below stands for that one character; tests write it as an escape.

- [ ] N1 Both fields accept a port of 1–65535 and no port: `"https://app.example:1"`,
      `"https://app.example:80"`, `"https://app.example:443"`, `"https://app.example:8443/cb"`,
      `"https://app.example:65535"`, `"http://localhost:1"`, `"http://localhost:65535/cb"`,
      `"https://[::1]"` and `"https://[::1]:8443/cb"`.
- [ ] N2 Both fields reject port zero: `"https://app.example:0"`, `"https://app.example:00"`,
      `"https://app.example:0/cb"`, `"http://localhost:0"`, `"http://localhost:0/cb"` and
      `"https://[::1]:0"`. Redirect only: `"https://app.example:0?x=1"` is rejected.
- [ ] N3 Both fields reject an empty port, a leading zero and anything else that is not a decimal
      1–65535: `"https://app.example:"`, `"https://app.example:/cb"`, `"http://localhost:"`,
      `"http://localhost:/"`, `"https://app.example:0443"`, `"https://app.example:08443/cb"`,
      `"http://localhost:08080"`, `"https://app.example:65536"`, `"https://app.example:99999"`,
      `"https://app.example:+1"`, `"https://app.example:-1"`, `"https://app.example:8a"` and
      `"https://app.example:0x50"`. Redirect only: `"https://app.example:?x=1"`,
      `"http://localhost:?x=1"` and `"https://app.example:0443?x=1"` are rejected.
- [ ] N4 A `:` outside the authority is not a port. Both fields accept `"https://app.example/a:0"`,
      `"https://app.example/cb:"` and `"http://localhost/a:0"`. Redirect only:
      `"https://app.example/cb?x=:0"`, `"https://app.example?x=a:0"` and
      `"https://app.example/cb?u=https://b.example:0"` are accepted.
- [ ] N5 Both fields reject a non-ASCII character in the host or port: `"https://nøkkel.example"`,
      `"https://app<U+3002>example"` (ideographic full stop), `"https://app<U+00AD>.example"` (soft
      hyphen), `"https://<U+0430>pp.example"` (Cyrillic letter), `"https://<U+212A>.example"` (Kelvin
      sign) and `"https://app.example:<U+FF18><U+FF10>"` (full-width digits). Both accept the ASCII
      form: `"https://xn--nkkel-vua.example"` and `"https://xn--nkkel-vua.example:8443/cb"`.
- [ ] N6 Both fields reject a non-ASCII character in the path: `"https://app.example/bø"`,
      `"https://app.example/a<U+200B>b"` (zero-width space) and `"https://app.example/<U+1F600>"`.
      Redirect only: `"https://app.example/cb?x=ø"` is rejected. Percent-encoded, it is accepted:
      `"https://app.example/b%C3%B8"` in both fields, and `"https://app.example/cb?x=%C3%B8"` and
      `"https://app.example?x=%C3%B8"` in redirect only.
- [ ] N7 Both fields reject a `%` in the authority: `"https://%61pp.example"`,
      `"https://%61pp.example:8443"`, `"https://n%C3%B8kkel.example"`, `"https://app%2Eexample/cb"`,
      `"https://app.example%2Fcb"` and `"http://localhost%2E"`. Redirect only:
      `"https://%61pp.example?x=1"` is rejected. Both accept `"https://app.example/a%20b"`.
- [ ] N8 A value that breaks several of these rules at once, `"https://n%C3%B8kkel.ø.example:0/ø"`,
      gives exactly one issue in total for the otherwise valid config, at the changed field.
- [ ] N9 For each field, the issue `message` is the same text for every rejected string in N2–N8, and
      it contains the words `ASCII` and `port`. No issue `message`, and no line of
      `formatConfigIssues`, contains a value from the rejected URL. Checked in both fields with
      distinctive synthetic values: `"https://zz-distinct-host-zz.example:0"`,
      `"https://zz-distinct-host-zz.ø.example"`, `"https://%61.zz-distinct-host-zz.example"` and
      `"https://app.example/zz-distinct-path-zz/ø"`.
- [ ] N10 The rule does not depend on whether a bank uses the route: with no EB bank, an
      `adapters.enable_banking` whose `redirect_url` is `"https://app.example:0/cb"` is rejected too.
- [ ] N11 `config/example.json` and `fixtures/config/valid.json` still load with `ok: true`, and the
      approved T002, T011 (E5), T020 (U1–U9) and T028 (R1–R10) tests and their property tests pass
      unchanged.

<a id="access-link-file"></a>

### Access link file (T032)

Every case starts from `fixtures/config/valid.json`, with `planner_web.access_link_file` set.

- [ ] LF1 `"/run/example-app/access-link"` loads and is returned unchanged. Without the field the config
      loads, and the returned `planner_web` has no `access_link_file` key.
- [ ] LF2 `"access-link"`, `"./access-link"`, `"/run/../access-link"`, `""`, `42` and `null` each give
      `invalid-schema` at `planner_web.access_link_file`. With the value `"zz-distinct-link-zz"`, no
      issue `message` contains it.
- [ ] LF3 `config/example.json` carries `planner_web.access_link_file` with a synthetic value and loads
      with `ok: true`. The approved T014 tests pass unchanged.

<a id="loan-schedule-options"></a>

### Loan schedule options (T033)

Every case starts from `fixtures/config/valid.json`, whose `loans[0]` is serial with the full term set
and whose `loans[1]` is an annuity with only `monthly_payment_ore`. The fixture itself does not change.

- [ ] LO1 A loan without the two options loads, and the returned loan has `interest_rounding`
      `"half-away-from-zero"` and `max_schedule_rows` `1200`. This holds for every loan in the list.
- [ ] LO2 `interest_rounding` accepts `"half-away-from-zero"`, `"half-even"`, `"floor"`, `"ceil"` and
      `"toward-zero"`, each returned unchanged. It rejects `"round"`, `"Floor"`, `""`, `1` and `null` at
      `loans[0].interest_rounding`.
- [ ] LO3 `max_schedule_rows` accepts `1`, `600`, `1200` and `1000000`, each returned unchanged. It
      rejects `0`, `-1`, `2.5`, `"600"`, `null` and `2**53` at `loans[0].max_schedule_rows`.
- [ ] LO4 A serial loan with `monthly_payment_ore` and without any one of `principal_ore`, `term_months`
      or `start_date`, or without all three, gives exactly one issue, `invalid-schema` at `loans[0]`. A
      serial loan with all three loads with and without `monthly_payment_ore`. An annuity with only
      `monthly_payment_ore` still loads.
- [ ] LO5 No rule links the term and the cap: `term_months: 1300` without `max_schedule_rows`, and
      `term_months: 120` with `max_schedule_rows: 1`, both load.
- [ ] LO6 An unknown key next to the options, `loans[0].interest_rounding_mode`, gives `invalid-schema` at
      that path. The new problems are reported together: `interest_rounding: "round"` and
      `max_schedule_rows: 0` on one loan give at least those two issues.
- [ ] LO7 No issue `message` contains a value from the new fields. Checked with
      `interest_rounding: "zz-distinct-mode-zz"` and `max_schedule_rows: 987654.5`.
- [ ] LO8 `LoanConfig.interest_rounding` is core's `RoundingMode` and `LoanConfig.max_schedule_rows` is
      `number`, both required in the returned type (type-level test).
- [ ] LO9 `config/example.json` carries both options, with synthetic values, on one loan and neither on
      another, and loads with `ok: true`. The approved config tests pass unchanged.

### Dated extra payments and payment holidays (T038)

Every case starts from `fixtures/config/valid.json` (`loans[0]` serial with the full term set, `loans[1]`
an annuity with only `monthly_payment_ore`, `payment_day` 20 and 15). The fixture itself does not change.
`E` is `{"date": "2030-03-20", "amount_ore": 500000}` and `H` is
`{"from": "2030-06-01", "to": "2030-08-31", "kind": "principal"}`.

- [ ] DX1 Defaults: a loan without the four fields loads, and the returned loan has
      `after_extra_payment` `"keep-term"`, `after_payment_holiday` `"extend"`, `extra_payments` `[]` and
      `payment_holidays` `[]`. This holds for every loan in the list. `extra_payments: []` and
      `payment_holidays: []` given explicitly give a returned config deep-equal to the one without them.
- [ ] DX2 Options: `after_extra_payment` accepts `"keep-term"` and `"keep-payment"`, and rejects
      `"keep_term"`, `"Keep-term"`, `""`, `1` and `null` at `loans[0].after_extra_payment`.
      `after_payment_holiday` accepts `"extend"` and `"keep-end"`, and rejects `"keep_end"`, `"shorten"`,
      `""`, `true` and `null` at `loans[0].after_payment_holiday`. Accepted values are returned unchanged.
- [ ] DX3 Extras accepted: `extra_payments: [E, {"date": "2030-09-20", "amount_ore": 1}]` loads on
      `loans[0]` and on `loans[1]`, and is returned deep-equal and in the same order. One entry with
      `amount_ore` `9007199254740991` loads.
- [ ] DX4 Extras rejected, each a single change to `E` as the only entry, giving `invalid-schema` at the
      stated path:
      `amount_ore` `0`, `-1`, `2.5`, `"500000"`, `null` and `9007199254740992` at
      `loans[0].extra_payments[0].amount_ore`; `date` `"2030-02-30"`, `"2030-3-20"`, `"20300320"`, `""`,
      `null` and `20300320` at `loans[0].extra_payments[0].date`; `date` removed at that path and
      `amount_ore` removed at `…[0].amount_ore`; an extra key `note` at `loans[0].extra_payments[0].note`;
      the entry `null`, `[]` or `"x"` at `loans[0].extra_payments[0]`. `extra_payments` `{}`, `null` or
      `"x"` gives `invalid-schema` at `loans[0].extra_payments`.
- [ ] DX5 Extra order: two entries both dated `2030-03-20` give exactly one issue, at
      `loans[0].extra_payments[1].date`. Dates `2030-09-20`, `2030-03-20` give one issue at `…[1].date`.
      Dates `2030-01-20`, `2030-02-20`, `2030-01-25` give exactly one issue, at `…[2].date`. Dates
      `2030-02-30`, `2030-01-01` give exactly one issue, at `…[0].date` (an invalid date is compared with
      nothing).
- [ ] DX6 Holidays accepted: `payment_holidays: [H, {"from": "2031-01-01", "to": "2031-01-01", "kind":
      "full"}]` loads on `loans[0]` and on `loans[1]` and is returned deep-equal and in the same order. Two
      holidays that end on `2030-08-31` and start on `2030-09-01` load.
- [ ] DX7 Holidays rejected, each a single change to `H` as the only entry, giving `invalid-schema` at the
      stated path: `kind` `"interest"`, `"Full"`, `""`, `null` and removed at
      `loans[0].payment_holidays[0].kind`; `from` `"2030-06-31"`, `"2030-6-1"`, `null` and removed at
      `…[0].from`; `to` `"2030-13-01"` and removed at `…[0].to`; an extra key `days` at `…[0].days`; the
      entry `null` or `"x"` at `loans[0].payment_holidays[0]`. `payment_holidays` `{}` or `null` gives
      `invalid-schema` at `loans[0].payment_holidays`.
- [ ] DX8 Holiday order: `from` `2030-08-31`, `to` `2030-06-01` gives exactly one issue, at
      `loans[0].payment_holidays[0].to`. `H` then `{"from": "2030-08-31", "to": "2030-09-30", "kind":
      "full"}` (touching on one day) gives exactly one issue, at `…[1].from`.
      `{"from": "2031-01-01", "to": "2031-01-31", "kind": "full"}` then `H` gives one issue at
      `…[1].from`. `H` with `to` `"2030-02-30"`, then `{"from": "2030-07-01", "to": "2030-07-31", "kind":
      "full"}`, gives exactly one issue, at `…[0].to` (an invalid date is compared with nothing).
- [ ] DX9 No cross-check: on `loans[0]` (start date `2026-01-01`, 120 months) and on `loans[1]` (no term),
      for each of the dates `1900-01-01`, `2025-12-31` (before the start), `2040-01-20` (after the term)
      and `9999-12-31`, a config with one extra on that date and one holiday from and to that date loads.
      A holiday from `2030-06-02` to `2030-06-03`, which contains no payment day, loads.
      `after_extra_payment: "keep-payment"` and `after_payment_holiday: "keep-end"` load on the annuity
      with only `monthly_payment_ore`.
- [ ] DX10 All problems are reported together: on `loans[0]`, `after_extra_payment: "x"`, an extra with
      `amount_ore: 0` and a holiday with `kind: "x"`, plus `after_payment_holiday: "x"` on `loans[1]`,
      give at least those four issues, at their paths.
- [ ] DX11 No issue `message` contains a value from the new fields. Checked with `after_extra_payment`
      `"zz-distinct-after-zz"`, `kind` `"zz-distinct-kind-zz"`, `amount_ore` `987654.5`, `date`
      `"zz-distinct-date-zz"`, and extras dated `2031-07-13` then `2031-07-12` (no message contains
      `2031`).
- [ ] DX12 Types (type-level test): `LoanConfig` has the four fields, required and readonly, with exactly
      the types of § Dated extra payments and payment holidays. `ExtraPaymentConfig` and
      `PaymentHolidayConfig` are exported from `src/config/index.ts` and are exactly
      `{ readonly date: IsoDate; readonly amount_ore: Money }` and
      `{ readonly from: IsoDate; readonly to: IsoDate; readonly kind: "principal" | "full" }`.
- [ ] DX13 Frozen: in a config loaded with DX3's extras and DX6's holidays, `extra_payments`,
      `payment_holidays` and each of their entries are frozen (`Object.isFrozen`). The default `[]` lists
      of a loan without the fields are frozen too.
- [ ] DX14 `config/example.json` carries all four fields, with synthetic values, on one loan (at least one
      extra and one holiday) and none of them on another, and loads with `ok: true`. LO9 still holds. The
      approved config tests pass unchanged. The tests phase adds the four default fields
      (`after_extra_payment: "keep-term"`, `after_payment_holiday: "extend"`, `extra_payments: []`,
      `payment_holidays: []`) to the two loans that end in `satisfies LoanConfig` in each of
      `tests/helpers/schedule-input.ts` and `tests/helpers/schedule-from-config.ts`, and changes no other
      approved test. The approved loans tests then pass unchanged. If any other approved test fails, the
      phase stops and reports it.
- [ ] DX15 Property tests (fast-check) check every T038 invariant below. The generators cover both
      options, 0–4 extras and 0–4 holidays per loan (valid and invalid dates, amounts and kinds, ordered
      and unordered lists), on both loans of the fixture.

### Actual sync options (T060)

Every case starts from `fixtures/config/valid.json` as the tests phase changes it (AS1): `actual` has
`max_deletes_per_account` 10, `work_dir` `"/run/example-app/actual"` and `step_timeout_ms` 60000, and no
`encryption_password_ref`; `accounts[0]` (`acc-001`) has `actual` `A` =
`{"account_id": "synthetic-actual-account-1", "start_date": "2026-03-01"}`, and `accounts[1]` (`acc-002`)
has no `actual`. "A third account" is `{"id": "acc-003", "bank": "bank-a", "nickname": "spare", "kind":
"savings", "on_budget": true}` appended to `accounts`.

- [ ] AS1 Fixture and example. The tests phase adds the three required fields and `A`, as stated above, to
      `fixtures/config/valid.json`. It adds `max_deletes_per_account`, `work_dir`,
      `encryption_password_ref` and `step_timeout_ms` to `ACTUAL_FIELDS` in
      `src/config/config.server-url-keys.properties.test.ts`, and changes no other approved test.
      `config/example.json` carries all four new `actual` fields and an `actual` mapping on at least one
      account but not on all, with synthetic values, and loads with `ok: true`. The approved config and
      actual-sync tests then pass unchanged. If any other approved test fails, the phase stops and reports it.
- [ ] AS2 Mapping accepted: the fixture loads, the returned `accounts[0].actual` deep-equals `A`, and the
      returned `accounts[1]` has no `actual` key (`"actual" in account` is false). Each of these as
      `accounts[0].actual.account_id` loads and is returned unchanged: `" "`, `"x"`, a string of 300 `a`,
      `"Konto ø"` and `"acc-001"` (the app's own account id).
- [ ] AS3 Mapping rejected, each a single change giving `invalid-schema` at the stated path:
      `accounts[0].actual` `null`, `[]`, `"x"` and `1` at `accounts[0].actual`; `{}` at both
      `accounts[0].actual.account_id` and `accounts[0].actual.start_date`; an extra key `note` at
      `accounts[0].actual.note`; `account_id` `""`, `null`, `1` and removed at
      `accounts[0].actual.account_id`; `start_date` `"2026-02-30"`, `"2026-3-1"`, `""`, `null`, `20260301`
      and removed at `accounts[0].actual.start_date`.
- [ ] AS4 Each Actual account once: `A` also on `accounts[1]` gives exactly one issue, at
      `accounts[1].actual.account_id`. `A` on all three accounts (with a third account) gives exactly two
      issues, at `accounts[1].actual.account_id` and `accounts[2].actual.account_id`, and none at
      `accounts[0]`. Ids `"a"` and `"A"`, and `"a"` and `"a "`, on `accounts[0]` and `accounts[1]` load.
      Two accounts with different ids and the same `start_date` load. `""` on `accounts[0]` and on
      `accounts[1]` gives one issue at each of their `account_id` paths, and none for the repeat.
- [ ] AS5 `actual.max_deletes_per_account` accepts `0`, `1` and `9007199254740991`, returned unchanged.
      It rejects `-1`, `1.5`, `"10"`, `null`, `true`, `9007199254740992` and removed, at
      `actual.max_deletes_per_account`.
- [ ] AS6 `actual.step_timeout_ms` accepts `1`, `60000` and `2147483647`, returned unchanged. It rejects
      `0`, `-1`, `1.5`, `"60000"`, `null`, `2147483648` and removed, at `actual.step_timeout_ms`.
- [ ] AS7 `actual.work_dir` accepts, each returned exactly: `"/run/example-app/actual"`, `"/"`,
      `"/a/./b"`, `"/a//b/"`, `"/a..b/c"`, `"/a/.../b"`, `"/a/b.."` and `"/data/ø"`.
- [ ] AS8 `actual.work_dir` rejects each of these with exactly one issue, at `actual.work_dir`: `""`,
      `"run/x"`, `"./x"`, `"/a/../b"`, `"/a/.."`, `"/.."`, `"/a/*"`, `"/a*b"`, `"/a b"`, `" /a"`,
      `"/a\t"`, `"/a\n"`, `"/a\u0000"`, `"/a\u007f"`, `"/a\u0085"`, `"/a\u00a0"`, `"/a\u2028"`,
      `"/a/../b c*"` (several rules broken), `null`, `1`, `["/a"]` and removed.
- [ ] AS9 `actual.encryption_password_ref`: without it the returned `actual` has no such key;
      `"secret:actual-encryption-password"` is returned unchanged; the same value as `api_key_ref` loads.
      `""`, `"plain-password"`, `"secret:Upper"`, `null` and `1` are rejected at
      `actual.encryption_password_ref`.
- [ ] AS10 Together and without values: one config with `accounts[0].actual.start_date` `"2026-02-30"`,
      `accounts[1].actual` `{"account_id": "synthetic-actual-account-1", "start_date": "2026-04-01"}`
      (a repeat), `max_deletes_per_account` `-1`,
      `step_timeout_ms` `0`, `work_dir` `"x"` and `encryption_password_ref` `"x"` gives at least those six
      issues, at their paths. No issue `message` and no `formatConfigIssues` line contains a value from the
      new fields, checked with `account_id` `"zz-distinct-actual-id-zz"` on two accounts, `start_date`
      `"zz-distinct-date-zz"`, `work_dir` `"/zz-distinct-dir-zz/*"`, `encryption_password_ref`
      `"zz-distinct-pass-zz"`, `max_deletes_per_account` `987654.5` and `step_timeout_ms` `987653.5`.
- [ ] AS11 Types and freezing (type-level test, plus `Object.isFrozen`): `AccountActualConfig` is exported
      from `src/config/index.ts` and is exactly `{ readonly account_id: string; readonly start_date:
      IsoDate }`. `AccountConfig` has `readonly actual?: AccountActualConfig`. `ActualConfig` has
      `max_deletes_per_account: number`, `work_dir: string` and `step_timeout_ms: number`, required and
      readonly, and `encryption_password_ref?: SecretRef`, readonly. In a loaded config,
      `accounts[0].actual` is frozen.
- [ ] AS12 Property tests (fast-check) check every T060 invariant below. The generators cover 1–4
      accounts (on `bank-a` and `bank-b`), each mapped or not, with ids drawn from a small set so that
      repeats occur, valid and invalid `start_date` values, and `work_dir` strings built from `/`, `.`,
      `..`, `*`, letters, non-ASCII letters, whitespace and control characters.

### Ingest fetch options (T066)

Every case starts from `fixtures/config/valid.json`, which stays unchanged: it has two `sync.times`,
`ingest.pending_stale_after_days` 10, no `sync.max_fetches_per_day` and no `ingest.fetch`. `F` is
`{"overlap_days": 10, "first_fetch_days": 90, "raw_retention_days": 30}`. Cases for one field of
`ingest.fetch` set `ingest.fetch` to `F` with that field changed.

- [ ] FS1 Approved tests: the tests phase changes only two of them, because they state that `ingest` has
      exactly three fields. In `src/config/config.ingest-types.test.ts`, the exact type of `IngestConfig`
      gets `readonly fetch?: IngestFetchConfig`. In `src/config/config.ingest-matching.test.ts`, the M1 test
      of the example's `ingest` keys checks that the three T010 fields are present, and allows `fetch`. All
      other approved tests pass unchanged. If any other approved test fails, the phase stops and reports it.
- [ ] FS2 Example: `config/example.json` has `ingest.fetch` equal to `F` and `sync.max_fetches_per_day` `4`,
      which is not below its number of `sync.times`. It loads with `ok: true`, and the returned config holds
      these values unchanged.
- [ ] FS3 Without the new fields: the fixture loads, the returned `sync` has no `max_fetches_per_day` key
      and the returned `ingest` has no `fetch` key (`in` is false for both). Each of the two alone, and both
      together, also load; the one left out is absent from the returned config.
- [ ] FS4 `sync.max_fetches_per_day` accepts `1`, `2` and `9007199254740991`, returned unchanged. It rejects
      `0`, `-1`, `1.5`, `"2"`, `null`, `true`, `[2]` and `9007199254740992`, at `sync.max_fetches_per_day`.
- [ ] FS5 `ingest.fetch` as a whole: `F` loads and the returned `ingest.fetch` deep-equals it. `null`, `[]`,
      `"x"`, `1` and `true` are rejected at `ingest.fetch`. `{}` gives exactly three issues, one at each of
      the three field paths. `F` with one field removed gives exactly one issue, at that field's path, for
      each of the three. `F` with an extra key `note` is rejected at `ingest.fetch.note`.
- [ ] FS6 Bounds: `overlap_days` accepts `0`, `1` and `3650`; `first_fetch_days` and `raw_retention_days`
      accept `1`, `2` and `3650`; each is returned unchanged. `first_fetch_days` and `raw_retention_days`
      reject `0`. All three reject `-1`, `3651`, `1.5`, `"10"`, `null`, `true` and `9007199254740992`, each
      at its own path.
- [ ] FS7 No cross-field check; each of these loads: four `sync.times` with `max_fetches_per_day` `1`;
      `max_fetches_per_day` `1000`; `overlap_days` `0` with `pending_stale_after_days` `10`; `overlap_days`
      `3650` with `first_fetch_days` `1`; `raw_retention_days` `1` with `overlap_days` `3650`.
- [ ] FS8 Together and without values: one config with `max_fetches_per_day` `987654.5`, `overlap_days`
      `987653.5`, `first_fetch_days` `987652.5` and `raw_retention_days` `"zz-distinct-days-zz"` gives
      issues at all four paths. No issue `message` and no `formatConfigIssues` line contains any of these
      values.
- [ ] FS9 Types and freezing (type-level test, plus `Object.isFrozen`): `IngestFetchConfig` is exported from
      `src/config/index.ts` and has exactly the three required readonly `number` fields. `SyncConfig` is
      exactly `times`, `timezone` and the optional `max_fetches_per_day?: number`, all readonly. In a loaded
      config with `F`, `ingest.fetch` is frozen.
- [ ] FS10 Property tests (fast-check) check every T066 invariant below. The generators cover both new parts
      present and absent, and integers inside, at and outside each bound.

### Balance check options (T087)

Every case starts from `fixtures/config/valid.json`, which stays unchanged: `profile-b` has a `balance_type` and is
named by the `enable-banking` bank, `profile-c` has no `balance_type` and no bank names it, `accounts[0]` is at an
`sb1` bank with `profile: null`, `accounts[1]` is at the bank with `profile-b`, and no new field is present. `B` is
`{"includes_pending": false, "sign": "owed_negative"}`. "Rejected at" a path means `ok: false` with exactly one
issue, `invalid-schema`, at that path.

- [ ] BS1 Approved tests: no approved test, helper or fixture changes, because none lists all keys of a profile or an
      account. If an approved test fails, the phase stops and reports it.
- [ ] BS2 Example: in `config/example.json`, `example-card-profile` has `balance_check` equal to `B` and
      `example-stable-id-profile` has none; `acc-003` has `balance_check_from` `"2026-03-01"` and the other accounts
      have none. It loads with `ok: true`, and the returned config holds these values unchanged.
- [ ] BS3 Without the new fields: the fixture loads, no returned profile has a `balance_check` key and no returned
      account has a `balance_check_from` key (`in` is false). `B` on `profile-b` alone, `balance_check_from`
      `"2026-03-01"` on `accounts[1]` alone, and both together also load; the one left out is absent from the
      returned config.
- [ ] BS4 `balance_check` accepted: each of the four combinations of `includes_pending` `true` and `false` with `sign`
      `"owed_negative"` and `"owed_positive"` loads on `profile-b`, and the returned `balance_check` deep-equals it.
- [ ] BS5 `balance_check` rejected, on `profile-b`: `null`, `[]`, `"x"`, `1` and `true` at
      `profiles.profile-b.balance_check`. `{}` gives exactly two issues, at `….includes_pending` and `….sign`. `B`
      without `includes_pending`, and with it as `"false"`, `0`, `1` and `null`, is rejected at `….includes_pending`.
      `B` without `sign`, and with it as `"owed"`, `"Owed_negative"`, `"debit_negative"`, `""`, `-1`, `true` and
      `null`, is rejected at `….sign`. `B` with an extra key `note` is rejected at `….note`.
- [ ] BS6 `balance_check_from` on `accounts[1]` accepts `"2026-03-01"`, `"2028-02-29"`, `"1900-01-01"` and
      `"9999-12-31"`, each returned unchanged. It rejects `"2026-02-30"`, `"2027-02-29"`, `"2026-3-1"`, `"20260301"`,
      `"2026-03-01T00:00:00Z"`, `" 2026-03-01"`, `""`, `null`, `20260301`, `true` and `["2026-03-01"]` at
      `accounts[1].balance_check_from`.
- [ ] BS7 No cross-field check; each of these loads: `B` on `profile-c`; `B` with `includes_pending` `true` on
      `profile-b` and `balance_check_from` on `accounts[1]`; `balance_check_from` on `accounts[0]`;
      `balance_check_from` `"2026-01-01"` on `accounts[0]`, before its `actual.start_date`, and `"2026-12-31"`, after
      it; `sign` `"owed_positive"` with `amount_sign` `"debit_negative"`, and `"owed_negative"` with
      `"debit_positive"`, on `profile-b`.
- [ ] BS8 Together and without values: one config with `profile-b` `balance_check`
      `{"includes_pending": "zz-distinct-pending-zz", "sign": "zz-distinct-sign-zz"}`, `accounts[0]`
      `balance_check_from` `"zz-distinct-date-zz"` and `accounts[1]` `balance_check_from` `"2031-02-30"` gives exactly
      four issues, one at each of the four paths. No issue `message` and no `formatConfigIssues` line contains any of
      these values.
- [ ] BS9 Types and freezing (type-level test, plus `Object.isFrozen`): `BalanceCheckConfig` is exported from
      `src/config/index.ts` and is exactly `{ readonly includes_pending: boolean; readonly sign: "owed_negative" |
      "owed_positive" }`. `BankProfile` has `readonly balance_check?: BalanceCheckConfig` and `AccountConfig` has
      `readonly balance_check_from?: IsoDate`. In a loaded config with `B`, the returned `balance_check` is frozen.
- [ ] BS10 Property tests (fast-check) check every T087 invariant below. The generators cover `balance_check` absent,
      valid and with invalid fields on both profiles, and `balance_check_from` absent, valid and invalid on both
      accounts.

### Transfer matching options (T091)

Every case starts from `fixtures/config/valid.json`, which stays unchanged and has no `reconcile` key. `T` is
`{"transfer_match_days": 3}`. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`, at that
path.

- [ ] RC1 Approved tests: no approved test, helper or fixture changes, because none lists all top-level keys of the
      config. If an approved test fails, the phase stops and reports it.
- [ ] RC2 Example: `config/example.json` has `reconcile` equal to `T`. It loads with `ok: true`, and the returned
      `reconcile` deep-equals `T`.
- [ ] RC3 Without the section: the fixture loads, and the returned config has no `reconcile` key (`in` is false). With
      `reconcile` `T` added it also loads, the returned `reconcile` deep-equals `T`, and every other key of the
      returned config is the same as without it.
- [ ] RC4 `reconcile.transfer_match_days` accepts `0`, `1`, `3`, `30` and `31`, each returned unchanged. It rejects
      `-1`, `32`, `1.5`, `30.5`, `9007199254740992`, `"3"`, `""`, `null`, `true`, `[3]` and `{}` at
      `reconcile.transfer_match_days`.
- [ ] RC5 `reconcile` as a whole: `null`, `[]`, `"x"`, `3` and `true` are rejected at `reconcile`. `{}` is rejected at
      `reconcile.transfer_match_days`. `T` with an extra key `note` is rejected at `reconcile.note`.
      `{"transfer_match_day": 3}` gives exactly two `invalid-schema` issues, one at `reconcile.transfer_match_day` and
      one at `reconcile.transfer_match_days`.
- [ ] RC6 No cross-field check; each of these loads: `T` after `accounts[1]` and `loans[1]` are removed, so that one
      account is left; `transfer_match_days` `31` with `ingest.pending_match_window_days` `0`; `transfer_match_days`
      `0` with `ingest.pending_match_window_days` `100`; `T` with `profile-b` `balance_check`
      `{"includes_pending": false, "sign": "owed_negative"}`.
- [ ] RC7 Together and without values: a config with `version` `2` and `transfer_match_days` `987654.5` gives exactly
      two issues, at `version` and at `reconcile.transfer_match_days`. With `transfer_match_days`
      `"zz-distinct-days-zz"` instead, the paths are the same. No issue `message` and no `formatConfigIssues` line
      contains `987654.5` or `zz-distinct-days-zz`.
- [ ] RC8 Types and freezing (type-level test, plus `Object.isFrozen`): `ReconcileConfig` is exported from
      `src/config/index.ts` and is exactly `{ readonly transfer_match_days: number }`. `InstanceConfig` has
      `readonly reconcile?: ReconcileConfig`. In a loaded config with `T`, the returned `reconcile` is frozen.
- [ ] RC9 Property tests (fast-check) check every T091 invariant below. The generators cover `reconcile` absent, valid
      and invalid, and integers inside, at and outside both bounds.

### Tax card interest (T099)

Every case starts from `fixtures/config/valid.json`, which stays unchanged: its `tax` has no `card_interest_ore`, and its
`expected_interest_ore` is `null`. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`, at
that path.

- [ ] TI1 Approved tests: only `src/tax/withholding.card.test.ts` changes. Its two helpers `tableTax` and `percentTax`
      build a `TaxConfig`, so each gets the line `card_interest_ore: null`. Nothing else in that file changes, and no
      other approved test, helper or fixture does. If another approved test fails, the phase stops and reports it.
- [ ] TI2 Example: `config/example.json` has `tax.card_interest_ore` `10000000`, and its `tax.expected_interest_ore`
      stays `null`. It loads with `ok: true`, and the returned `tax` has the same two values.
- [ ] TI3 Absent and null: the fixture loads, and the returned `tax` has the key `card_interest_ore` (`in` is true) with
      the value `null`. With `card_interest_ore` `null` in the input, the whole returned config deep-equals that one.
- [ ] TI4 `tax.card_interest_ore` accepts `0`, `1`, `10000000` and `9007199254740991`. Each is returned unchanged, and the
      rest of the returned config is the same as without the field.
- [ ] TI5 `tax.card_interest_ore` rejects `-1`, `-0`, `0.5`, `2500.5`, `9007199254740992`, `"10000000"`, `""`, `true`,
      `false`, `[]`, `[10000000]` and `{}` at `tax.card_interest_ore`.
- [ ] TI6 Keys: `tax.card_interest` `10000000` (misspelled) is rejected at `tax.card_interest`. With `card_interest_ore`
      `10000000` and no `expected_interest_ore`, the config is rejected at `tax.expected_interest_ore`, which stays
      required.
- [ ] TI7 No cross-field check; each of these loads, with both amounts returned unchanged: `card_interest_ore` `10000000`
      with `expected_interest_ore` `null`, `0`, `5000000`, `10000000` and `15000000`; `card_interest_ore` `null` with
      `expected_interest_ore` `15000000`; `card_interest_ore` `10000000` with `withholding` `"percent"`,
      `withholding_percent` `"30"` and no `table_number`; `card_interest_ore` `10000000` with `finnmark_zone` `true`.
- [ ] TI8 Together and without values: a config with `version` `2` and `card_interest_ore` `987654.5` gives exactly two
      issues, at `version` and at `tax.card_interest_ore`. With `card_interest_ore` `"zz-distinct-interest-zz"` instead,
      the paths are the same. No issue `message` and no `formatConfigIssues` line contains `987654.5` or
      `zz-distinct-interest-zz`.
- [ ] TI9 Types and freezing (type-level test, plus `Object.isFrozen`): `Pick<TaxConfig, "card_interest_ore">` is exactly
      `{ readonly card_interest_ore: Money | null }`, so the field is not optional in the type. In a loaded config with
      `card_interest_ore` `10000000`, the returned `tax` is frozen.
- [ ] TI10 Property tests (fast-check) check every T099 invariant below. The generators cover `card_interest_ore` absent,
      null, 0, other valid amounts up to the largest safe integer, and invalid values.

### Import age (T106)

Every case starts from `fixtures/config/valid.json`, which stays unchanged: its `alerts` has no `import_max_age_days`, its
`consent_warn_days` is `[14, 3]`, and it has no `ingest.fetch`. "Rejected at" a path means `ok: false` with exactly one
issue, `invalid-schema`, at that path.

- [ ] MA1 Approved tests: no approved test, helper or fixture changes, because none builds an `AlertsConfig` or compares a
      whole returned `alerts` with its input. If an approved test fails, the phase stops and reports it.
- [ ] MA2 Example: `config/example.json` has `alerts.import_max_age_days` `5`. It loads with `ok: true`, and the returned
      `alerts.import_max_age_days` is `5`.
- [ ] MA3 Absent: the fixture loads, and the returned `alerts` has the key `import_max_age_days` with the value `3`. With
      `import_max_age_days` `3` in the input, the whole returned config deep-equals that one.
- [ ] MA4 `alerts.import_max_age_days` accepts `1`, `2`, `5`, `3649` and `3650`. Each is returned unchanged, and the rest of
      the returned config is the same as without the field.
- [ ] MA5 `alerts.import_max_age_days` rejects `0`, `-0`, `-1`, `3651`, `0.5`, `1.5`, `3650.5`, `9007199254740992`, `"5"`,
      `""`, `null`, `true`, `false`, `[]`, `[5]` and `{}` at `alerts.import_max_age_days`.
- [ ] MA6 Keys: `alerts.import_max_age_day` `5` (misspelled) is rejected at `alerts.import_max_age_day`. With
      `import_max_age_days` `5` and no `consent_warn_days`, the config is rejected at `alerts.consent_warn_days`, which
      stays required.
- [ ] MA7 No cross-field check; each of these loads, with `import_max_age_days` returned unchanged: `1`, `3`, `14` and `3650`
      with `consent_warn_days` `[14, 3]`; `1` and `3650` with `ingest.fetch`
      `{"overlap_days": 10, "first_fetch_days": 90, "raw_retention_days": 30}`; `1` with `sync.times` `["06:00"]` and
      `sync.max_fetches_per_day` `1`.
- [ ] MA8 Together and without values: a config with `version` `2` and `import_max_age_days` `987654.5` gives exactly two
      issues, at `version` and at `alerts.import_max_age_days`. With `import_max_age_days` `"zz-distinct-age-zz"` instead,
      the paths are the same. No issue `message` and no `formatConfigIssues` line contains `987654.5` or
      `zz-distinct-age-zz`.
- [ ] MA9 Types and freezing (type-level test, plus `Object.isFrozen`): `Pick<AlertsConfig, "import_max_age_days">` is
      exactly `{ readonly import_max_age_days: number }`, so the field is not optional in the type. The returned `alerts` is
      frozen, both with `import_max_age_days` `5` and without the field.
- [ ] MA10 Property tests (fast-check) check every T106 invariant below. The generators cover `import_max_age_days` absent,
      valid and invalid, and integers inside, at and outside both bounds.

### Backup options (T117)

Every case starts from `fixtures/config/valid.json`, which stays unchanged: it has no `backup` key and no `store.tables_dir`, and
its `store.key_ref` is `secret:store-key`. `B` is `{"dir": "/var/lib/example-app/backups", "key_ref": "secret:backup-key"}`.
"Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`, at that path.

- [ ] BK1 Approved tests: no approved test, helper or fixture changes, because none lists all top-level keys of the config or uses
      `backup` as an unknown key. If an approved test fails, the phase stops and reports it.
- [ ] BK2 Example: `config/example.json` has `backup` equal to `B`. It loads with `ok: true`, and the returned `backup`
      deep-equals `B`.
- [ ] BK3 Without the section: the fixture loads, and the returned config has no `backup` key (`in` is false). With `backup` `B`
      added it also loads, the returned `backup` deep-equals `B`, and every other key of the returned config is the same as
      without it.
- [ ] BK4 `backup.dir` accepts `/var/lib/example-app/backups`, `/`, `/srv/backups/`, `/srv/..backups`, `/srv/backups..` and
      `/srv/a.b/backups`, each returned unchanged. It rejects `"backups"`, `"./backups"`, `"~/backups"`, `".."`, `"../backups"`,
      `"/.."`, `"/srv/../backups"`, `"/srv/backups/.."`, `""`, `1`, `null`, `true`, `["/srv/backups"]` and
      `{"path": "/srv/backups"}` at `backup.dir`.
- [ ] BK5 `backup.key_ref` accepts `secret:backup-key`, `secret:b` and `secret:2-backup`, each returned unchanged. It rejects
      `"backup-key"`, `"secret:"`, `"secret:Backup-Key"`, `"secret:backup_key"`, `"secret:-backup"`, `" secret:backup-key"`,
      `"/run/example-app/backup-key"`, a string of 64 zeros (the form of a key), `""`, `1`, `null`, `true`,
      `["secret:backup-key"]` and `{}` at `backup.key_ref`.
- [ ] BK6 `backup` as a whole: `null`, `[]`, `"x"`, `3` and `true` are rejected at `backup`. `B` without `dir` is rejected at
      `backup.dir`, and `B` without `key_ref` at `backup.key_ref`. `{}` gives exactly two `invalid-schema` issues, at these two
      paths. `B` with an extra key `note` is rejected at `backup.note`. `B` with `dir` renamed to `directory` gives exactly two
      `invalid-schema` issues, at `backup.directory` and `backup.dir`.
- [ ] BK7 Two keys: `B` with `key_ref` `secret:store-key` is rejected at `backup.key_ref`. It loads when `store.key_ref` is
      `secret:store-key-2` instead. With `key_ref` `secret:store-key` and `dir` `"backups"` there are exactly two `invalid-schema`
      issues, at `backup.dir` and `backup.key_ref`. With `store-key` (no `secret:`) in both references there are exactly two too,
      at `store.key_ref` and `backup.key_ref`.
- [ ] BK8 No other rule; each of these loads, with `backup` returned unchanged: `dir` `/run/example-app/actual`, which is
      `actual.work_dir`; `dir` `/var/lib/example-app/tables`, `/var/lib/example-app/tables/backups` and `/var/lib/example-app`,
      each with `store.tables_dir` `/var/lib/example-app/tables`; `key_ref` `secret:store-path`, `secret:actual-key` and
      `secret:bank-a`, which other fields of the fixture name.
- [ ] BK9 Together and without values: a config with `version` `2` and `backup`
      `{"dir": "zz-distinct-dir-zz", "key_ref": "zz-distinct-key-zz"}` gives exactly three issues, at `version`, `backup.dir` and
      `backup.key_ref`. With `secret:zz-distinct-same-zz` in both `store.key_ref` and `backup.key_ref`, the config is rejected at
      `backup.key_ref`. No issue `message` and no `formatConfigIssues` line contains `zz-distinct`.
- [ ] BK10 Types and freezing (type-level test, plus `Object.isFrozen`): `BackupConfig` is exported from `src/config/index.ts` and
      is exactly `{ readonly dir: string; readonly key_ref: SecretRef }`. `InstanceConfig` has `readonly backup?: BackupConfig`.
      In a loaded config with `B`, the returned `backup` is frozen.
- [ ] BK11 Property tests (fast-check) check every T117 invariant below. The generators cover `backup` absent, valid and invalid,
      paths with and without a `..` segment, and equal and different secret names.

### Baseline rules (T131)

The *base* of every case is `fixtures/config/valid.json` with `reconcile` `{"transfer_match_days": 3}` and `planner_baseline` `P`
added. The fixture itself stays unchanged and has neither key; its `acc-001` is on budget and its `acc-002` is not. `P` is:

```json
{
  "from": "2026-01-01",
  "incomes": [
    { "id": "inc-pay", "label": "pay", "match": [{ "party_name_contains": "EXAMPLE EMPLOYER", "account": "acc-001" }] }
  ],
  "fixed_costs": [
    { "id": "fc-rent", "label": "rent", "monthly": "newest", "match": [{ "party_account": "SYNTHETIC-RENT-ACCOUNT" }] },
    { "id": "fc-insurance", "label": "insurance", "match": [{ "description_contains": "EXAMPLE INSURANCE" }] }
  ],
  "categories": [
    { "id": "cat-food", "label": "food", "match": [{ "party_name_contains": "EXAMPLE GROCER" }, { "party_name_contains": "EXAMPLE MARKET" }] }
  ]
}
```

`R` is `P` with its defaults: `monthly` `"average"` and `special_months` `"leave-out"` on `inc-pay`, and `monthly` `"average"` on
`fc-insurance`. Paths below are inside `planner_baseline` unless they start with another section, and `M` is
`categories[0].match[0]`. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema` unless another kind is
named, at that path. "Exactly" a number of issues at some paths means these and no others.

- [ ] BL1 Example, and approved tests: `config/example.json` has `planner_baseline` equal to `P`. It loads with `ok: true`, and the
      returned section deep-equals `R`. No approved test, helper or fixture changes; if an approved test fails, the phase stops and
      reports it.
- [ ] BL2 Absent and defaults: the fixture loads, and the returned config has no `planner_baseline` key (`in` is false). The base
      loads, the returned section deep-equals `R`, and every other key of the returned config is the same as for the base without
      `planner_baseline`. With the section `{"from": "2026-01-01"}`, the returned one has exactly that `from` and three times `[]`.
- [ ] BL3 The section and its lists: `null`, `[]`, `"x"`, `3` and `true` are rejected at `planner_baseline`, and `{}` at `from`.
      `from` rejects `"2026-02-30"`, `"2026-1-1"`, `"01.01.2026"`, `""`, `20260101`, `null` and `true` at `from`. Each of the three
      lists rejects `null`, `{}`, `"x"` and `3` at its own path, and `[null]`, `["x"]` and `[[]]` at its entry `[0]`. A rule `{}` gives
      exactly three issues, at its `id`, `label` and `match`, in each list.
- [ ] BL4 Ids, in each list: `a`, `2-x`, and 64 times `a` load. `""`, `"Cat"`, `"-a"`, `"a_b"`, `"a b"`, 65 times `a`, 65 times `A`, `1`
      and `null` are rejected at the `id`. Two rules of one list with the id `same` are rejected at the `id` of the second, and three give
      exactly two issues, at the second and the third. Two rules with the id `Cat` give exactly two issues, one for each.
      `unsorted` is rejected in `categories`, at each use, and loads in the other two lists.
- [ ] BL5 Labels and choices: a label of 1 and of 100 × `x`, 50 × 😀, and `" "` load unchanged. `""`, 101 × `x`, 50 × 😀 plus `x`, `1` and
      `null` are rejected at the `label`. `monthly` accepts `"average"` and `"newest"`, and `special_months` `"leave-out"` and
      `"count"`, each returned unchanged; both reject `"Average"`, `""`, `null`, `true` and `3` at their own path.
- [ ] BL6 Keys: `monthly` on a category, `special_months` on a fixed cost and on a category, `note` on a rule of each list, on a
      matcher and on the section, and `fixed_cost` instead of `fixed_costs` are each rejected at the unknown key. `lable` instead
      of `label` gives exactly two issues, at `lable` and `label`.
- [ ] BL7 Matchers: `match` rejects `[]`, `{}`, `"x"` and `null` at `match`. An entry `null`, `"x"`, `[]` or `3` is rejected at `match[0]`,
      and so are `{}` and `{"account": "acc-001"}`. `{"party_name": "EXAMPLE"}` gives exactly two issues, at `M.party_name` and `M`.
      A matcher with one text, with two of them, and with all four fields loads and is returned unchanged.
- [ ] BL8 Texts: `party_account` accepts `"SYNTHETIC-RENT-ACCOUNT"`, `" x "` and `"-.1"`, and rejects `""`, `" "`, `"- . -"`, `"\t\n"`, U+00A0,
      `1` and `null`. `party_name_contains` and `description_contains` accept `"EXAMPLE GROCER"`, `" x "`, `"-"` and `"."`, and reject `""`,
      `" "`, `"\t\n"`, U+00A0, `1` and `null`. Accepted texts are returned as written; each rejected one gives one issue, at the text.
- [ ] BL9 Accounts: `M` with `account` `"acc-001"` loads. `"acc-999"`, which no account has, and `"acc-002"`, which is off budget, are
      rejected with `invalid-reference` at `M.account`. `"Acc 001"`, `""`, `1` and `null` are rejected with `invalid-schema` there. With
      `accounts[0].on_budget` `false` the base is rejected with `invalid-reference` at `incomes[0].match[0].account`; with `"yes"` it is
      rejected with `invalid-schema` at `accounts[0].on_budget`.
- [ ] BL10 The sections `planner` and `reconcile`: the base without `reconcile` is rejected at `reconcile`. Without `planner` it is
      rejected at `planner`, both with and without `planner_web`. Without `planner`, `planner_web` and `reconcile` there are exactly two
      issues, at `planner` and `reconcile`. With `reconcile` `{}` the base is rejected at `reconcile.transfer_match_days`. With
      `planner_baseline` `null` and no `reconcile` there are exactly two issues, at `planner_baseline` and `reconcile`. The base without
      `planner_web` loads.
- [ ] BL11 No other rule, and no values in messages. Each of these loads: one id in all three lists; the ids `loan-x`, `acc-001` and
      `bank-a`; two categories with the same label and the same `match`; one matcher twice in a rule; `from` `"1900-01-01"` and
      `"2999-12-31"`; a category with `party_account` `"SYNTHETIC-PAYEE"`, which `loans[1].detection` has too. The base with `version`
      `2`, `from` `"zz-distinct-from"` and `incomes[0]` with `id` `"zz-distinct_id"`, `label` 10 × `zz-distinct`, `monthly`
      `"zz-distinct-monthly"`, `special_months` `"zz-distinct-special"` and `match`
      `[{"party_name_contains": "zz-distinct-name", "account": "zz-distinct-account"}]` gives exactly seven issues: at `version` and at
      the six fields other than `party_name_contains`. No issue `message` and no `formatConfigIssues` line contains `zz-distinct`, also not
      when two categories have the id `zz-distinct-twice`.
- [ ] BL12 Types, freezing and properties. Type-level test: the five types are exported from `src/config/index.ts` and are exactly
      those of § Baseline rules, and `InstanceConfig` has `readonly planner_baseline?: PlannerBaselineConfig`. In the loaded base the
      section, its lists, rules, `match` lists and matchers are frozen (`Object.isFrozen`), and so are lists that a default filled in.
      Property tests (fast-check) check every T131 invariant below; the generators cover the section absent, valid and invalid,
      zero to several rules per list, repeated and different ids, and all four matcher fields.

### Loan balance tolerance (T142)

Every case starts from `fixtures/config/valid.json`, which stays unchanged: neither of its two loans has `balance_tolerance_ore`, and
its `alerts.balance_mismatch_tolerance_ore` is `0`. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`,
at that path.

- [ ] BT1 Approved tests: only `tests/helpers/schedule-from-config.ts` (`LOAN_F` and `LOAN_Q`) and `tests/helpers/schedule-input.ts`
      (`LOAN_S` and `LOAN_P`) change. These four loans end in `satisfies LoanConfig`, so each gets the line
      `balance_tolerance_ore: m(0),`. Nothing else in the two files changes, and no other approved test, helper or fixture does. If
      another approved test fails, the phase stops and reports it.
- [ ] BT2 Example: in `config/example.json`, `loans[1]` has `balance_tolerance_ore` `20000` and `loans[0]` does not have the field. It
      loads with `ok: true`, and the returned values are `20000` for `loans[1]` and `0` for `loans[0]`.
- [ ] BT3 Absent: the fixture loads, and each of the two returned loans has the key `balance_tolerance_ore` with the value `0`. With
      `balance_tolerance_ore` `0` on both loans in the input, the whole returned config deep-equals that one.
- [ ] BT4 `balance_tolerance_ore` accepts `0`, `1`, `20000` and `9007199254740991`, on `loans[0]` and on `loans[1]`. Each is returned
      unchanged, and the rest of the returned config, the other loan included, is the same as without the field.
- [ ] BT5 `balance_tolerance_ore` rejects `-1`, `-0`, `0.5`, `2500.5`, `9007199254740992`, `"20000"`, `""`, `null`, `true`, `false`,
      `[]`, `[20000]` and `{}` at `loans[0].balance_tolerance_ore`. `-1` on `loans[1]` is rejected at
      `loans[1].balance_tolerance_ore`.
- [ ] BT6 Keys: `balance_tolerance` `20000` (misspelled) on `loans[0]` is rejected at `loans[0].balance_tolerance`. With
      `balance_tolerance_ore` `20000` and no `balance_entry` on `loans[0]`, the config is rejected at `loans[0].balance_entry`, which
      stays required.
- [ ] BT7 No cross-field check; each of these loads, with the amounts returned unchanged: `1` on `loans[0]` with `20000` on `loans[1]`;
      `10000001` on `loans[0]`, whose `principal_ore` is `10000000`; `250001` on `loans[1]`, whose `monthly_payment_ore` is `250000`;
      `20000` on `loans[0]` with `alerts.balance_mismatch_tolerance_ore` `0`, `20000` and `50000`.
- [ ] BT8 Together and without values: a config with `version` `2`, and with `balance_tolerance_ore` `987654.5` on `loans[0]` and
      `"zz-distinct-tolerance-zz"` on `loans[1]`, gives exactly three issues: at `version`, at `loans[0].balance_tolerance_ore` and at
      `loans[1].balance_tolerance_ore`. No issue `message` and no `formatConfigIssues` line contains `987654.5` or
      `zz-distinct-tolerance-zz`.
- [ ] BT9 Types and freezing (type-level test, plus `Object.isFrozen`): `Pick<LoanConfig, "balance_tolerance_ore">` is exactly
      `{ readonly balance_tolerance_ore: Money }`, so the field is not optional in the type. The returned loans are frozen, both with
      `balance_tolerance_ore` `20000` and without the field.
- [ ] BT10 Property tests (fast-check) check every T142 invariant below. The generators cover, for each of the two loans,
      `balance_tolerance_ore` absent, 0, other valid amounts up to the largest safe integer, and invalid values.

### SB1 route options (T154)

Every case starts from `fixtures/config/valid.json`, which stays unchanged: `banks[0]` has the adapter `sb1`, `banks[1]` has the adapter
`enable-banking`, no bank has `bank_key`, and `adapters` has only `enable_banking`. `S` is `{"redirect_url":
"https://app.example/consent/callback", "max_retries": 2, "retry_backoff_ms": 1000, "max_pages": 50, "request_timeout_ms": 10000}`. A case
about a field of `adapters.sb1` adds `S` with that field changed. "Rejected at" a path means `ok: false` with exactly one issue,
`invalid-schema`, at that path.

- [ ] SO1 Approved tests: two files change, and nothing else in them. In `config.enable-banking-types.test.ts`, the test "AdaptersConfig has
      exactly one optional readonly field, enable_banking: EnableBankingConfig" (E12) asks instead for exactly two optional readonly
      fields, `enable_banking: EnableBankingConfig` and `sb1: Sb1Config`; its name says so, and the import in its prelude gets `Sb1Config`.
      In `config.enable-banking.test.ts`, the entry `["adapters", "sb1"]` leaves the list of unknown keys of E3, and SO5 has the case
      instead. No other approved test, helper or fixture changes. If another approved test fails, the phase stops and reports it.
- [ ] SO2 Example: `config/example.json` has `adapters.sb1` equal to `S`, and `bank_key` `"bank-x"` on its bank with the adapter `sb1`.
      It loads with `ok: true`, and the returned values are the same.
- [ ] SO3 Absent: the fixture loads, the returned `adapters` has no `sb1` key, and no returned bank has a `bank_key` key (`in` is false).
      It also loads with only `S`, with only `bank_key` `"bank-x"` on `banks[0]`, and with both. Each is returned as given, and the rest
      of the returned config is the same as without them.
- [ ] SO4 Routes: with `S` where `max_retries`, `retry_backoff_ms`, `max_pages` and `request_timeout_ms` are `3`, `1500`, `40` and `20000`
      and `redirect_url` is `"https://app.example/other"`, the returned `adapters` has both sections, each with its own values. `S` loads
      when `banks[0]` is changed to a valid `enable-banking` bank, so that no bank has the adapter `sb1`; with `max_pages` `0` in `S`,
      that config is rejected at `adapters.sb1.max_pages`. When `banks[1]` is changed to an `sb1` bank without `aspsp`, `adapters`
      `{"sb1": S}` loads and is returned without an `enable_banking` key. With the fixture's own banks, `{"sb1": S}` is rejected at
      `adapters.enable_banking`.
- [ ] SO5 Keys: `S` without any one of its five fields is rejected at `adapters.sb1.<field>`, and `{}` gives exactly five issues, one at each
      field. An extra key `extra` or `_comment` in `S` is rejected at that key's path. `S` with `max_retry` in place of `max_retries` gives
      exactly two issues, at `adapters.sb1.max_retry` and `adapters.sb1.max_retries`. `adapters.sb1` as `1`, `"x"`, `true`, `null` or `[]`
      is rejected at `adapters.sb1`. `S` under the key `adapters.sb2` is rejected there, and `bank_keys` `"bank-x"` on `banks[0]` at
      `banks[0].bank_keys`.
- [ ] SO6 Integers: `max_retries` accepts `0`, `1` and `10` and rejects `11`; `retry_backoff_ms` accepts `0`, `1` and `60000` and rejects
      `60001`; `max_pages` accepts `1`, `2` and `1000` and rejects `0` and `1001`; `request_timeout_ms` accepts `1`, `2` and `600000` and
      rejects `0` and `600001`. Accepted values are returned unchanged. All four reject `-1`, `2.5`, `9007199254740992`, `"5"`, `""`,
      `null`, `true`, `[5]` and `{}`. Each is rejected at its own path.
- [ ] SO7 Redirect URL accepted, and returned exactly as written: `"https://app.example"`, `"https://app.example:8443/cb"`,
      `"https://App.Example/cb"`, `"https://app.example/cb?x=1"`, `"https://app.example/cb?"`, `"https://app.example/cb?u=a%40b"`,
      `"http://localhost"`, `"http://localhost:8080/cb"` and `"https://app.example/cb?state=1"`.
- [ ] SO8 Redirect URL rejected at `adapters.sb1.redirect_url`: `"http://app.example/cb"`, `"http://127.0.0.1:8080/cb"`,
      `"/consent/callback"`, `""`, `"ftp://app.example/cb"`, `"HTTPS://app.example/cb"`, `"https:app.example/cb"`,
      `" https://app.example/cb"`, `"https://app.example/cb\n"` (a line break), `"https://app.example/cb#top"`,
      `"https://user:pw@app.example/cb"`, `"https://app.example/cb?u=a@b"`, `"https://app.example\\cb"` (one backslash),
      `"https://app.example:0/cb"`, `"https://app.example:0443/cb"`, `"https://app.example:65536/cb"`, `"https://%61pp.example/cb"`,
      `"https://nøkkel.example/cb"`, `42`, `null`, `true`, `[]` and `{}`. The message of each is the same text as for that value in
      `adapters.enable_banking.redirect_url`.
- [ ] SO9 `bank_key` on `banks[0]` accepts `"bank-x"`, `"A"`, `"0"`, `"."`, `"a.b_C-9"` and 64 times `"a"`, each returned unchanged. It
      rejects `""`, 65 times `"a"`, `"bank x"`, `" bank-x"`, `"bank-x\n"` (a line break), `"bank/x"`, `"bank&x=1"`, `"bank%2Dx"`,
      `"bånk"`, `1`, `null`, `true`, `[]` and `{}` at `banks[0].bank_key`. With `banks[1]` changed to an `sb1` bank without `aspsp`,
      `"bank-x"` on both banks loads.
- [ ] SO10 Another adapter: `bank_key` `"bank-x"` on `banks[1]` is rejected at `banks[1].bank_key`, with and without `S`. `"bank x"` there
      gives exactly two issues, both `invalid-schema` at `banks[1].bank_key`. With `bank_key` `"bank-x"` and `adapter` `"other"` on
      `banks[0]`, the config is rejected at `banks[0].adapter`.
- [ ] SO11 Together and without values: a config with `version` `2`, with `redirect_url` `"https://zz-distinct-user-zz@app.example/cb"` and
      `max_pages` `987654.5` in `S`, with `bank_key` `"zz distinct key zz"` on `banks[0]` and `"zz-distinct-other-zz"` on `banks[1]`,
      gives exactly five issues: at `version`, `adapters.sb1.redirect_url`, `adapters.sb1.max_pages`, `banks[0].bank_key` and
      `banks[1].bank_key`. No issue `message` and no `formatConfigIssues` line contains `zz-distinct-user-zz`, `987654.5`,
      `zz distinct key zz` or `zz-distinct-other-zz`.
- [ ] SO12 Types, freezing and properties. Type-level test: `Sb1Config` is exported from `src/config/index.ts` and has exactly the five
      required readonly fields, `redirect_url: string` and four of type `number`; `Pick<BankConfig, "bank_key">` is exactly
      `{ readonly bank_key?: string }`. In a loaded config with `S`, the returned `adapters.sb1` is frozen. Property tests (fast-check)
      check every T154 invariant below; the generators cover `adapters.sb1` and `bank_key` absent, valid and invalid, both adapters, and
      integers inside, at and outside all limits.

### Stored baseline option (T172)

The *base* of every case is that of § Baseline rules (T131) above: `fixtures/config/valid.json` with `reconcile` and `planner_baseline`
`P` added. Its `planner_web` has the five T014 fields only. "The option" is `planner_web.stored_baseline`, and "the age" is
`planner_web.stored_baseline.old_after_days`. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`, at that
path. "Exactly" a number of issues at some paths means these and no others, all `invalid-schema`.

- [ ] OB1 Approved tests: one test changes, and nothing else in its file. In `config.planner-types.test.ts` (PL14), the check
      "PlannerWebConfig has exactly the five required readonly fields (…) and the optional access_link_file (T032)" also has
      `readonly stored_baseline?: { readonly old_after_days: number }` in its type, and its title ends in "and the optional
      access_link_file (T032) and stored_baseline (T172)". No other approved test, helper or fixture changes, and neither does
      `config/example.json`. If another approved test fails, the phase stops and reports it.
- [ ] OB2 Absent: the base loads, and so does the fixture as it is. In both, the returned `planner_web` has no `stored_baseline` key (`in`
      is false).
- [ ] OB3 Present: the base with the option `{}` loads, and the returned option deep-equals `{"old_after_days": 45}`. The rest of the
      returned config is the same as for the base. With the option `{"old_after_days": 45}` the whole returned config deep-equals that one.
- [ ] OB4 The age accepts `1`, `2`, `45`, `60`, `3649` and `3650`, each returned unchanged.
- [ ] OB5 The age rejects `0`, `-0`, `-1`, `3651`, `0.5`, `45.5`, `3650.5`, `9007199254740992`, `"45"`, `""`, `null`, `true`, `false`, `[]`,
      `[45]` and `{}` at `planner_web.stored_baseline.old_after_days`.
- [ ] OB6 The option rejects `null`, `[]`, `[{}]`, `"x"`, `""`, `3`, `0`, `true` and `false` at `planner_web.stored_baseline`.
- [ ] OB7 Keys: the options `{"note": 1}`, `{"_comment": "x"}` and `{"old_after_day": 30}` are each rejected at that key inside
      `planner_web.stored_baseline`. `planner_web.stored_baselines` `{}` is rejected there, in the base and also in the fixture, which has
      no `planner_baseline`. `stored_baseline` `{}` at the top level of the base is rejected at `stored_baseline`. The base with the
      option `{}` and without `planner_web.baseline_path_ref` is rejected at `planner_web.baseline_path_ref`.
- [ ] OB8 Without the section: the base without `planner_baseline` and with the option `{}` or `{"old_after_days": 60}` is rejected at
      `planner_baseline`, both with and without `reconcile`. With the option `null`, `[]`, `"x"`, `3` or `false` instead there are exactly
      two issues, at `planner_web.stored_baseline` and `planner_baseline`. With `{"old_after_days": 0}` there are exactly two, at the age
      and `planner_baseline`. With `{}`, and without `planner` too, there are exactly two, at `planner` and `planner_baseline`. With
      `planner_web` `null` or `"x"` and without `planner_baseline`, the config is rejected at `planner_web`.
- [ ] OB9 The section with a problem of its own, with the option `{}`: `planner_baseline` `null` is rejected at `planner_baseline`, and
      `{}` at `planner_baseline.from`. The base without `reconcile` is rejected at `reconcile`, and without `planner` at `planner`.
- [ ] OB10 No other rule; each of these loads, with the option returned unchanged: the age `1` and `3650` with `planner_baseline`
      `{"from": "2026-01-01"}` and `{"from": "2999-12-31"}`; the age `1` with `planner.past_spending_months` `100000` and
      `alerts.import_max_age_days` `3650`; the age `60` with `planner_web.access_link_file` `"/run/example-app/access-link"`, and with
      a `planner_web` that has only `baseline_path_ref` and the option.
- [ ] OB11 Together and without values: the base without `planner_baseline`, with `version` `2` and the age `987654.5`, gives exactly
      three issues, at `version`, the age and `planner_baseline`. With the age `"zz-distinct-age-zz"` the paths are the same. With the
      option `"zz-distinct-option-zz"` they are `version`, `planner_web.stored_baseline` and `planner_baseline`. No issue `message` and
      no `formatConfigIssues` line contains `987654.5` or `zz-distinct`.
- [ ] OB12 Types, freezing and properties. Type-level test: `Pick<PlannerWebConfig, "stored_baseline">` is exactly
      `{ readonly stored_baseline?: { readonly old_after_days: number } }`. The returned option is frozen (`Object.isFrozen`), both for
      `{}` and for `{"old_after_days": 60}`. Property tests (fast-check) check every T172 invariant below; the generators cover the option
      absent, `{}`, valid and invalid, integers inside, at and outside both limits, and `planner_baseline` absent and present.

### Alert mail server (T162)

Every case starts from `fixtures/config/valid.json`, which stays unchanged: its `alerts` has no `mail_server`, and it has no `backup` and no
`actual.encryption_password_ref`. `V` is `{"host": "mail.example.com", "port": 465, "user": "app-user", "from": "finance@example.com",
"password_ref": "secret:mail-password"}`. A case about a field sets `alerts.mail_server` to `V` with that field changed. `a×n` is the letter
`a` written `n` times. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`, at that path. "Exactly" a number of
issues at some paths means these and no others, all `invalid-schema`.

- [ ] MS1 Approved tests: no approved test, helper or fixture changes. If an approved test fails, the phase stops and reports it.
- [ ] MS2 Example: `config/example.json` has `alerts.mail_server` equal to `V`. It loads with `ok: true`, and the returned object deep-equals
      `V`.
- [ ] MS3 Absent and present: the fixture loads, and the returned `alerts` has no `mail_server` key (`in` is false). With `V` it loads, the
      returned object deep-equals `V`, and the rest of the returned config is the same as without it.
- [ ] MS4 `host` accepts, returned unchanged: `"mail.example.com"`, `"example.com"`, `"1.example.com"`, `"a-b.example.com"`,
      `"xn--mail-0na.example.com"`, `"mail.example.c0m"`, `a×63` + `".example.com"`, and the 253 characters of `a×63`, `a×63`, `a×63` and
      `a×61` joined by dots. It rejects the 254 characters of the same with `a×62` at the end, `a×64` + `".example.com"`, `""`, `"localhost"`,
      `"mail"`, `"Mail.example.com"`, `"mail.example.com."`, `".example.com"`, `"mail..example.com"`, `"-mail.example.com"`,
      `"mail-.example.com"`, `"ma_il.example.com"`, `"måil.example.com"`, `" mail.example.com"`, `"mail.example.com\n"` (a line break),
      `"mail.example.com:465"`, `"https://mail.example.com"`, `"mail.example.com/x"`, `"192.0.2.1"`, `"mail.example.123"`, `"[::1]"`, `1`,
      `null`, `true`, `[]` and `{}` at `alerts.mail_server.host`.
- [ ] MS5 `port` accepts `1`, `465`, `587` and `65535`, returned unchanged. It rejects `0`, `-0`, `-1`, `65536`, `465.5`,
      `9007199254740992`, `"465"`, `""`, `null`, `true`, `[465]` and `{}` at `alerts.mail_server.port`.
- [ ] MS6 `user` accepts `"app-user"`, `"a"`, `"!"`, `"~"`, `"finance@example.com"`, `"a\"b\\c"` (a quote and a backslash) and `a×254`,
      returned unchanged. It rejects `""`, `a×255`, `"app user"`, `" app-user"`, `"app-user\n"`, `"app-user\r\nQUIT"`, `"app\u0000user"`,
      `"app\u007fuser"`, `"brukår"`, `1`, `null`, `true`, `[]` and `{}` at `alerts.mail_server.user`.
- [ ] MS7 `from` accepts, returned unchanged: `"finance@example.com"`, `"a@example.com"`, `"Finance.App+x@Mail.Example.COM"`,
      `".finance..app.@example.com"`, each character of the list in "Sender address" alone before `@example.com`, `a×64` +
      `"@example.com"`, and the 254 characters of `a×64`, `@`, and `a×63`, `a×63` and `a×61` joined by dots. It rejects the 255 characters of
      the same with `a×62` at the end, `a×65` + `"@example.com"`, `""`, `"finance"`, `"finance@"`, `"@example.com"`, `"finance@localhost"`,
      `"finance@example.com."`, `"finance@-mail.example.com"`, `"finance@ex_ample.com"`, `"finance@mail.example.123"`, `"finance@[192.0.2.1]"`,
      `"a@b@example.com"`, `"<finance@example.com>"`, `"App <finance@example.com>"`, `"\"a b\"@example.com"`, `"fin ance@example.com"`,
      `" finance@example.com"`, `"finance@example.com\n"`, `"finance@example.com\r\nX: y"`, `"finånce@example.com"`, `"finance@exåmple.com"`,
      `1`, `null`, `true`, `[]` and `{}` at `alerts.mail_server.from`.
- [ ] MS8 `password_ref` rejects `"zz-plain-password"`, `"secret:"`, `"secret:Mail"`, `"mail-password"`, `""`, `1`, `null`, `true`, `[]` and
      `{}` at `alerts.mail_server.password_ref`.
- [ ] MS9 A secret of its own: with `V`, a valid `backup` (`key_ref` `"secret:backup-key"`) and `actual.encryption_password_ref`
      `"secret:actual-encryption"`, the config loads. With `password_ref` set to the value of each of the nine references there
      (`credentials_ref` of both banks and the seven other fields of the rule), it is rejected at `alerts.mail_server.password_ref`. With
      `backup.key_ref` and `store.key_ref` both equal to `password_ref`, there are exactly two issues, at `backup.key_ref` and
      `alerts.mail_server.password_ref`. With `password_ref` `"secret:store-key"`, which `store.key_ref` names, and `port` `0`, there are
      exactly two, at that field and at `alerts.mail_server.port`. With `password_ref` and `store.key_ref` both `"abc"`, there are exactly
      two, one at each.
- [ ] MS10 Keys and kind: `V` without any one field is rejected at `alerts.mail_server.<field>`, and `{}` gives exactly five issues, one at
      each. `null`, `[]`, `[V]`, `"mail.example.com"`, `""`, `465`, `true` and `false` are rejected at `alerts.mail_server`. `V` with one more
      key `secure`, `starttls`, `reject_unauthorized`, `tls`, `ca`, `servername`, `password` or `_comment` is rejected at that key's path,
      with the values `true`, `false` and `"x"`. `V` with `username` in place of `user` gives exactly two issues, at
      `alerts.mail_server.username` and `alerts.mail_server.user`. `V` as `alerts.mail_servers`, or as `mail_server` at the top level, is
      rejected there.
- [ ] MS11 No other rule, and no values: `V` loads with `user` and `from` both equal to `alerts.to`, with `from` `"a@other.example"`, and with
      port `25`. A config with `version` `2` and with `mail_server` `{"host": "zz-distinct-host-zz", "port": 987654.5, "user":
      "zz distinct user zz", "from": "zz-distinct-from-zz", "password_ref": "zz-distinct-ref-zz", "password": "zz-distinct-password-zz"}`
      gives exactly seven issues: at `version` and at each of the six keys. No issue `message` and no `formatConfigIssues` line contains
      `zz-distinct`, `zz distinct` or `987654.5`. With `password_ref` equal to `store.key_ref`, both `"secret:zz-distinct-shared-zz"`, no
      message and no line contains that name.
- [ ] MS12 Types, freezing and properties. Type-level test: `MailServerConfig` is exported from `src/config/index.ts` and has exactly the five
      required readonly fields, `host`, `user` and `from` of type `string`, `port: number` and `password_ref: SecretRef`;
      `Pick<AlertsConfig, "mail_server">` is exactly `{ readonly mail_server?: MailServerConfig }`. The returned object is frozen
      (`Object.isFrozen`). Property tests (fast-check) check every T162 invariant below; the generators cover the object absent, valid and
      with one invalid field, integers inside, at and outside both limits of `port`, and strings near the edge of each rule.

### Tax projection (T207)

Every case starts from `fixtures/config/valid.json`, which stays unchanged: its `tax` has no `projection`, and neither of its two loans has
`own_interest_percent`. `J` is `{"as_of": "2030-01-15", "monthly_wages_ore": 4000000, "holiday_month_wages_ore": 1000000,
"holiday_pay_base_ore": 48000000}`. A case about a field of the object sets `tax.projection` to `J` with that field changed. "Each amount" is each
of the three fields of `J` that end in `_ore`. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`, at that path.
"Exactly" a number of issues at some paths means these and no others, all `invalid-schema`. Shares are compared with core `rateEquals`.

- [ ] TJ1 Approved tests: only four files change, by one line for each of seven objects. In `src/tax/withholding.card.test.ts`, what `tableTax`
      and `percentTax` return gets `projection: null,`. The loans `LOAN_F` and `LOAN_Q` in `tests/helpers/schedule-from-config.ts`, `LOAN_S` and
      `LOAN_P` in `tests/helpers/schedule-input.ts`, and the one that `loanOf` returns in `tests/helpers/stored-baseline.ts` get
      `own_interest_percent: null,`. Nothing else in these files changes, and no other approved test, helper or fixture does. If another
      approved test fails, the phase stops and reports it.
- [ ] TJ2 Example: `config/example.json` has `tax.projection` equal to `J` with `as_of` `"2026-01-15"`. Its `loans[1]` has
      `own_interest_percent` `"50"`, and `loans[0]` does not have the field. It loads with `ok: true`. The returned `projection` deep-equals the
      one in the file, and the returned shares are `parsePercent("50")` for `loans[1]` and `null` for `loans[0]`.
- [ ] TJ3 Absent and null: the fixture loads. The returned `tax` has the key `projection`, and each returned loan the key `own_interest_percent`
      (`in` is true), all with the value `null`. With `null` in the input for all three, the whole returned config deep-equals that one.
- [ ] TJ4 Present: with `J`, the returned `projection` deep-equals `J`, and the rest of the returned config is the same as without it. With
      `own_interest_percent` `"50"` on one loan, for each of the two in turn, that loan returns `parsePercent("50")`, and the rest of the
      returned config, the other loan included, is the same as without the field.
- [ ] TJ5 `as_of` accepts `"2030-01-15"`, `"2028-02-29"`, `"1999-12-31"` and `"2101-01-01"`, returned unchanged. It rejects `"2030-02-29"`,
      `"2030-13-01"`, `"2030-1-15"`, `"15.01.2030"`, `"2030-01-15T00:00:00Z"`, `" 2030-01-15"`, `"2030-01-15\n"` (a line break), `""`,
      `20300115`, `null`, `true`, `[]` and `{}` at `tax.projection.as_of`.
- [ ] TJ6 Each amount accepts `null`, `0`, `1`, `4000000` and `9007199254740991`, returned unchanged. Each rejects `-1`, `-0`, `0.5`, `2500.5`,
      `9007199254740992`, `"4000000"`, `""`, `true`, `false`, `[]`, `[4000000]` and `{}` at `tax.projection.<field>`.
- [ ] TJ7 `own_interest_percent` accepts `"0"`, `"0.01"`, `"33.33"`, `"50"`, `"99.99"`, `"100"` and `"100.00"` on `loans[0]` and on `loans[1]`.
      The returned value equals `parsePercent` of the string, so `"0"` is returned as a share of zero and not as `null`. On `loans[0]` it rejects
      `"100.01"`, `"150"`, `"-1"`, `"-0"`, `"+50"`, `"1e1"`, `"50%"`, `"50,5"`, `" 50"`, `".5"`, `"50."`, `""`, `"abc"`, `"0."` followed by 19 times
      `1`, `50`, `0.5`, `true`, `false`, `[]`, `["50"]` and `{}` at `loans[0].own_interest_percent`. `"100.01"` on `loans[1]` is rejected at
      `loans[1].own_interest_percent`.
- [ ] TJ8 Keys and kind: `J` without any one field is rejected at `tax.projection.<field>`, and `{}` gives exactly four issues, one at each field.
      `[]`, `[J]`, `"2030-01-15"`, `""`, `4000000`, `0`, `true` and `false` are rejected at `tax.projection`. `J` with one more key `note` or
      `_comment` is rejected at that key's path. `J` with `monthly_wage_ore` in place of `monthly_wages_ore` gives exactly two issues, at these
      two keys of `tax.projection`. `J` as `tax.projections`, `J` as `projection` at the top level, and `"50"` as `loans[0].own_interest` are
      rejected at `tax.projections`, `projection` and `loans[0].own_interest`.
- [ ] TJ9 No cross-field check; each of these loads, with the new fields returned unchanged: `J` with each `tax.income_year` `2000`, `2029` and
      `2100`; `J` with `holiday_month_wages_ore` `5000000`; `J` with all three amounts `null`; `J` with `tax.expected_interest_ore` `null` and
      `15000000`; `"100"` on both loans; `"50"` on `loans[0]` only, without and with `J`.
- [ ] TJ10 Together and without values: a config with `version` `2`, with `tax.projection` `{"as_of": "zz-distinct-day-zz", "monthly_wages_ore":
      987654.5, "holiday_month_wages_ore": "zz-distinct-wages-zz", "holiday_pay_base_ore": -7654321}`, and with `own_interest_percent`
      `"zz-distinct-share-zz"` on `loans[0]` and `"765.4321"` on `loans[1]`, gives exactly seven issues: at `version`, at the four fields of the
      object and at the field of each loan. No issue `message` and no `formatConfigIssues` line contains `zz-distinct`, `987654.5`, `7654321` or
      `765.4321`.
- [ ] TJ11 Types and freezing (type-level test, plus `Object.isFrozen`): `TaxProjectionConfig` is exported from `src/config/index.ts` and is exactly
      the type above, with four required readonly fields. `Pick<TaxConfig, "projection">` is exactly `{ readonly projection: TaxProjectionConfig |
      null }`, and `Pick<LoanConfig, "own_interest_percent">` is exactly `{ readonly own_interest_percent: Rate | null }`, so neither is optional
      in the type. In a config loaded with `J` and a share on `loans[0]`, the returned `tax`, its `projection` and both loans are frozen.
- [ ] TJ12 Property tests (fast-check) check every T207 invariant below. The generators cover the object absent, null, valid and with one invalid
      field; each amount null, 0, other valid amounts up to the largest safe integer, and invalid values; and, for each of the two loans, the
      share absent, null, from 0 to 100 with up to 18 decimals, above 100, and other invalid values.

## Invariants

- No owner-specific value is ever committed; the repo holds only `config/example.json`.
- The loader validates with zod and fails closed with a clear message; no partial config.
- Secrets are referenced (e.g. environment variable names or file paths), never stored inline.
- Money amounts in config are integer øre; rates are decimal strings.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

Property-test invariants (T002):
- `parseConfig(x)` is either `ok` with a value that passes every rule above, or not `ok` with a non-empty `issues` list; never throws for any JSON value.
- For any valid config, re-serialising the returned value to JSON (money as integers, rates via the original strings) and parsing again gives an equal config.
- Adding any unknown key to any object in a valid config makes it invalid.
- No `issue.message` contains a value from the input (fuzzed string and number values).

Property-test invariants (T010; the T002 generators cover `ingest`, `pending_match` and
`stable_id_field`):
- In every `ok` config, each profile has `stable_id_field` exactly when `pending_has_stable_id` is
  true.
- In every `ok` config, each present `pending_match` has at least one of `window_days` and
  `amount_tolerance_ore`. Every day count and tolerance is a safe integer ≥ 0, and
  `pending_stale_after_days` ≥ 1.
- Flipping `pending_has_stable_id` on any profile of a valid config, without changing
  `stable_id_field`, makes it invalid, with an issue at that profile's `stable_id_field`.
- Validity does not depend on how `pending_stale_after_days` relates to any window value.

Property-test invariants (T011; the T002 generators cover `adapters`, `aspsp` and `balance_type`):
- In every `ok` config, each bank has `aspsp` exactly when its `adapter` is `"enable-banking"`. Every
  such bank has a non-null `profile` whose profile has `balance_type`. When any such bank exists,
  `adapters.enable_banking` is present.
- In every `ok` config, `adapters` is present. When `adapters.enable_banking` is present, its four
  integers are safe integers, with `max_retries` and `retry_backoff_ms` ≥ 0 and `max_pages` and
  `request_timeout_ms` ≥ 1.
- Removing `adapters.enable_banking` from a valid config keeps it valid exactly when no bank has
  `adapter: "enable-banking"`.
- Switching any `sb1` bank of a valid config to `"enable-banking"`, with nothing else changed, makes
  it invalid with an issue at that bank's `aspsp`.

Property-test invariants (T014; the T002 generators cover `planner` and `planner_web`):
- In every `ok` config, `planner` is present whenever `planner_web` is present.
- In every `ok` config with `planner`, `savings` has `monthly_ore` exactly when its `kind` is
  `"amount"` and `percent` exactly when it is `"percent"`; a `percent` lies between 0 and 100
  inclusive; `past_spending_months` is a safe integer ≥ 1.
- In every `ok` config with `planner_web`, all five T014 fields are present, `port` is in 1024–65535,
  `session_idle_minutes` in 1–1440, and `allowed_hosts` has no repeats and every entry matches the
  host grammar in §Validation rules.
- Removing `planner_web` from a valid config keeps it valid. Removing `planner` from a valid config
  keeps it valid exactly when `planner_web` is absent (since T131: and `planner_baseline` too).
- Removing any defaulted field (`past_spending_months`, `port`, `allowed_hosts`,
  `session_idle_minutes`, `cookie_secure`) from a valid config gives the same returned config, except
  that field equals its default.
- Upper-casing any letter of an `allowed_hosts` entry makes a valid config invalid, with an issue at
  that entry.

Property-test invariants (T020; generated `server_url` strings and unknown key names):
- For any string `s` set as `actual.server_url` in a valid config: when the result is `ok`, `s` has no
  whitespace or control character and no `?`, `#`, `@` or `\`, starts with `https://` + a non-`/`
  character or with `http://localhost` + end, `:` or `/`, `new URL(s)` succeeds, and the returned
  `server_url` is `s` exactly. When the result is not `ok` and the rest of the config is valid,
  there is exactly one issue, at `actual.server_url`.
- Inserting any one of `?`, `#`, `@`, `\`, a space, a tab, `\n`, U+0000 or U+00A0 at any position
  of a valid `server_url` makes the config invalid, with an issue at `actual.server_url`.
- Upper-casing any letter of the scheme of a valid `server_url`, or of `localhost` in a valid
  `http://localhost` value, makes the config invalid, with an issue at `actual.server_url`.
- For any key `k` added to `actual` that is not `server_url`, `budget_ref`, `api_key_ref` or
  `__proto__`, there is an issue at `actual.<k>` when `k` matches `^[A-Za-z0-9_.-]{1,64}$`, and
  otherwise at `actual.<unprintable key>`. In the second case no issue `path` or `message` contains
  `k` (for `k` of at least 4 characters that is not a substring of a fixed message or of the
  placeholder).
- `formatConfigIssues(error)` always has exactly `error.issues.length` lines, whatever the key names.

Property-test invariants (T028; generated `redirect_url` strings):
- For any string `s` set as `adapters.enable_banking.redirect_url` in a valid config: when the result
  is `ok`, `s` has no whitespace or control character and no `#`, `@` or `\`, starts with `https://` +
  a non-`/` character or with `http://localhost` + end, `:`, `/` or `?`, `new URL(s)` succeeds, and
  the returned `redirect_url` is `s` exactly. When the result is not `ok`, there is exactly one issue,
  at `adapters.enable_banking.redirect_url`.
- Inserting any one of `#`, `@`, `\`, a space, a tab, `\n`, U+0000 or U+00A0 at any position of a
  valid `redirect_url` makes the config invalid, with an issue at that path.
- Upper-casing any letter of the scheme of a valid `redirect_url`, or of `localhost` in a valid
  `http://localhost` value, makes the config invalid, with an issue at that path.
- Every string that is valid as `actual.server_url` is valid as `redirect_url`. A string without `?`
  that is valid as `redirect_url` is valid as `actual.server_url`.

Property-test invariants (T030; each holds for `actual.server_url` and for
`adapters.enable_banking.redirect_url`; "valid values" are those of U1, or of R1 and R2, with the
accepted values of N1 and N4–N7 for that field):
- For any string `s` set as the field: when the result is `ok`, every character of `s` is in
  U+0021–U+007E, the authority of `s` has no `%`, and the text after the host in the authority is empty
  or `:` followed by a decimal 1–65535 without a leading zero.
- Inserting any one character above U+007F at any position of a valid value makes the config invalid,
  with an issue at that field.
- Inserting a `%` at any position from directly after `//` to the end of the authority of a valid
  value makes the config invalid, with an issue at that field.
- For any integer `p` from 0 to 99999, and any base in `https://app.example`, `http://localhost` and
  `https://[::1]`, with or without the path `/cb` after the port: the URL with the port `:p` is valid
  exactly when `p` is 1–65535. With one or more zeros put before the digits of `p`, it is never valid.

Property-test invariants (T033; the generators cover the two loan options, both kinds of loan and both
forms):
- In every `ok` config, each loan has an `interest_rounding` that is one of the five modes and a
  `max_schedule_rows` that is a safe integer ≥ 1. Each serial loan has `principal_ore`, `term_months` and
  `start_date`.
- Removing either option from a loan of a valid config gives the same returned config, except that the
  field equals its default.
- Changing an annuity that has only `monthly_payment_ore` to `"serial"` makes a valid config invalid, with
  an issue at that loan.

Property-test invariants (T038; generators as in DX15):
- In every `ok` config, each loan has the four fields. `after_extra_payment` is `"keep-term"` or
  `"keep-payment"`, and `after_payment_holiday` is `"extend"` or `"keep-end"`. Every extra has a valid
  date and an `amount_ore` that is a safe integer > 0, and the extra dates are strictly increasing. Every
  holiday has valid dates with `from ≤ to`, a kind of `"principal"` or `"full"`, and each `from` is later
  than the previous holiday's `to`.
- For a valid config, the returned lists equal the input lists, entry by entry and in order.
- Removing any of the four fields from a loan of a valid config gives the same returned config, except that
  the field equals its default.
- Swapping two extras with different dates, or two holidays, in a valid config makes it invalid, with an
  issue at the later index's `date` (extras) or `from` (holidays).
- Validity of the new fields does not depend on `start_date`, `term_months`, `payment_day`,
  `amortisation` or the form of the loan: changing any of those, while the loan stays valid by its own
  rules, does not add or remove an issue under `extra_payments`, `payment_holidays` or the two options.

Property-test invariants (T060; generators as in AS12):
- In every `ok` config, each account's `actual` is absent or has a non-empty `account_id` and a valid
  `start_date`, and the `account_id` values of all mapped accounts are pairwise different.
  `max_deletes_per_account` is a safe integer ≥ 0 and `step_timeout_ms` an integer from 1 to 2147483647.
- For any string `s` set as `actual.work_dir` in a valid config: when the result is `ok`, `s` is not
  empty, starts with `/`, has no `..` segment, no `*`, no whitespace and no control character, and the
  returned `work_dir` is `s` exactly. When the result is not `ok`, there is exactly one issue, at
  `actual.work_dir`.
- Inserting any one of `*`, a space, a tab, `\n`, U+0000 or U+00A0 at any position of a valid `work_dir`,
  or appending `/..`, makes the config invalid, with an issue at `actual.work_dir`.
- For a list of accounts whose `account_id` values are all valid, the number of repeat issues equals the
  number of mapped accounts minus the number of different ids. Each is at the `account_id` of an account
  whose id an earlier account already has, and the first account with each id has no issue there.
- Removing `actual` from any account, or removing `encryption_password_ref`, keeps a valid config valid and
  changes nothing else in the returned config.
- Validity does not depend on `start_date` values relative to each other, to a loan's dates or to the
  app's account ids: changing a valid `start_date` to another valid date adds or removes no issue.

Property-test invariants (T066; generators as in FS10):
- In every `ok` config, `sync.max_fetches_per_day` is absent or a safe integer ≥ 1. `ingest.fetch` is absent
  or has exactly its three fields, each an integer inside its bounds.
- For any integer `n` from −10 to 5000 set as one field of a valid `ingest.fetch`, the config is valid
  exactly when `n` is inside that field's bounds. When it is not, there is exactly one issue, at that field.
- The new fields are returned exactly as in the input: present with the same value, or absent.
- Removing `sync.max_fetches_per_day` or `ingest.fetch` from a valid config keeps it valid and changes
  nothing else in the returned config.
- Validity does not depend on how the new fields relate to each other, to the number of `sync.times` or to
  `pending_stale_after_days`: changing one of these to another value that is valid by its own rule adds or
  removes no issue.

Property-test invariants (T087; generators as in BS10):
- In every `ok` config, each profile's `balance_check` is absent or has exactly its two fields, a boolean and one of
  the two signs, and each account's `balance_check_from` is absent or a valid date.
- The new fields are returned exactly as in the input: present with the same value, or absent.
- Removing `balance_check` from any profile, or `balance_check_from` from any account, of a valid config keeps it
  valid and changes nothing else in the returned config.
- For any JSON value other than the two signs set as `sign` of a valid `balance_check`, there is exactly one issue, at
  that `sign`. The same holds for any JSON value other than `true` and `false` set as `includes_pending`, at that
  field.
- Validity does not depend on how the new fields relate to each other or to `balance_type` on a profile that no
  `enable-banking` bank names, `amount_sign`, the kind of the account or `actual.start_date`: changing one of these to
  another value that is valid by its own rule adds or removes no issue.

Property-test invariants (T091; generators as in RC9):
- In every `ok` config, `reconcile` is absent or has exactly the field `transfer_match_days`, an integer from 0 to 31.
- The section is returned exactly as in the input: present with the same value, or absent.
- For any integer `n` from −100 to 100 set as `transfer_match_days` in a valid config, the config is valid exactly when
  `n` is from 0 to 31. When it is not, there is exactly one issue, at `reconcile.transfer_match_days`.
- For any JSON value other than an integer from 0 to 31 set as `transfer_match_days`, there is exactly one issue, at
  that field.
- Removing `reconcile` from a valid config without `planner_baseline` (T131) keeps it valid and changes nothing else in the returned
  config.
- Validity does not depend on how `transfer_match_days` relates to `ingest.pending_match_window_days` or
  `ingest.pending_stale_after_days`: changing one of these to another value that is valid by its own rule adds or
  removes no issue.

Property-test invariants (T099; generators as in TI10):
- In every `ok` config, `tax` has the key `card_interest_ore`, and its value is `null` or a safe integer ≥ 0.
- The returned value is the one in the input, and `null` when the input has none. So `null` is returned only for an absent
  field or `null`, and `0` only for `0`.
- For any JSON value that is neither `null` nor a core `Money` ≥ 0, there is exactly one issue, at
  `tax.card_interest_ore`.
- Removing `card_interest_ore` from a valid config keeps it valid, and changes nothing in the returned config but that
  value, which becomes `null`.
- Validity does not depend on how `card_interest_ore` relates to `tax.expected_interest_ore`, `tax.income_year` or
  `alerts.tax_card_gap_ore`: changing one of these to another value that is valid by its own rule adds or removes no
  issue.

Property-test invariants (T106; generators as in MA10):
- In every `ok` config, `alerts` has the key `import_max_age_days`, and its value is an integer from 1 to 3650.
- The returned value is the one in the input, and `3` when the input has none.
- For any integer `n` from −100 to 3750 set as `import_max_age_days` in a valid config, the config is valid exactly when
  `n` is from 1 to 3650. When it is not, there is exactly one issue, at `alerts.import_max_age_days`.
- For any JSON value other than an integer from 1 to 3650 set as `import_max_age_days`, there is exactly one issue, at that
  field.
- Removing `import_max_age_days` from a valid config keeps it valid, and changes nothing in the returned config but that
  value, which becomes `3`.
- Validity does not depend on how `import_max_age_days` relates to `alerts.consent_warn_days` or to the day counts of
  `ingest.fetch`: changing one of these to another value that is valid by its own rule adds or removes no issue.

Property-test invariants (T117; generators as in BK11):
- In every `ok` config, `backup` is absent or has exactly the fields `dir` and `key_ref`. `dir` starts with `/` and has no `..`
  segment, and `key_ref` is a `SecretRef` other than `store.key_ref`.
- The section is returned exactly as in the input: present with the same values, or absent.
- For any two secret names `m` and `n`, a valid config with `store.key_ref` set to `secret:<m>` and `backup.key_ref` to
  `secret:<n>` is valid exactly when `m` and `n` differ. When they are equal, there is exactly one issue, at `backup.key_ref`.
  (Since T162: in a config without `alerts.mail_server`, or whose `password_ref` there is neither `secret:<m>` nor `secret:<n>`.)
- For any JSON value that is not a `SecretRef` set as `key_ref` of a valid `backup`, there is exactly one issue, at that field.
  The same holds for `dir` and any JSON value that breaks its rule.
- Removing `backup` from a valid config keeps it valid and changes nothing else in the returned config.
- Validity does not depend on how `backup` relates to `store.path_ref`, `store.tables_dir` or `actual.work_dir`: changing one of
  these to another value that is valid by its own rule adds or removes no issue. (Since T162: as long as `store.path_ref` is not equal
  to `alerts.mail_server.password_ref`, before or after the change.)

Property-test invariants (T131; generators as in BL12):
- In every `ok` config, `planner_baseline` is absent, or `planner` and `reconcile` are present and the section has a valid `from` and
  its three lists. The ids of each list are pairwise different and match the id rule, and no category has the id `unsorted`. Every
  rule has at least one matcher, and every matcher has at least one of the three texts. Every `account` in a matcher is the id of an
  account with `on_budget: true`.
- For a valid config, the returned section equals the input, in the same order, with only the defaults added. Removing a field
  whose value is its default changes nothing in the returned config.
- Removing `planner_baseline` from a valid config without `planner_web.stored_baseline` (T172) keeps it valid and changes nothing else in
  the returned config.
- Removing `planner` from a valid config that has the section gives exactly one issue, at `planner`, with and without `planner_web`.
  Removing `reconcile` from it gives exactly one issue, at `reconcile`.
- For a list whose ids all match the id rule, the number of repeat issues is the number of rules minus the number of different ids.
  Each is at a rule whose id an earlier rule of the list already has.
- For any string `s` set as `party_name_contains` or `description_contains` in a valid config, the config is valid exactly when `s` has
  a character that `\s` does not match. For `party_account` the character is also not `.` or `-`. When the config is not
  valid, there is exactly one issue, at that text.
- For any string `s` set as a `label`, the config is valid exactly when `s.length` is from 1 to 100.
- Reversing the rules of a list, or the matchers of a rule, keeps a valid config valid and only reverses them in the returned config.
- Validity does not depend on how `from` relates to any other date, or a rule to `loans[].detection`: changing one of these to another
  value that is valid by its own rule adds or removes no issue.

Property-test invariants (T142; generators as in BT10):
- In every `ok` config, each loan has the key `balance_tolerance_ore`, and its value is a safe integer ≥ 0 and not `-0`.
- The returned value of each loan is the one in the input, and `0` when that loan has none in the input.
- For any safe integer `n` other than `-0` set as `balance_tolerance_ore` on a loan of a valid config, the config is valid exactly when
  `n ≥ 0`. When it is not, there is exactly one issue, at that loan's `balance_tolerance_ore`.
- For any JSON value other than a safe integer ≥ 0 set as `balance_tolerance_ore`, and for `-0`, there is exactly one issue, at that
  field.
- Removing `balance_tolerance_ore` from a loan of a valid config keeps it valid, and changes nothing in the returned config but that
  loan's value, which becomes `0`.
- Validity does not depend on how `balance_tolerance_ore` relates to `principal_ore`, `monthly_payment_ore`, the field of the other loan
  or `alerts.balance_mismatch_tolerance_ore`: changing one of these to another value that is valid by its own rule adds or removes no
  issue.

Property-test invariants (T154; generators as in SO12):
- In every `ok` config, `adapters.sb1`, when present, has exactly the five fields, and its four integers are within the limits of
  § Validation rules (T154). Each `bank_key` matches `^[A-Za-z0-9._-]{1,64}$` and is on a bank with the adapter `sb1`.
- In every `ok` config, the returned `adapters.sb1` and each `bank_key` equal those of the input, and are absent when the input has none.
- For any safe integer `n` other than `-0` set as one of the four integers of `adapters.sb1` in a valid config, the config is valid exactly
  when `n` is within that field's limits. When it is not, there is exactly one issue, at that field.
- For any JSON value set as `adapters.sb1.redirect_url`, and in turn as `adapters.enable_banking.redirect_url`, in a valid config with both
  sections, both configs are valid or neither is. When neither is, each has exactly one issue, at its own path, with the same message.
- For any string `s` set as the `bank_key` of an `sb1` bank in a valid config, the config is valid exactly when `s` matches the pattern.
  When it does not, there is exactly one issue, at that `bank_key`.
- Removing `adapters.sb1` or any `bank_key` from a valid config keeps it valid, and changes nothing else in the returned config.
- Adding a `bank_key` to any `enable-banking` bank of a valid config makes it invalid, with an issue at that `bank_key`.

Property-test invariants (T172; generators as in OB12):
- In every `ok` config, `planner_web.stored_baseline` is absent, or it has exactly the key `old_after_days`, an integer from 1 to 3650,
  and `planner_baseline`, `planner` and `reconcile` are present.
- In every `ok` config, the returned object is there exactly when the input has it, and its `old_after_days` is that of the input, or `45`
  when the input has none.
- For any safe integer `n` other than `-0` set as `old_after_days` in a valid config that has the object, the config is valid exactly when
  `n` is from 1 to 3650. When it is not, there is exactly one issue, at that field. The same one issue is there for any JSON value that is
  not an integer.
- For any JSON value that is no object set as `stored_baseline` in a valid config that has `planner_baseline`, there is exactly one issue,
  at `planner_web.stored_baseline`.
- Adding `stored_baseline` `{}` to the `planner_web` of a valid config without it keeps the config valid exactly when `planner_baseline`
  is present. When it is absent, there is exactly one issue, at `planner_baseline`.
- Removing `stored_baseline` from a valid config keeps it valid and changes nothing else in the returned config.
- Removing `planner_baseline` from a valid config that has `stored_baseline` gives exactly one issue, at `planner_baseline`.
- Validity does not depend on how `old_after_days` relates to `planner_baseline.from`, `planner.past_spending_months` or
  `alerts.import_max_age_days`: changing one of these to another value that is valid by its own rule adds or removes no issue.

Property-test invariants (T162; generators as in MS12):
- In every `ok` config, `alerts.mail_server` is absent or has exactly the five fields, each within its rule of § Validation rules (T162), and
  `password_ref` differs from every other reference in the config.
- The object is returned exactly as in the input: present with the same values, or absent.
- In every `ok` config with the object, `host`, `user` and `from` hold only characters from U+0021 to U+007E, and `host` and `from` hold no `<`
  or `>`. So none of them holds a line break.
- For any safe integer `n` other than `-0` set as `port` in a valid config with the object, the config is valid exactly when `n` is from 1 to
  65535. When it is not, there is exactly one issue, at that field.
- For any JSON value that breaks the rule of one field, set as that field in a valid config with the object, there is exactly one issue, at that
  field. For any JSON value that is no object, set as `mail_server`, there is exactly one issue, at `alerts.mail_server`.
- For any two secret names `m` and `n`, a valid config with `password_ref` set to `secret:<m>` and one other reference to `secret:<n>`, where
  no further reference has one of these names, is valid exactly when `m` and `n` differ. When they are equal, there is exactly one issue, at
  `alerts.mail_server.password_ref`.
- Adding to the object of a valid config a key of 1 to 64 letters `a`–`z` that is none of the five gives exactly one issue, at that key.
- Removing `mail_server` from a valid config keeps it valid and changes nothing else in the returned config.
- Validity does not depend on how `from` and `user` relate to `alerts.to`: changing one of these to another value that is valid by its own rule
  adds or removes no issue.

Property-test invariants (T207; generators as in TJ12):
- In every `ok` config, `tax` has the key `projection`. Its value is `null`, or an object with exactly the four fields, where `as_of` is a valid
  date and each amount is `null` or a safe integer ≥ 0 and not `-0`.
- In every `ok` config, each loan has the key `own_interest_percent`, and its value is `null` or a Rate from 0 to 1, both included.
- The returned object and amounts are those of the input, and each returned share equals `parsePercent` of the input. `null` is returned only for
  `null` or, for the two optional fields, an absent field.
- For any JSON value that is neither `null` nor a core `Money` ≥ 0, set as one of the amounts in a valid config with the object, there is exactly
  one issue, at that field.
- For any whole number of hundredths `n` from 0 to 20000, written as a percent string with two decimals and set as a loan's share in a valid
  config, the config is valid exactly when `n ≤ 10000`. When it is not, there is exactly one issue, at that field.
- For any JSON value that is neither `null` nor a string, set as a loan's share in a valid config, there is exactly one issue, at that field.
- Removing `projection`, or the share of a loan, from a valid config keeps it valid, and changes nothing in the returned config but that value,
  which becomes `null`.
- Validity does not depend on how the new fields relate to each other, to `tax.income_year` or to `tax.expected_interest_ore`: changing one of these
  to another value that is valid by its own rule adds or removes no issue.

## Synthetic examples

Every example and fixture carries `"_synthetic": true`. `config/example.json` is the full example.

| Input change to a valid synthetic config | Result |
|---|---|
| none | `ok: true` |
| `"version": 2` | `invalid-schema` at `version` |
| `accounts[0].bank: "bank-z"` (no such bank) | `invalid-reference` at `accounts[0].bank` |
| `banks[0].credentials_ref: "abc123token"` | `invalid-schema` at `banks[0].credentials_ref`; the message does not contain `abc123token` |
| `loans[0].monthly_payment_ore: 2500.5` | `invalid-schema` at `loans[0].monthly_payment_ore` |
| `loans[0].rate.value: 5.25` (number) | `invalid-schema` at `loans[0].rate.value` |
| `sync.times: ["16:00", "06:00"]` | `invalid-schema` at `sync.times` |
| `tax.withholding: "table"`, no `table_number` | `invalid-schema` at `tax.table_number` |
| extra key `accounts[1].colour` | `invalid-schema` at `accounts[1].colour` |
| `"version": 2` and `accounts[0].bank: "bank-z"` | two issues, both reported |
| no `ingest` key (T010) | `invalid-schema` at `ingest` |
| `ingest.pending_stale_after_days: 0` | `invalid-schema` at `ingest.pending_stale_after_days` |
| `ingest.pending_amount_tolerance_ore: 50.5` | `invalid-schema` at `ingest.pending_amount_tolerance_ore` |
| `profiles.p1.pending_match: {}` | `invalid-schema` at `profiles.p1.pending_match` |
| `profiles.p1.pending_match: {"window_days": 0}` | `ok: true` |
| `profiles.p1.pending_has_stable_id: true`, no `stable_id_field` | `invalid-schema` at `profiles.p1.stable_id_field` |
| `profiles.p1.pending_has_stable_id: false`, `stable_id_field: "entry_reference"` | `invalid-schema` at `profiles.p1.stable_id_field` |
| `ingest.pending_stale_after_days: 1`, `ingest.pending_match_window_days: 30` | `ok: true` (no cross-check) |
| no `adapters` key, an EB bank present (T011) | `invalid-schema` at `adapters.enable_banking` |
| no `adapters` key, no EB bank | `ok: true`, returned `adapters` is `{}` |
| `adapters.enable_banking.max_pages: 0` | `invalid-schema` at `adapters.enable_banking.max_pages` |
| `adapters.enable_banking.max_retries: 0` | `ok: true` |
| `adapters.enable_banking.redirect_url: "http://app.example/cb"` | `invalid-schema` at `adapters.enable_banking.redirect_url` |
| `adapters.enable_banking.redirect_url: "http://localhost:8080/cb"` | `ok: true` |
| `adapters.enable_banking.redirect_url: "https://app.example/cb#top"` | `invalid-schema` at `adapters.enable_banking.redirect_url` |
| `adapters.enable_banking.redirect_url: "https://app.example/cb?"` (T028) | `ok: true`, returned unchanged |
| `adapters.enable_banking.redirect_url: " https://app.example/cb"` (T028) | `invalid-schema` at `adapters.enable_banking.redirect_url` (leading space) |
| `adapters.enable_banking.redirect_url: "https:app.example/cb"` (T028) | `invalid-schema` at `adapters.enable_banking.redirect_url` (no `//`) |
| `adapters.enable_banking.redirect_url: "https://app.example/cb?u=a@b"` (T028) | `invalid-schema` at `adapters.enable_banking.redirect_url`; with `?u=a%40b` it loads |
| `banks[1]` (EB) without `aspsp` | `invalid-schema` at `banks[1].aspsp` |
| `banks[0]` (sb1) with `aspsp: {"name": "Example Bank", "country": "NO"}` | `invalid-schema` at `banks[0].aspsp` |
| `banks[1].aspsp.country: "no"` | `invalid-schema` at `banks[1].aspsp.country` |
| `banks[1].profile: null` (EB) | `invalid-schema` at `banks[1].profile` |
| `profiles.p1.balance_type` removed, `p1` named by an EB bank | `invalid-schema` at `profiles.p1.balance_type` |
| `profiles.p1.balance_type` removed, `p1` named by no EB bank | `ok: true` |
| no `planner`, no `planner_web` (T014) | `ok: true`; neither key in the returned config |
| `planner_web` present, no `planner` | `invalid-schema` at `planner` |
| `planner.savings: {"kind": "amount"}` | `invalid-schema` at `planner.savings.monthly_ore` |
| `planner.savings: {"kind": "percent", "percent": "10", "monthly_ore": 0}` | `invalid-schema` at `planner.savings.monthly_ore` |
| `planner.savings.percent: "100"` | `ok: true` |
| `planner.savings.percent: "100.01"` | `invalid-schema` at `planner.savings.percent` |
| `planner.past_spending_months` removed | `ok: true`, returned value `6` |
| `planner_web: {"baseline_path_ref": "secret:planner-baseline-path"}` | `ok: true`, defaults 8790, `[]`, 30, `false` |
| `planner_web.access_link_file: "/run/example-app/access-link"` (T032) | `ok: true`, returned unchanged |
| `planner_web.access_link_file: "access-link"` (T032) | `invalid-schema` at `planner_web.access_link_file` |
| `planner_web.port: 80` | `invalid-schema` at `planner_web.port` |
| `planner_web.session_idle_minutes: 1441` | `invalid-schema` at `planner_web.session_idle_minutes` |
| `planner_web.allowed_hosts: ["planner.example", "Planner.example"]` | `invalid-schema` at `planner_web.allowed_hosts[1]` |
| `planner_web.allowed_hosts: ["planner.example", "planner.example"]` | `invalid-schema` at `planner_web.allowed_hosts[1]` |
| `planner_web.allowed_hosts: ["https://planner.example"]` | `invalid-schema` at `planner_web.allowed_hosts[0]` |
| `actual.server_url: "https://actual.example:5006/budget/"` (T020) | `ok: true`, returned unchanged |
| `actual.server_url: "http://localhost:5006"` | `ok: true` |
| `actual.server_url: "https://actual.example/#"` | `invalid-schema` at `actual.server_url` (empty fragment) |
| `actual.server_url: "https://@actual.example"` | `invalid-schema` at `actual.server_url` (empty user info) |
| `actual.server_url: " https://actual.example"` | `invalid-schema` at `actual.server_url` (leading space) |
| `actual.server_url: "https:actual.example"` | `invalid-schema` at `actual.server_url` (no `//`) |
| `actual.server_url: "http://LOCALHOST:5006"` | `invalid-schema` at `actual.server_url` |
| `actual.server_url: "http://127.0.0.1:5006"` | `invalid-schema` at `actual.server_url` |
| `actual.server_url: "https://actual.example:0"` (T030) | `invalid-schema` at `actual.server_url` (port zero) |
| `actual.server_url: "https://actual.example:"` (T030) | `invalid-schema` at `actual.server_url` (empty port) |
| `actual.server_url: "https://actual.example:443"` (T030) | `ok: true`, returned unchanged |
| `actual.server_url: "https://nøkkel.example"` (T030) | `invalid-schema` at `actual.server_url`; `"https://xn--nkkel-vua.example"` loads |
| `actual.server_url: "https://%61ctual.example"` (T030) | `invalid-schema` at `actual.server_url` (`%` in the host) |
| `adapters.enable_banking.redirect_url: "http://localhost:0/cb"` (T030) | `invalid-schema` at `adapters.enable_banking.redirect_url` |
| `adapters.enable_banking.redirect_url: "https://app.example/cb?x=ø"` (T030) | `invalid-schema` at `adapters.enable_banking.redirect_url`; with `?x=%C3%B8` it loads |
| `actual.api_key_ref` and `actual.budget_ref` both `"secret:actual-shared"` | `ok: true` |
| extra key `actual["zz_extra-key.1"]` | `invalid-schema` at `actual.zz_extra-key.1` |
| extra key `actual["bad key"]` | `invalid-schema` at `actual.<unprintable key>` |
| extra key `actual["x\nf.json: forged: line"]` | `invalid-schema` at `actual.<unprintable key>`; one output line per issue |
| `loans[0].interest_rounding: "floor"`, `loans[0].max_schedule_rows: 600` (T033) | `ok: true`, returned unchanged |
| neither option on `loans[0]` (T033) | `ok: true`, returned `"half-away-from-zero"` and `1200` |
| `loans[0].interest_rounding: "round"` (T033) | `invalid-schema` at `loans[0].interest_rounding` |
| `loans[0].max_schedule_rows: 0` (T033) | `invalid-schema` at `loans[0].max_schedule_rows` |
| `loans[1].amortisation: "serial"`, only `monthly_payment_ore` (T033) | `invalid-schema` at `loans[1]` |
| none of the four T038 fields on `loans[0]` | `ok: true`, returned `"keep-term"`, `"extend"`, `[]`, `[]` |
| `loans[0].extra_payments: [{"date": "2030-03-20", "amount_ore": 500000}]` (T038) | `ok: true`, returned unchanged |
| `loans[0].extra_payments: [{"date": "2030-03-20", "amount_ore": 0}]` | `invalid-schema` at `loans[0].extra_payments[0].amount_ore` |
| `loans[0].extra_payments` dated `2030-09-20` then `2030-03-20` | `invalid-schema` at `loans[0].extra_payments[1].date` |
| `loans[0].payment_holidays: [{"from": "2030-06-01", "to": "2030-08-31", "kind": "full"}]` (T038) | `ok: true`, returned unchanged |
| `loans[0].payment_holidays: [{"from": "2030-06-01", "to": "2030-05-31", "kind": "full"}]` | `invalid-schema` at `loans[0].payment_holidays[0].to` |
| holidays `2030-06-01`–`2030-08-31` then `2030-08-31`–`2030-09-30` | `invalid-schema` at `loans[0].payment_holidays[1].from` |
| `loans[0].payment_holidays: [{"from": "2030-06-01", "to": "2030-06-01"}]` (no `kind`) | `invalid-schema` at `loans[0].payment_holidays[0].kind` |
| `loans[0].after_payment_holiday: "shorten"` | `invalid-schema` at `loans[0].after_payment_holiday` |
| an extra dated `2025-12-31` on a loan with `start_date` `2026-01-01` | `ok: true` (no cross-check) |
| `accounts[0].actual: {"account_id": "synthetic-actual-account-1", "start_date": "2026-03-01"}` (T060) | `ok: true`, returned unchanged |
| no `actual` on `accounts[1]` (T060) | `ok: true`; the returned account has no `actual` key |
| `accounts[1].actual.account_id` equal to that of `accounts[0]` | `invalid-schema` at `accounts[1].actual.account_id` only |
| `accounts[0].actual: {"account_id": "synthetic-actual-account-1"}` | `invalid-schema` at `accounts[0].actual.start_date` |
| `actual.max_deletes_per_account: 0` | `ok: true` (no entry may be deleted) |
| `actual.step_timeout_ms: 2147483648` | `invalid-schema` at `actual.step_timeout_ms` |
| `actual.work_dir: "/run/example-app/actual"` | `ok: true`, returned unchanged |
| `actual.work_dir: "/run/example-app/../actual"` | `invalid-schema` at `actual.work_dir` |
| `actual.work_dir: "/run/example-app/act*"` | `invalid-schema` at `actual.work_dir` |
| no `actual.encryption_password_ref` | `ok: true`; the returned `actual` has no such key |
| no `sync.max_fetches_per_day`, no `ingest.fetch` (T066) | `ok: true`; neither key in the returned config |
| `ingest.fetch: {"overlap_days": 10, "first_fetch_days": 90, "raw_retention_days": 30}` (T066) | `ok: true`, returned unchanged |
| `ingest.fetch: {"overlap_days": 10, "first_fetch_days": 90}` | `invalid-schema` at `ingest.fetch.raw_retention_days` |
| `ingest.fetch: {}` | `invalid-schema` at each of the three field paths |
| `ingest.fetch.overlap_days: 0`, `ingest.pending_stale_after_days: 10` | `ok: true` (no cross-check) |
| `ingest.fetch.first_fetch_days: 3651` | `invalid-schema` at `ingest.fetch.first_fetch_days` |
| `ingest.fetch.raw_retention_days: 0` | `invalid-schema` at `ingest.fetch.raw_retention_days` |
| `sync.max_fetches_per_day: 0` (T066) | `invalid-schema` at `sync.max_fetches_per_day` |
| four `sync.times`, `sync.max_fetches_per_day: 2` | `ok: true` (the import run refuses it) |
| no `balance_check`, no `balance_check_from` (T087) | `ok: true`; neither key in the returned config |
| `profiles.p1.balance_check: {"includes_pending": false, "sign": "owed_negative"}` (T087) | `ok: true`, returned unchanged |
| `profiles.p1.balance_check: {"sign": "owed_negative"}` | `invalid-schema` at `profiles.p1.balance_check.includes_pending` |
| `profiles.p1.balance_check: {}` | `invalid-schema` at each of the two field paths |
| `profiles.p1.balance_check.sign: "debit_negative"` | `invalid-schema` at `profiles.p1.balance_check.sign` |
| `balance_check` on a profile without `balance_type` that no EB bank names | `ok: true` (no cross-check) |
| `accounts[1].balance_check_from: "2026-03-01"` (T087) | `ok: true`, returned unchanged |
| `accounts[1].balance_check_from: "2026-02-30"` | `invalid-schema` at `accounts[1].balance_check_from` |
| no `reconcile` (T091) | `ok: true`; no such key in the returned config |
| `reconcile: {"transfer_match_days": 3}` (T091) | `ok: true`, returned unchanged |
| `reconcile: {"transfer_match_days": 0}` | `ok: true` (both sides on the same date) |
| `reconcile: {"transfer_match_days": 32}` | `invalid-schema` at `reconcile.transfer_match_days` |
| `reconcile: {}` | `invalid-schema` at `reconcile.transfer_match_days` |
| `reconcile: null` | `invalid-schema` at `reconcile` |
| `reconcile: {"transfer_match_day": 3}` (misspelled) | `invalid-schema` at `reconcile.transfer_match_day` and at `reconcile.transfer_match_days` |
| no `tax.card_interest_ore` (T099) | `ok: true`, returned as `null` (unknown) |
| `tax.card_interest_ore: null` | `ok: true`, returned as `null` |
| `tax.card_interest_ore: 10000000` (100 000 kr) | `ok: true`, returned unchanged |
| `tax.card_interest_ore: 0` | `ok: true`, returned as `0` (the card counts on no interest) |
| `tax.card_interest_ore: -1` | `invalid-schema` at `tax.card_interest_ore` |
| `tax.card_interest_ore: "10000000"` | `invalid-schema` at `tax.card_interest_ore` |
| `tax.card_interest: 10000000` (misspelled) | `invalid-schema` at `tax.card_interest` |
| no `backup` (T117) | `ok: true`; no such key in the returned config |
| `backup: {"dir": "/var/lib/example-app/backups", "key_ref": "secret:backup-key"}` (T117) | `ok: true`, returned unchanged |
| the same with `"dir": "backups"` | `invalid-schema` at `backup.dir` |
| the same without `key_ref` | `invalid-schema` at `backup.key_ref` |
| the same with `"key_ref": "secret:store-key"`, which `store.key_ref` names too | `invalid-schema` at `backup.key_ref` |
| `backup: {}` | `invalid-schema` at `backup.dir` and at `backup.key_ref` |
| no `alerts.mail_server` (T162) | `ok: true`; no such key in the returned `alerts` |
| `alerts.mail_server: V`, with `V` of § Acceptance criteria, Alert mail server (T162) | `ok: true`, returned unchanged |
| the same with `"host": "localhost"` | `invalid-schema` at `alerts.mail_server.host` |
| the same with `"from": "App <finance@example.com>"` | `invalid-schema` at `alerts.mail_server.from` |
| the same with the extra key `"starttls": true` | `invalid-schema` at `alerts.mail_server.starttls` |
| the same with `"password": "x"` in place of `password_ref` | `invalid-schema` at `alerts.mail_server.password` and at `alerts.mail_server.password_ref` |
| the same with `"password_ref": "secret:store-key"`, which `store.key_ref` names too | `invalid-schema` at `alerts.mail_server.password_ref` |
| `alerts.mail_server: null` | `invalid-schema` at `alerts.mail_server` |
| no `planner_baseline` and no `planner_web.stored_baseline` (T131, T172) | `ok: true`; neither key in the returned config |
| `planner_web.stored_baseline: {}`, with `planner_baseline`, `planner` and `reconcile` (T172) | `ok: true`, returned as `{"old_after_days": 45}` |
| the same with `{"old_after_days": 60}` | `ok: true`, returned unchanged |
| the same with `{"old_after_days": 0}` | `invalid-schema` at `planner_web.stored_baseline.old_after_days` |
| the same with `null` | `invalid-schema` at `planner_web.stored_baseline` |
| `planner_web.stored_baseline: {}` without `planner_baseline`, with or without `reconcile` | `invalid-schema` at `planner_baseline` |
| `planner_web.stored_baseline: null` without `planner_baseline` | `invalid-schema` at `planner_web.stored_baseline` and at `planner_baseline` |
| `planner_baseline: {"from": "2026-01-01"}`, with `planner` and `reconcile` (T131) | `ok: true`; the three lists are returned as `[]` |
| the same without `reconcile` | `invalid-schema` at `reconcile` |
| a category with the id `unsorted` | `invalid-schema` at `planner_baseline.categories[0].id` |
| two incomes with the id `inc-pay` | `invalid-schema` at `planner_baseline.incomes[1].id` |
| an income with `match: [{"account": "acc-001"}]` | `invalid-schema` at `planner_baseline.incomes[0].match[0]` |
| a fixed cost with `match: [{"party_account": "- . -"}]` | `invalid-schema` at `planner_baseline.fixed_costs[0].match[0].party_account` |
| a matcher with the `account` of no account, or of one with `on_budget: false` | `invalid-reference` at `planner_baseline.<list>[i].match[j].account` |
| no `balance_tolerance_ore` on `loans[0]` (T142) | `ok: true`, returned as `0` (every difference is large) |
| `loans[0].balance_tolerance_ore: 20000` (200 kr) (T142) | `ok: true`, returned unchanged |
| an `sb1` bank, no `adapters.sb1` and no `bank_key` (T154) | `ok: true`; neither key in the returned config |
| `adapters.sb1: {}` (T154) | five `invalid-schema` issues, one at each missing field |
| `adapters.sb1.max_retries: 10` | `ok: true`, returned unchanged |
| `adapters.sb1.max_retries: 11` | `invalid-schema` at `adapters.sb1.max_retries` |
| `adapters.sb1.request_timeout_ms: 0` | `invalid-schema` at `adapters.sb1.request_timeout_ms` |
| `adapters.sb1.redirect_url: "http://app.example/cb"` | `invalid-schema` at `adapters.sb1.redirect_url` |
| `banks[0].bank_key: "bank-x"` (sb1) (T154) | `ok: true`, returned unchanged |
| `banks[0].bank_key: "bank x"` (sb1) | `invalid-schema` at `banks[0].bank_key` |
| `banks[1].bank_key: "bank-x"` (EB) | `invalid-schema` at `banks[1].bank_key` |
| `loans[0].balance_tolerance_ore: -1` | `invalid-schema` at `loans[0].balance_tolerance_ore` |
| `loans[0].balance_tolerance_ore: null` | `invalid-schema` at `loans[0].balance_tolerance_ore` |
| `loans[0].balance_tolerance: 20000` (misspelled) | `invalid-schema` at `loans[0].balance_tolerance` |
| no `tax.projection` (T207) | `ok: true`, returned as `null` (no projection is made) |
| `tax.projection: J`, with `J` of § Acceptance criteria, Tax projection (T207) | `ok: true`, returned unchanged |
| `J` with `monthly_wages_ore: null` | `ok: true`, returned as `null` (unknown) |
| `J` without `monthly_wages_ore` | `invalid-schema` at `tax.projection.monthly_wages_ore` |
| `J` with `as_of: "2030-02-29"` | `invalid-schema` at `tax.projection.as_of` |
| `tax.projection: {}` | four `invalid-schema` issues, one at each field |
| no `own_interest_percent` on `loans[0]` (T207) | `ok: true`, returned as `null` (unknown, not 100) |
| `loans[0].own_interest_percent: "50"` | `ok: true`, returned as the Rate of 50 % |
| `loans[0].own_interest_percent: "100.01"` | `invalid-schema` at `loans[0].own_interest_percent` |
| `loans[0].own_interest_percent: 50` (number) | `invalid-schema` at `loans[0].own_interest_percent` |

Planner example (synthetic, T014):
`"planner": {"savings": {"kind": "percent", "percent": "10"}, "past_spending_months": 6}`,
`"planner_web": {"port": 8790, "allowed_hosts": ["planner.example"], "session_idle_minutes": 30,
"cookie_secure": false, "baseline_path_ref": "secret:planner-baseline-path"}`. This loads with
`ok: true`. The amount form is `"savings": {"kind": "amount", "monthly_ore": 400000}`.

Enable Banking example (synthetic, T011):
`"adapters": {"enable_banking": {"redirect_url": "https://app.example/consent/callback", "max_retries": 2,
"retry_backoff_ms": 1000, "max_pages": 50, "request_timeout_ms": 10000}}`. Bank:
`{"id": "bank-b", "adapter": "enable-banking", "institution": "Example Card Bank", "profile": "p1",
"credentials_ref": "secret:enable-banking-app", "aspsp": {"name": "Example Bank", "country": "NO"}}`;
profile `p1` carries `"balance_type": "ITAV"`. This loads with `ok: true`.

Actual sync example (synthetic, T060):
`"actual": {"server_url": "https://actual.example", "budget_ref": "secret:actual-budget-id",
"api_key_ref": "secret:actual-api-key", "max_deletes_per_account": 10, "work_dir": "/run/example-app/actual",
"encryption_password_ref": "secret:actual-encryption-password", "step_timeout_ms": 60000}`. Account:
`{"id": "acc-001", ..., "actual": {"account_id": "synthetic-actual-account-1", "start_date": "2026-03-01"}}`;
a second account without `actual` is not pushed. This loads with `ok: true`.

Ingest fetch example (synthetic, T066):
`"sync": {"times": ["06:00", "16:00"], "timezone": "Europe/Oslo", "max_fetches_per_day": 2}` and
`"ingest": {"pending_match_window_days": 5, "pending_amount_tolerance_ore": 5000, "pending_stale_after_days": 10,
"fetch": {"overlap_days": 10, "first_fetch_days": 90, "raw_retention_days": 30}}`. This loads with `ok: true`.

Balance check example (synthetic, T087): profile
`"p1": {..., "balance_type": "ITAV", "balance_check": {"includes_pending": false, "sign": "owed_negative"}}` and account
`{"id": "acc-003", ..., "balance_check_from": "2026-03-01"}`. This loads with `ok: true`.

Transfer matching example (synthetic, T091): `"reconcile": {"transfer_match_days": 3}`. This loads with `ok: true`.

Tax card interest example (synthetic, T099):
`"tax": {..., "income_year": 2030, "card_interest_ore": 10000000, "expected_interest_ore": 15000000}`. This loads with
`ok: true`.

Tax projection example (synthetic, T207): `"tax": {..., "income_year": 2030, "projection": {"as_of": "2030-01-15", "monthly_wages_ore": 4000000,
"holiday_month_wages_ore": 1000000, "holiday_pay_base_ore": 48000000}}` and a loan `{"id": "loan-x", ..., "own_interest_percent": "50"}`. This
loads with `ok: true`.

Import age example (synthetic, T106): `"alerts": {..., "consent_warn_days": [14, 3], "import_max_age_days": 5}`. This loads
with `ok: true`. Without `import_max_age_days` it also loads, and the returned value is `3`. With `0` it is rejected at
`alerts.import_max_age_days`.

SB1 route example (synthetic, T154): the section `S` of § Acceptance criteria, SB1 route options, under `adapters.sb1`, and the bank
`{"id": "bank-a", "adapter": "sb1", "institution": "Example Savings Bank", "profile": null, "credentials_ref": "secret:bank-a",
"bank_key": "bank-x"}`. This loads with `ok: true`.

Backup example (synthetic, T117): `"store": {"path_ref": "secret:store-path", "key_ref": "secret:store-key"}` and
`"backup": {"dir": "/var/lib/example-app/backups", "key_ref": "secret:backup-key"}`. This loads with `ok: true`.

Baseline rules example (synthetic, T131): the section `P` of § Acceptance criteria, Baseline rules, which is also the one in
`config/example.json`. It loads with `ok: true` next to a `planner` and a `reconcile` section.

Stored baseline example (synthetic, T172), next to those three sections:
`"planner_web": {"baseline_path_ref": "secret:planner-baseline-path", "stored_baseline": {"old_after_days": 60}}`. This loads with
`ok: true`. It is not in `config/example.json`.

Alert mail server example (synthetic, T162), which is also in `config/example.json`: `"alerts": {..., "to": "alerts@example.com",
"mail_server": {"host": "mail.example.com", "port": 465, "user": "app-user", "from": "finance@example.com",
"password_ref": "secret:mail-password"}}`. This loads with `ok: true`.

Ingest example (synthetic, T010):
`"ingest": {"pending_match_window_days": 5, "pending_amount_tolerance_ore": 5000, "pending_stale_after_days": 10}`.
Profiles (synthetic): `"p1": {..., "pending_has_stable_id": false, "pending_match": {"window_days": 3}}`
loads; its effective tolerance comes from `ingest` (the merge is `ingestRules` in `src/ingest`, not
config). `"p2": {..., "pending_has_stable_id": true, "stable_id_field": "entry_reference"}` loads.

Loan example (synthetic): `{"id": "loan-x", "nickname": "example", "kind": "other", "amortisation": "serial",
"rate": {"source": "config", "value": "4.5"}, "principal_ore": 10000000, "term_months": 120,
"start_date": "2026-01-01", "payment_day": 20, "detection": {"from_account": "acc-001",
"payee_name_contains": "EXAMPLE LENDER"}, "balance_entry": "monthly_manual"}` → valid, `fees_per_payment_ore = 0`,
`interest_rounding = "half-away-from-zero"`, `max_schedule_rows = 1200` (T033),
`after_extra_payment = "keep-term"`, `after_payment_holiday = "extend"`, `extra_payments = []`,
`payment_holidays = []` (T038), `balance_tolerance_ore = 0` (T142), `own_interest_percent = null` (T207).

Dated plan example (synthetic, T038), added to that loan:
`"after_extra_payment": "keep-payment", "after_payment_holiday": "extend",
"extra_payments": [{"date": "2030-03-20", "amount_ore": 500000}, {"date": "2031-03-20", "amount_ore": 250000}],
"payment_holidays": [{"from": "2030-06-01", "to": "2030-08-31", "kind": "principal"}]` → valid, returned
unchanged. With `payment_day` 20, the follow-up loans task reads this as: an extra of 5 000 kr with the
2030-03-20 payment and one of 2 500 kr with the 2031-03-20 payment, and principal holidays on the payments
of 2030-06-20, 2030-07-20 and 2030-08-20, all only when after the balance date.

## Config options

These are the instance-config fields themselves; each is documented generically, with synthetic
values in `config/example.json`. Owner values live in the private instance config.

| Option | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `FINANCE_CONFIG` (env) | path | none (required) | Path to the instance config | `/srv/app/instance.json` |
| `banks[]` | list | required | Access routes; `adapter` picks the route, `profile` its quirks | see example |
| `profiles.<id>` | object | required map (may be empty) | Bank behaviour: consent length, dedup fields, sign, date field | `consent_days: 90` |
| `accounts[]` | list | required | Accounts to sync, their kind and whether they are on budget | `kind: "checking"` |
| `loans[].kind` | `student` \| `mortgage` \| `other` | required | What the loan is | `"other"` |
| `loans[].amortisation` | `annuity` \| `serial` | required | Repayment profile used by the loans module | `"serial"` |
| `loans[].rate` | fact prefix or percent string | required | Floating rate from a published fact series, or a fixed rate | `{"source": "config", "value": "4.5"}` |
| `loans[].monthly_payment_ore` | Money > 0 | absent; enough alone for an annuity only | Fixed monthly payment, interest plus principal without the fee; an annuity uses it instead of the term (T033) | `250000` |
| `loans[].fees_per_payment_ore` | Money | `0` | Fee charged with each payment, on top of `monthly_payment_ore` | `5000` |
| `loans[].start_date` | `YYYY-MM-DD` | required for a serial loan and for an annuity without `monthly_payment_ore` | The first payment is the first payment day on or after this date; when the lender skips a month, use the date of the first payment (T033, `src/loans/SPEC.md` § Schedule input from config) | `"2026-01-01"` |
| `loans[].payment_day` | integer 1–31 | required | Day of the month the payment is due; the last day of a shorter month (T033) | `20` |
| `loans[].interest_rounding` | `"half-away-from-zero"` \| `"half-even"` \| `"floor"` \| `"ceil"` \| `"toward-zero"` | `"half-away-from-zero"` | How this loan's monthly interest is rounded to whole øre; set it to match the lender's statements (T033) | `"floor"` |
| `loans[].max_schedule_rows` | integer ≥ 1 | `1200` | Longest schedule computed for this loan; a fixed payment that would take longer is reported as too low (T033) | `600` |
| `loans[].after_extra_payment` | `"keep-term"` \| `"keep-payment"` | `"keep-term"` | After an extra payment, a loan with a term keeps its remaining term (lower payment) or its payment (shorter term); set it to match the lender. No effect with `monthly_payment_ore` (T038, `src/loans/SPEC.md` § Extra payments and payment holidays) | `"keep-payment"` |
| `loans[].after_payment_holiday` | `"extend"` \| `"keep-end"` | `"extend"` | Whether payment holidays lengthen a loan with a term or keep its last payment date; set it to match the lender. No effect with `monthly_payment_ore` (T038) | `"extend"` |
| `loans[].extra_payments` | list of `{date, amount_ore}`, dates strictly increasing, `amount_ore` > 0 | `[]` | Planned extra principal payments; each is paid with the first planned payment on or after its date; entries on or before the balance date are skipped (T038) | `[{"date": "2030-03-20", "amount_ore": 500000}]` |
| `loans[].payment_holidays` | list of `{from, to, kind}`, `from ≤ to`, no overlap, in date order; `kind` `"principal"` \| `"full"` | `[]` | Planned payment holidays: every planned payment from `from` to `to` (both included) pays no principal (`principal`) or nothing but the fee, with the interest added to the balance (`full`) (T038). Keep past holidays in the list: under `"extend"` they do not use up the term (T040) | `[{"from": "2030-06-01", "to": "2030-08-31", "kind": "principal"}]` |
| `loans[].balance_tolerance_ore` | Money ≥ 0 | `0` | The largest difference between an entered balance and the forecast that is not called large; with `0`, every difference is large (T142, `src/loans/SPEC.md` § Config options) | `20000` |
| `loans[].own_interest_percent` | percent string from 0 to 100, or null | `null` | The share of the loan's interest that the user of the app deducts; `"100"` for a loan of their own. Null means unknown, and is never read as 100 (T207, `src/tax/SPEC.md` § Config options) | `"50"` |
| `tax.withholding` | `table` \| `percent` | required | Withholding method on the tax card | `"table"` |
| `tax.finnmark_zone` | boolean | required | Whether the regional tax rules apply | `false` |
| `tax.holiday_pay_rate` | percent string | required | Holiday-pay rate used for the holiday month | `"10.2"` |
| `tax.card_interest_ore` | Money or null | `null` | Deductible interest that the tax card for `tax.income_year` counts on, typed in from the card; null if unknown, 0 if the card counts on none. Change it together with `tax.income_year` (T099, `src/tax/SPEC.md` § Config options) | `10000000` |
| `tax.expected_interest_ore` | Money or null | required | Expected deductible interest for the year, null if unknown | `null` |
| `tax.projection` | object with exactly the four fields below, or null | `null` | The amounts for the projection of `tax.income_year`; null means that no projection is made. Change them together with `tax.income_year` (T207, `src/tax/SPEC.md` § Config options) | see the fields |
| `tax.projection.as_of` | `YYYY-MM-DD` | required in the object | The day on which the user of the app last checked these amounts (T207) | `"2026-01-15"` |
| `tax.projection.monthly_wages_ore` | Money ≥ 0 or null | required in the object | Expected wages before tax in an ordinary month, an average when they change in the year; null if unknown (T207) | `4000000` |
| `tax.projection.holiday_month_wages_ore` | Money ≥ 0 or null | required in the object | Expected wages before tax in the holiday-pay month, next to the holiday pay and after the pay for the days of holiday is taken out; 0 when nothing is left, null if unknown (T207) | `1000000` |
| `tax.projection.holiday_pay_base_ore` | Money ≥ 0 or null | required in the object | The earnings that the holiday pay of the year is computed from; 0 when there is no holiday pay, null if unknown (T207) | `48000000` |
| `tax.holiday_pay_month` | integer 1–12 | `6` | Month the payer pays holiday pay (T003) | `6` |
| `tax.half_tax_month` | `11` \| `12` | required | Month the payer takes half withholding (T003) | `12` |
| `tax.holiday_pay_rule` | `holiday-pay-exempt` \| `month-pay-exempt` | required | Holiday-month exemption the payer uses: holiday pay not withheld, or one ordinary month's pay exempt (T003) | `"holiday-pay-exempt"` |
| `sync.times` | `HH:MM[]` | required | Local times to fetch | `["06:00", "16:00"]` |
| `sync.timezone` | IANA zone | required | Zone for `sync.times` | `"Europe/Oslo"` |
| `alerts.consent_warn_days` | int[] | required | Days before consent expiry to warn | `[14, 3]` |
| `alerts.import_max_age_days` | integer 1–3650 | `3` | Most calendar days between the last imported day of an account and today that is not an alert. A lower value reports a stopped import sooner, and more often a pause that ends by itself. No value turns the alert off (T106, `src/alerts/SPEC.md` § Config options) | `5` |
| `alerts.balance_mismatch_tolerance_ore` | Money | required | Allowed difference before a balance alert | `0` |
| `alerts.tax_card_gap_ore` | Money | required | Yearly withholding gap that triggers an alert | `200000` |
| `alerts.mail_server` | object with exactly the five fields below | absent (the app can then send no alert) | The one mail submission server that sends the alerts (T162, `src/alerts/SPEC.md` § Config options) | see the fields |
| `alerts.mail_server.host` | DNS name in lower case, at least two labels | required in the object | The server's name, which its certificate must have; no IP address (T162) | `"mail.example.com"` |
| `alerts.mail_server.port` | integer 1–65535 | required in the object | The port on which the server speaks TLS from the first byte, usually 465 [L]. A port that starts without encryption, usually 587 [L], does not work (T162) | `465` |
| `alerts.mail_server.user` | 1 to 254 visible ASCII characters, no space | required in the object | The user name for the login (T162) | `"app-user"` |
| `alerts.mail_server.from` | address without a display name, at most 254 characters | required in the object | The address of the sender (T162) | `"finance@example.com"` |
| `alerts.mail_server.password_ref` | `secret:<name>`, another name than every other reference in the config | required in the object | Reference to the password for the login, a secret of its own, because it is sent to the server (T162) | `"secret:mail-password"` |
| `actual.server_url` | `https://` URL, or `http://localhost` URL; no query, fragment, user info, backslash, whitespace or control character (T020); ASCII only, no `%` in the host, port 1–65535 (T030) | required | Actual Budget server; a port and a path are allowed; returned as written | `https://actual.example` |
| `actual.budget_ref` | `secret:<name>` | required | Reference to which budget on the Actual Budget server the app uses | `"secret:actual-budget"` |
| `actual.api_key_ref` | `secret:<name>` | required | Reference to the credential the app uses with the Actual Budget server; may name the same secret as `budget_ref` (T020) | `"secret:actual-api-key"` |
| `store.tables_dir` | absolute path | absent | Private directory for the downloaded withholding tables, outside the repository; absent when the instance has none (T009, `src/store/SPEC.md`) | `"/var/lib/example-app/tables"` |
| `ingest.pending_match_window_days` | integer ≥ 0 | required | A booking may be at most this many days after the pending item's date to match it (T010, `src/ingest/SPEC.md`) | `5` |
| `ingest.pending_amount_tolerance_ore` | Money ≥ 0 | required | Largest booked − pending difference still treated as the same purchase (T010) | `5000` |
| `ingest.pending_stale_after_days` | integer ≥ 1 | required | A pending item older than this is flagged once (T010) | `10` |
| `profiles.<id>.pending_match.window_days` | integer ≥ 0 | absent (use `ingest`) | Per-bank override of the match window (T010) | `3` |
| `profiles.<id>.pending_match.amount_tolerance_ore` | Money ≥ 0 | absent (use `ingest`) | Per-bank override of the amount tolerance (T010) | `0` |
| `profiles.<id>.stable_id_field` | non-empty string | required iff `pending_has_stable_id` is true, else forbidden | Source field holding the bank's id that stays the same from pending to booked (T010) | `"entry_reference"` |
| `banks[].aspsp.name` | non-empty string | required iff `adapter` is `enable-banking`, else forbidden | The bank's name as the aggregator lists it, used to start consent (T011, `src/adapters/enable-banking/SPEC.md`) | `"Example Bank"` |
| `banks[].aspsp.country` | `^[A-Z]{2}$` | same as `aspsp.name` | The bank's country at the aggregator (T011) | `"NO"` |
| `profiles.<id>.balance_type` | non-empty string | required on a profile an `enable-banking` bank names, else optional | Balance type code reported as the account balance (T011) | `"ITAV"` |
| `adapters` | object | `{}` | Per-route adapter settings (T011) | see below |
| `adapters.enable_banking.redirect_url` | `https://` URL, or `http://localhost` URL; no fragment, `@`, backslash, whitespace or control character (T028); ASCII only, no `%` in the host, port 1–65535 (T030) | required when any bank uses `enable-banking`, else optional | Where the bank sends the person back after consent; registered with the aggregator app (T011); a port, a path and a query are allowed; returned as written | `"https://app.example/consent/callback"` |
| `adapters.enable_banking.max_retries` | integer ≥ 0 | required with the section | Retries of a GET after a network error or 5xx (T011) | `2` |
| `adapters.enable_banking.retry_backoff_ms` | integer ≥ 0 | required with the section | Wait before each retry, in milliseconds (T011) | `1000` |
| `adapters.enable_banking.max_pages` | integer ≥ 1 | required with the section | Most transaction pages fetched per account per call (T011) | `50` |
| `adapters.enable_banking.request_timeout_ms` | integer ≥ 1 | required with the section | Timeout for one HTTP request, in milliseconds (T011) | `10000` |
| `adapters.sb1` | object | absent (a command that needs it refuses the bank) | Settings of the SB1 route (T154, `src/adapters/sb1/SPEC.md` § Config options) | see below |
| `adapters.sb1.redirect_url` | as `adapters.enable_banking.redirect_url` | required within `adapters.sb1` | Where the bank sends the user back after the login; the same text as registered with the bank; returned as written (T154) | `"https://app.example/consent/callback"` |
| `adapters.sb1.max_retries` | integer 0–10 | required within `adapters.sb1` | How often a GET is sent again after a network error or 5xx (T154) | `2` |
| `adapters.sb1.retry_backoff_ms` | integer 0–60000 | required within `adapters.sb1` | Wait before each of them, in milliseconds (T154) | `1000` |
| `adapters.sb1.max_pages` | integer 1–1000 | required within `adapters.sb1` | No effect: the API has no pages (T160, `src/adapters/sb1/SPEC.md` § Config options). It stays required, with the same validation (T154), so that existing configs stay valid | `50` |
| `adapters.sb1.request_timeout_ms` | integer 1–600000 | required within `adapters.sb1` | Time limit of one HTTP request, in milliseconds (T154) | `10000` |
| `banks[].bank_key` | `^[A-Za-z0-9._-]{1,64}$` | absent; forbidden unless `adapter` is `sb1` | Names the bank within its group at the login. Needed only when the bank's API asks for it; the login then refuses a bank without it (T154) | `"bank-x"` |
| `planner` | object | absent; required when `planner_web` or `planner_baseline` (T131) is present | Planner settings (T014, `src/planner/SPEC.md` §Config options) | see below |
| `planner.savings.kind` | `"amount"` \| `"percent"` | required with the section | How the monthly savings target is set (T014) | `"percent"` |
| `planner.savings.monthly_ore` | Money ≥ 0 | required iff kind is `amount`, else forbidden | Fixed monthly savings target (T014) | `400000` |
| `planner.savings.percent` | percent string, 0–100 | required iff kind is `percent`, else forbidden | Savings target as a share of net income (T014) | `"10"` |
| `planner.past_spending_months` | integer ≥ 1 | `6` | How many recent months of spending set the category weights (T014) | `6` |
| `planner_web` | object | absent (page not configured) | Local planner page settings (T014, `src/planner-web/SPEC.md` §Config options) | see below |
| `planner_web.port` | integer 1024–65535 | `8790` | Loopback port (T014) | `8790` |
| `planner_web.allowed_hosts` | list of unique lower-case `host` or `host:port` (DNS name or IPv4) | `[]` | Extra Host values, for access through a proxy set up outside the app (T014) | `["planner.example"]` |
| `planner_web.session_idle_minutes` | integer 1–1440 | `30` | Idle time before a session ends (T014) | `30` |
| `planner_web.cookie_secure` | boolean | `false` | Add `Secure` to the session cookie, for HTTPS through a proxy (T014) | `false` |
| `planner_web.baseline_path_ref` | `secret:<name>` | required with the section | Reference to the baseline file's path (T014) | `"secret:planner-baseline-path"` |
| `planner_web.access_link_file` | absolute path | absent | Private file for the access link, used when stdout is not a terminal (T032, `src/planner-web/SPEC.md` § Startup) | `"/run/example-app/access-link"` |
| `planner_web.stored_baseline` | object, also `{}` | absent (the page uses the baseline file alone) | Present: the page is to build its baseline from stored data together with the baseline file; needs `planner_baseline` (T172; read by the page since T174, `src/planner-web/SPEC.md` § Baseline from stored data) | `{"old_after_days": 60}` |
| `planner_web.stored_baseline.old_after_days` | integer 1–3650 | `45` within the object | The page marks a loan balance, a card balance (T175) or the newest month used that is more days old than this (T172) | `60` |
| `accounts[].actual` | object | absent (the account is not pushed) | Maps the account to an account in Actual (T060, `src/actual-sync/SPEC.md` § Config options) | see below |
| `accounts[].actual.account_id` | non-empty string, different for every account | required within `actual` | Id of the account in Actual, which the user has created there (T060) | `"synthetic-actual-account-1"` |
| `accounts[].actual.start_date` | `YYYY-MM-DD` | required within `actual` | First day that is pushed; the starting balance in Actual covers everything before it (T060) | `"2026-03-01"` |
| `actual.max_deletes_per_account` | integer ≥ 0 | required | Most entries one run may delete in one account; with more, nothing is written there (T060) | `10` |
| `actual.work_dir` | absolute path without `..`, `*`, whitespace or control characters | required | Directory for the budget copy that exists during a run. At run time it must exist on a local file system, outside this repository, with access for the app's user only (mode 0700); a memory-backed directory is recommended, because the copy is unencrypted (T060) | `"/run/example-app/actual"` |
| `actual.encryption_password_ref` | `secret:<name>` | absent (an encrypted budget is refused) | Reference to the password of a budget with end-to-end encryption (T060) | `"secret:actual-encryption-password"` |
| `actual.step_timeout_ms` | integer 1–2147483647 | required | Time limit for one client call, a full budget download included (T060) | `60000` |
| `sync.max_fetches_per_day` | integer ≥ 1 | absent (the import run uses the fact `enable_banking.background_fetches_per_day`) | Lowers the number of fetch attempts per account and day. The import run refuses a value above the fact, and more `sync.times` than the limit (T066, `src/ingest/SPEC.md` § Schedule) | `2` |
| `ingest.fetch` | object | absent (only the import command refuses to start) | Settings of the scheduled import (T066) | see below |
| `ingest.fetch.overlap_days` | integer 0–3650 | required with the section | Days fetched again before the end of the last imported window. At least `ingest.pending_stale_after_days` is advised: a pending item older than the window is never marked as vanished (T066). An import refuses a bank on the SB1 route when this is below 1 or below its match window (`src/ingest/SPEC.md` § SB1 route, T184); config itself does not check it | `10` |
| `ingest.fetch.first_fetch_days` | integer 1–3650 | required with the section | How many days back the first fetch of an account goes, and each later one until a complete answer is imported (T182). A bank may allow less (fact `enable_banking.background_history_depth`) (T066) | `90` |
| `ingest.fetch.raw_retention_days` | integer 1–3650 | required with the section | Raw bank responses are deleted when they are older than this; a lower value keeps less data (T066) | `30` |
| `profiles.<id>.balance_check` | object | absent (accounts at banks with this profile are not checked) | How to read the balance that `balance_type` names (T087, `src/reconcile/SPEC.md` § Config options) | `{"includes_pending": false, "sign": "owed_negative"}` |
| `profiles.<id>.balance_check.includes_pending` | boolean | required within `balance_check` | Whether that balance already includes pending items; with `true` it cannot be checked (T087) | `false` |
| `profiles.<id>.balance_check.sign` | `"owed_negative"` \| `"owed_positive"` | required within `balance_check` | Whether the bank gives a debt, such as a used credit card, as a negative or a positive balance (T087) | `"owed_negative"` |
| `accounts[].balance_check_from` | `YYYY-MM-DD` | absent (all saved balances) | First day whose balance is used. Moving it past an old gap that the user of the app has looked into starts the check again from that day (T087) | `"2026-03-01"` |
| `reconcile` | object | absent (transfers are not looked for); required when `planner_baseline` is present (T131) | Settings of transfer matching (T091, `src/reconcile/SPEC.md` § Config options) | `{"transfer_match_days": 3}` |
| `reconcile.transfer_match_days` | integer 0–31 | required within `reconcile` | Most days between the booking dates of the two sides of a transfer. A higher value finds slower transfers, and more records that only look like one (T091) | `3` |
| `backup` | object | absent (no backup is set up) | Settings of store backups (T117, `src/store/SPEC.md` § Backup) | see below |
| `backup.dir` | absolute path without `..` | required within `backup` | Directory for the encrypted backups. It must exist when a backup is written, and the app never creates it. Choose one outside this repository; on another disk than the store, a backup also survives the loss of that disk (T117) | `"/var/lib/example-app/backups"` |
| `backup.key_ref` | `secret:<name>`, another name than `store.key_ref` and `alerts.mail_server.password_ref` (T162) | required within `backup` | Reference to the backup key, a secret of its own. A restore needs this key and the store key, so keep both in another place than the backups (T117) | `"secret:backup-key"` |
| `planner_baseline` | object | absent (no baseline is built from stored data; the file by hand is used); required when `planner_web.stored_baseline` is present (T172) | Rules for the baseline from stored data; needs `planner` and `reconcile` (T131, `src/planner-baseline/SPEC.md` § Config options) | see `config/example.json` |
| `planner_baseline.from` | `YYYY-MM-DD` | required within the section | First day from which the records of all on-budget accounts are complete. The app cannot tell when it is too early (T131) | `"2026-01-01"` |
| `planner_baseline.incomes` | list of rules | `[]` | Rules for net incomes. In each list the first rule that fits wins, so put a narrow rule before a wide one (T131) | see `config/example.json` |
| `planner_baseline.fixed_costs` | list of rules | `[]` | Rules for fixed monthly costs (T131) | see `config/example.json` |
| `planner_baseline.categories` | list of rules | `[]` | Rules for spending categories. Spending without a rule goes to the category `unsorted`, which the app makes itself (T131) | see `config/example.json` |
| rule `id` | id, at most 64 characters, unique in its list; not `unsorted` in `categories` | required | Id of the item in the plan. An item by hand with the same id replaces it (T131) | `"cat-food"` |
| rule `label` | text of 1 to 100 UTF-16 code units | required | Name shown (T131) | `"food"` |
| rule `match` | non-empty list of matchers | required | One matcher that fits is enough. When a bank changes a text, add a matcher and keep the old one (T131) | `[{"party_name_contains": "EXAMPLE GROCER"}]` |
| rule `monthly` (income, fixed cost) | `"average"` \| `"newest"` | `"average"` | How one monthly amount is made; `newest` is for an amount that has changed for good (T131) | `"newest"` |
| rule `special_months` (income) | `"leave-out"` \| `"count"` | `"leave-out"` | Whether `tax.holiday_pay_month` and `tax.half_tax_month` are used for the income (T131) | `"count"` |
| matcher `account` | id of an account with `on_budget: true` | absent | Only records of this account; it narrows a matcher and is not enough alone (T131) | `"acc-001"` |
| matcher `party_account` | text with a character other than white space, `.` and `-` | absent; a matcher needs one of the three texts | Account of the other party (T131) | `"SYNTHETIC-RENT-ACCOUNT"` |
| matcher `party_name_contains` | text with a character other than white space | absent, as above | Part of the other party's name (T131) | `"EXAMPLE GROCER"` |
| matcher `description_contains` | text with a character other than white space | absent, as above | Part of the record's description (T131) | `"EXAMPLE INSURANCE"` |

## Out of scope

- Resolving `secret:<name>` references to values (`src/secret-refs`, T032).
- Checking config values against facts (e.g. `consent_days` against the PSD2 maximum, `sync.times`
  against an aggregator's fetch limit, whether `rate.fact_prefix` names an existing series, whether a
  tax file exists for `income_year`). `config` may not import `facts`; the composition root does this.
- Versioning of bank profiles and migrations between config versions (`version` is fixed at 1).
- JSONC, YAML or any format other than plain JSON.
- Hot reload; the config is loaded once at start.
- Merging `pending_match` overrides with `ingest` into effective rules (`ingestRules` in `src/ingest`,
  T004 D1) and the adapters' default profiles for `profile: null` (T005, SB1 adapter spec) (T010).
- Checking `stable_id_field` or `dedup_fields` against the fields a route actually delivers, or
  refusing a field documented as unstable (`src/ingest/SPEC.md` §Config options); config does not
  know a route's field names (T010).
- A rule that ties `pending_stale_after_days` to a match window, and upper bounds on the new
  fields (decided against at the T010 interview).
- T011 leaves these out:
  - Checking `aspsp` against the aggregator's list of banks.
  - Checking `balance_type` against the codes a route delivers.
  - Checking that `redirect_url` is registered with the aggregator app.
  - Upper bounds on the four Enable Banking integers (decided against at the T011 interview).
  - Building `EbOptions` from config and facts, which is the composition root's job.
  - Defaults for `adapters.enable_banking` values.
  - The adapter's own `checkBank` checks (`src/adapters/enable-banking/SPEC.md` §Profiles). They stay
    in place as defence even where config now rejects the same case at load.
- T014 leaves these out:
  - Mapping `planner`, `planner_web`, `tax.income_year` and `tax.finnmark_zone` to `PlannerOptions`
    and `PlannerWebSettings` (`settingsFromConfig` in `src/planner-web`, T007).
  - Resolving `baseline_path_ref`, and checking that the baseline file exists.
  - Checking that the port is free, or that an `allowed_hosts` name resolves or is served by a proxy.
  - IPv6 literals in `allowed_hosts`, and lower-casing entries for the user (they are rejected).
  - Upper bounds on `past_spending_months` and `savings.monthly_ore`.
  - Making the page's protocol limits (body size, timeouts) config options; they stay constants in
    `src/planner-web/limits.ts`.
- T020 leaves these out:
  - Contacting an Actual Budget server, checking that `server_url` is reachable, or checking that the
    key behind `api_key_ref` is valid there.
  - Resolving `api_key_ref` or `budget_ref`.
  - Normalising `server_url` (lower-casing the host, removing a trailing `/`); it is returned as
    written.
  - Plain `http` to `127.0.0.1`, `[::1]` or any loopback name other than `localhost` (decided
    against at the T020 interview).
  - A rule between `api_key_ref` and `budget_ref`, such as "must differ" (decided against at the
    T020 interview).
  - Exporting `safeKey` from `src/config/index.ts`.
- T028 leaves these out:
  - Normalising `redirect_url`, or percent-encoding an `@` or `\` for the user (they are rejected).
  - Rejecting an empty query (decided against at the T028 interview).
  - Checking the content of the query, or that the aggregator accepts a query or an
    `http://localhost` redirect (see the T011 open question).
  - Sharing `safeKey` between `src/config` and `src/facts`; the modules may not import each other.
- T030 leaves these out:
  - Converting a host to its `xn--` form, or percent-encoding a path or query, for the user (the value
    is rejected instead).
  - Checking that an `xn--` label decodes to a valid name, or that a host name exists.
  - A grammar for `https` host names, such as rejecting `_`, an empty label or a trailing dot.
  - Rejecting a scheme's default port written out, or any other port from 1 to 65535.
  - `planner_web.port` and `planner_web.allowed_hosts`, which keep their own rules (T014).
- T033 leaves these out:
  - Mapping a loan to schedule input and counting the remaining months (`src/loans`).
  - A rule between `term_months` and `max_schedule_rows` (decided against at the T033 interview), and an
    upper bound on `max_schedule_rows`.
  - Rejecting or warning about a `monthly_payment_ore` that a serial loan does not use, or term fields
    that an annuity with a fixed payment does not use.
- T038 leaves these out:
  - Mapping dates to schedule rows, building the T037 `SchedulePlan`, and using it in
    `loanScheduleFromConfig` and `LoanSchedule` (loans task T040; config may not import loans).
  - Checking entries against `start_date`, the term, `payment_day`, the form of the loan or a balance, and
    rejecting entries in the past (config reads no clock), all decided against at the T038 interview.
  - Sorting entries for the user (out-of-order lists are rejected) and merging two extras on one date
    (rejected; two extras on different dates that go with the same payment are added together by the
    follow-up mapping).
  - Holidays given as months or as a number of payments; a holiday is a date range.
  - Interest deferred apart from the balance, fees waived on holiday rows, and extras that reduce interest
    only (as in T037's Out of scope).
  - Recording extras or holidays that were actually paid or taken; the manual balance covers the past.
- T060 leaves these out:
  - Checks of `work_dir` on the file system at load (exists, mode, local or memory-backed, outside the
    repository, `*` in the real path). `openWorkFolder` and the client do them at run time, and config reads
    no file but the config file (decided at the T060 interview).
  - Defaults for `max_deletes_per_account`, `work_dir` and `step_timeout_ms`, and an upper bound on
    `max_deletes_per_account` (decided at the T060 interview).
  - A format for `account_id` beyond a non-empty string, such as a UUID pattern or a length cap (decided at
    the T060 interview).
  - Checking an `account_id` against the budget, and comparing `start_date` with today, other accounts or
    loans.
  - Resolving `encryption_password_ref`, `budget_ref` and `api_key_ref`, and building the actual-sync
    options from config (the follow-up push task).
  - Storing the `pushed` list, wiring fetch, store and push, the stop-signal handler, the push command with
    `--disable-sigusr1` and the check by hand (the follow-up push task).
- T066 leaves these out:
  - Comparing `sync.max_fetches_per_day` or the number of `sync.times` with the fact, and with each other
    (`runImport`, `src/ingest/SPEC.md` F7; decided at the T066 interview).
  - A rule or warning for `overlap_days` below `pending_stale_after_days` (decided at the T066 interview).
  - Defaults for the new fields.
  - The due rule, the fetch window, the import run and deleting old raw responses (follow-up ingest tasks),
    and refusing to start without `ingest.fetch` (the import command).
- T087 leaves these out:
  - Reading the new fields and building the rules of the balance check (`balanceCheckRules` in `src/reconcile`,
    T089).
  - A rule or warning for a `balance_check` or `balance_check_from` that has no effect. The balance check names an
    account that it cannot check, with the reason.
  - Checking the two `balance_check` fields against what a bank or the aggregator delivers.
  - The section `reconcile` with `transfer_match_days` (T091, § Transfer matching options).
  - A change to `balance_type` or `alerts.balance_mismatch_tolerance_ore`.
- T091 leaves these out:
  - Reading the setting and matching transfers (`findTransfers` in `src/reconcile`, T092).
  - A rule or warning for a `reconcile` section that has no effect, such as with one account.
  - Other settings of transfer matching, such as a tolerance for the amount or a number of days per bank or account.
    `src/reconcile/SPEC.md` § Transfer matching has neither.
  - A change to the settings of the balance check (T087) or `alerts.balance_mismatch_tolerance_ore`.
- T099 leaves these out:
  - Computing the gap (`taxCardGap` in `src/tax`), showing it and the alert for it, each a follow-up task
    (`src/tax/SPEC.md` § Out of scope).
  - A change to `tax.expected_interest_ore`, `tax.income_year` or `alerts.tax_card_gap_ore`, or a rule across them.
  - A warning when only one of the two amounts is set, or when an amount may belong to another year.
  - Computing the amount from the factor of the facts `tax.card.interest_factor.<year>`, or reading a tax card.
- T106 leaves these out:
  - Reading the setting (the alert command) and the alert itself (IA1 to IA10 of `src/alerts/SPEC.md`), each a follow-up
    task (`src/alerts/SPEC.md` § Out of scope).
  - A value that turns the alert off, or a number of days per bank or account.
  - A change to the other fields of `alerts` or to `sync`, or a rule or warning across these fields.
- T117 leaves these out:
  - Reading the settings, resolving `key_ref`, and refusing to start without the section: the backup and restore commands
    (`src/backup-command/SPEC.md`, with the follow-up tasks in § Out of scope there).
  - Checks of `dir` on the file system: whether it exists, its mode, and whether it is outside this repository. Config reads no file
    but the config file.
  - Comparing the content of the two secrets, which `src/store` does (`same-key`), and comparing `key_ref` with other references
    than `store.key_ref`. (T162 compares it with `alerts.mail_server.password_ref`, § Alert mail server.)
  - A schedule, a number of backups to keep, a second directory or a remote address.
  - A change to the fields of `store`.
- T131 leaves these out:
  - Applying a rule to a record, choosing the months and building the baseline (`src/planner-baseline`, follow-up tasks in § Out of
    scope there), and showing it on the page (T132 and its code task).
  - Rewriting a text for the comparison. Config checks only that something is left of it.
  - A warning for a rule that never fits or that an earlier rule hides, for two rules with the same matchers, or for a `from`
    that is too early. The notes of the baseline show what a rule took.
  - A greatest number of rules or matchers, a least or greatest length of a text, and a pattern for account numbers.
  - A change to `planner`, `planner_web`, `reconcile`, `tax` or `loans[].detection`, and to the baseline document by hand.
- T142 leaves these out:
  - Comparing a balance with the forecast, and calling a difference large (`compareLoanBalances` in `src/loans`, T143).
  - A tolerance as a percentage of the balance, one tolerance for all loans, and a value that turns the comparison off.
  - A warning for an amount that is large next to the loan.
  - A field for the day of the month, a reminder or the rate that the lender shows (`src/loans/SPEC.md` § What the runbook leaves open).
  - A change to `loans[].balance_entry` or `alerts.balance_mismatch_tolerance_ore`.
- T154 leaves these out:
  - Reading the new fields: the login, the stored access and the import (`src/consent-command/SPEC.md` § Login on the SB1 route, and the
    follow-up tasks there and in `src/adapters/sb1/SPEC.md` § Out of scope).
  - Refusing a config whose `sb1` bank has no `adapters.sb1` or no `bank_key`. The command that needs them refuses the bank.
  - Checking `redirect_url` for the parameters `state`, `code` and `error`, which the command does, and checking that it is registered
    with the bank.
  - Checking that a bank knows a `bank_key`, and whether the API asks for one.
  - Defaults for the fields of `adapters.sb1`, and upper limits on the integers of `adapters.enable_banking`.
  - The default profile of the SB1 route, and a balance check on it.
- T172 leaves these out:
  - Reading the option, building the baseline and marking what is old (`src/planner-web/SPEC.md` § Baseline from stored data, T132, and
    its code task).
  - The option in `config/example.json`: the demo runs on that file and its store has no imported data, only the invented investment entries that
    T214 adds (`src/planner-web/SPEC.md` § Demo with investments). The demo task of T132 adds the option.
  - A value that turns the option off, and an age per loan, per account or for months apart from loan balances.
  - Checking that the store holds anything, or that the baseline file exists.
  - A change to `planner_baseline` and its fields, or to `planner_web.baseline_path_ref`, which stays required.
- T162 leaves these out:
  - Reading the settings and the password, connecting to the server and sending (T163 and the alert command, `src/alerts/SPEC.md` § Out of
    scope), and what a missing `mail_server` means when an alert is due.
  - A setting for STARTTLS, plain text, an unchecked certificate, another certificate authority, a sending without a login, a time limit or a
    second server.
  - A check that the host exists, that the port speaks TLS, or that the server accepts the sender. Config uses no network.
  - Comparing the content of the secrets, and a new rule between two references of which neither is `password_ref`.
  - A change to `alerts.channel`, `alerts.to` or the other fields of `alerts`. So `alerts.to` stays less strict than `from`.
- T207 leaves these out:
  - Projecting the tax (`projectTax`), reading the stored loan interest and the command that shows the result, each a follow-up task
    (`src/tax/SPEC.md` § Out of scope).
  - Using the share in the year-end check or anywhere else in `src/loans`: those amounts stay those of the whole loans.
  - A check of `as_of` against a clock or the income year, or of one amount against another, and a warning for old amounts.
  - A share of the debt or of the payments of a loan, a share that changes in the year, and the name of another borrower.
  - Amounts per month, extra pay, and amounts for more than one income year.
  - A change to the other fields of `tax` or `loans[]`, and to `data/`.

## Open questions

- Should `loadConfig` refuse a file marked `"_synthetic": true` outside tests, so the example can never run as a real instance [?].
- Whether more `adapter`, `kind`, `channel` or `access` values are needed; each addition is a schema change [?].
- How bank quirk profiles are versioned (ADR 0003); deferred to the adapter tasks [?].
- `payment_day` 29–31: decided in T033, the last day of a shorter month (`src/loans/SPEC.md` § Schedule
  input from config) [U: decision].
- Whether a profile that no bank references should be rejected or reported [?]. Today it is valid,
  and `config/example.json` carries one to show the stable-id branch (T010).
- Whether an adapter should reject a profile whose `stable_id_field` it knows to be unstable on its
  route (for example the aggregator's `transaction_id`) [?]; belongs to T005 (T010).
- Whether config should warn, not reject, when `pending_stale_after_days` ≤ the effective window.
  Config has no warning channel today [?] (T010).
- Whether the aggregator accepts an `http://localhost` redirect URL for an app, and whether it allows
  a query string in it [?]. Config allows both, the same rule as `actual.server_url`. Tighten it if
  fact `enable_banking.api.auth_flow` shows otherwise (T011).
- Which balance type codes the aggregator delivers [U]; config checks only for a non-empty string
  (fact `enable_banking.api.balances`, T011).
- The adapter SPEC is approved (T005 spec gate) and implemented (T021, PR #57). If field names in its
  §Config options change later, this section follows them [L] (T011).
- Whether `aspsp.name` should be unique across banks [?]. Today two banks may name the same bank, for
  example two consents at one bank (T011).
- `settingsFromConfig(config)` in `src/planner-web` returns `PlannerOptions` without an optional
  case, while `InstanceConfig.planner` and `planner_web` are optional in the type. Config guarantees
  `planner` whenever `planner_web` is present, so the caller narrows on `planner_web` first [L]. The
  planner-web tests task decides how `settingsFromConfig` reports a missing `planner_web` (T014).
- Whether an `allowed_hosts` entry equal to a loopback default (`127.0.0.1:<port>`,
  `localhost:<port>`) should be rejected as redundant [?]. Today it is accepted and harmless (T014).
- Whether a proxy setup needs IPv6 literals in `allowed_hosts` [?]. Rejected today (T014).
- Whether `planner` without `planner_web` should be reported as unused [?]. Today it is valid, since
  another caller may use the planner later (T014).
- The 0–100 bound on `planner.savings.percent` is a range check on a share, not a financial value, so
  it is not a fact [U: decision]. The same holds for the port and idle-minute ranges, which come from
  `src/planner-web/SPEC.md` (T014).
- The WHATWG parser rewrites some ASCII hosts: a numeric IPv4 shorthand (one decimal or hexadecimal
  number) becomes a dotted address, and a long IPv6 literal is shortened [V: local run 2026-12-16,
  Node 26]. Config accepts these for `https` and returns them as written. Whether to reject them [?]
  (T030).
- Whether the Actual Budget server's credential is an API key or a server password; the field keeps
  the name `api_key_ref` either way [U] (T020).
- Which rounding mode a given lender uses for monthly interest [?]. It is a per-loan option, found by
  comparing a statement with the schedule, and not a public fact (T033).
- The defaults of the two loan options repeat `DEFAULT_LOAN_CONVENTIONS` in `src/loans`, because config may
  not import loans. Loans criterion M4 checks that they stay equal [U: decision] (T033).
- The defaults `"keep-term"` and `"extend"` repeat `DEFAULT_SCHEDULE_PLAN` in `src/loans` for the same
  reason. Loans criterion D15 (T040) checks that they stay equal [U: decision] (T038).
- Whether lenders keep the term or the payment after an extra, and whether a holiday lengthens the loan
  [?]. Per-loan options with the T037 defaults; the user sets them to match the lender (T038).
- Whether a lender credits an extra paid between two payment days on the day it is paid, or with the
  next payment [?]. T038 decides that an extra goes with the first payment on or after its date, which
  does not count interest saved before that payment [U: decision] (T038).
- Whether a holiday range should be checked to contain at least one payment day, so a typo is caught [?].
  Today such a holiday is valid and has no effect (T038).
- Whether the planner page should report entries that the mapping skips (dated on or before the balance
  date, or beyond the last row) [?]. T040 decides that `loanScheduleFromConfig` does not report them; a
  page task can take it up again (T038).
- The format of an account id in Actual [?]. Config accepts any non-empty string; an id that the budget
  does not have is reported at run time as `not-found` by `resolvePushTargets` (T060).
- Whether two app accounts should ever map to one Actual account, for example one bank account reached
  through two routes [?]. T060 rejects it, because both would push the same records into one account; the
  user maps only one of them (T060).
- The upper bound 2147483647 of `step_timeout_ms` is the longest delay a Node.js timer keeps [L], the same
  bound as `src/actual-sync/SPEC.md` § Library process. It is a runtime limit, not a financial value, so it
  is not a fact. Config repeats it because it may not import actual-sync [U: decision] (T060).
- `work_dir` allows non-ASCII characters and `\`, which the path rules of `openWorkFolder` accept [L]. If
  the permission model of the library's process turns out to treat another character like `*`, config
  should reject it too [?] (T060).
- The upper bound 3650 of the three `ingest.fetch` day counts is a technical range check, not a bank's limit
  or a legal retention limit, so it is not a fact [U: decision] (T066).
- How far back a given bank lets the first fetch go is not published [V] (fact
  `enable_banking.background_history_depth`, checked 2026-12-22). A `first_fetch_days` that a bank refuses
  shows as a failed fetch in the import run; config cannot detect it (T066).
- Which `includes_pending` and `sign` fit a given bank's balance type [?] (fact `enable_banking.balance_semantics`).
  Config does not depend on the answer: without `balance_check` nothing is checked and nothing is guessed (T087).
- Whether accounts of different kinds at one bank can need different signs [?]. The field belongs to the profile, as
  `src/reconcile/SPEC.md` § Open questions says; such accounts would need two profiles and two `banks` entries (T087).
- How many days real banks put between the booking dates of the two sides of a transfer [?]. Config does not depend on
  the answer: the user of the app sets the number, and without the section no transfers are looked for (T091).
- The upper bound 31 of `transfer_match_days` is a technical range check, not a bank's limit, so it is not a fact
  [U: decision] (T091, chosen in T086).
- Where the tax card shows the interest it counts on, and which amounts are in it [U] (`src/tax/SPEC.md` § Open
  questions). Config does not depend on the answer: it takes one amount, and null when it is unknown (T099).
- Whether 3 days is a good default for `alerts.import_max_age_days` shows in use [U] (`src/alerts/SPEC.md` § Open questions).
  The user of the app can set another number (T106).
- The bounds 1 and 3650 of `alerts.import_max_age_days` are technical range checks, not a bank's limit, so they are not
  facts [U: decision] (T106, chosen in T103).
- Whether a backup directory inside this repository should be refused, as a secrets directory there is (ADR 0012): settled in T118,
  the backup command refuses it (`src/backup-command/SPEC.md` § Directory in the repository) [U: decision]. Config still accepts it,
  because it does not know where the repository is (T117).
- Whether a text that fits very much, such as one letter, should be refused in a rule of `planner_baseline` [?]. It loads today: a least
  length would also refuse a short name that is right, and the baseline shows how many records a rule took (T131).
- White space in the texts of `planner_baseline` is what `\s` matches [U: decision]. The code of `src/planner-baseline` must use the same
  set; else a text that config accepts could be empty there, and it then never fits (T131).
- The limits 64 and 100 for `id` and `label` repeat the plan rules of `src/planner` (§ Rules, plan validation) [V: read there]. They are
  limits of the app, not public facts. Config may not import the planner, so a test of `src/planner-baseline` finds a difference (T131).
- Which tolerance fits a given loan [?]. Config does not depend on the answer: the default 0 calls every difference large, and the user
  of the app sets an amount per loan after seeing some differences (T142, `src/loans/SPEC.md` § Config options).
- The SB1 login has a parameter for the bank [L]; whether it is required is [?] (fact `sb1.personal_client.api.bank_parameter`). Config does not depend on the
  answer: `bank_key` is optional, and the command decides from the fact (T154).
- Whether the bank accepts an `http://localhost` redirect URL, or one with a query [?] (fact `sb1.personal_client.api.login_request`).
  Config allows both, as on the other route (T154).
- The upper limits of `adapters.sb1` and the form of `bank_key` are technical checks of the app, not the bank's, so they are not facts
  [U: decision] (T154, chosen in T133).
- Whether 45 days is a good default for `planner_web.stored_baseline.old_after_days` shows in use [U]. The user of the app can set another
  number. It and the limits 1 and 3650 are choices of the app, so they are not facts [U: decision] (T172, chosen in T132).
- Whether a mail provider gives user names with a space or with other characters than ASCII [?]. Config rejects them, because the login of
  `src/alerts` cannot send them (T162, chosen in T161).
- Whether a setup needs the same secret for the mail login and for something else [U]. Config rejects it, so that no key of the app is sent to
  a mail server by mistake. The same password can still be in two secret files [U: decision] (T162).
- A `host` whose last label has the form of a hexadecimal number, such as `mail.0x1`, loads. Some systems may read such names as an address [L].
  The certificate must still have that name, so the password is not sent there [U] (T162).
- How two borrowers divide the interest of one loan for the tax [?] (fact `tax.interest_deduction.joint_loans`). Config does not depend on the
  answer: the user of the app enters the share, and null when it is unknown (T207).
- What holiday pay is computed from, and how the days of holiday are taken out of the wages [?] (fact `tax.holiday_pay.base`). Config does not
  depend on the answer: it takes both amounts as entered (T207).
