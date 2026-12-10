# Config: specification

Status: draft, awaiting spec gate (T009: `store.tables_dir`)

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Instance-config schema (zod) and loader. Owner-specific values (which banks, accounts, loan terms, tax inputs, alert channel, sync times) live only in a private instance config outside this repository. `config/example.json` is the synthetic example.

## Public API (TypeScript signatures)

All exports go through `src/config/index.ts`.

### Instance config

```ts
import type { Money, Rate } from "../core/index.js";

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

/** `secret:<name>`, name matching ^[a-z0-9][a-z0-9-]*$. A reference only; resolving it is a later task. */
export type SecretRef = string & { readonly __brand: "SecretRef" };

/** Calendar date YYYY-MM-DD (a valid date). Replaced by core's date type when that lands. */
export type IsoDate = string;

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
};

/** One access route to one institution (ADR 0003). */
export type BankConfig = {
  readonly id: string;
  readonly adapter: "sb1" | "enable-banking";
  /** Display name only; code never branches on it. */
  readonly institution: string;
  /** Key in `profiles`, or null for the adapter's defaults. */
  readonly profile: string | null;
  readonly credentials_ref: SecretRef;
};

/** Bank-specific behaviour behind an adapter (ADR 0003). */
export type BankProfile = {
  readonly consent_days: number;
  readonly dedup_fields: readonly string[];
  readonly pending_has_stable_id: boolean;
  readonly amount_sign: "debit_negative" | "debit_positive";
  readonly booking_date_field: string;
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
  readonly monthly_payment_ore?: Money;
  /** ZERO when absent. */
  readonly fees_per_payment_ore: Money;
  readonly payment_day: number;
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
- `store.tables_dir` is optional; when present it is a non-empty string that starts with `/` and has
  no `..` path segment (T009).
- Cross-references (`invalid-reference`): `banks[].profile` names a key of `profiles`;
  `accounts[].bank` names a bank id; `loans[].detection.from_account` names an account id.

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

Loan example (synthetic): `{"id": "loan-x", "nickname": "example", "kind": "other", "amortisation": "serial",
"rate": {"source": "config", "value": "4.5"}, "principal_ore": 10000000, "term_months": 120,
"start_date": "2026-01-01", "payment_day": 20, "detection": {"from_account": "acc-001",
"payee_name_contains": "EXAMPLE LENDER"}, "balance_entry": "monthly_manual"}` → valid, `fees_per_payment_ore = 0`.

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
| `loans[].fees_per_payment_ore` | Money | `0` | Fee charged with each payment | `5000` |
| `tax.withholding` | `table` \| `percent` | required | Withholding method on the tax card | `"table"` |
| `tax.finnmark_zone` | boolean | required | Whether the regional tax rules apply | `false` |
| `tax.holiday_pay_rate` | percent string | required | Holiday-pay rate used for the holiday month | `"10.2"` |
| `tax.expected_interest_ore` | Money or null | required | Expected deductible interest for the year, null if unknown | `null` |
| `tax.holiday_pay_month` | integer 1–12 | `6` | Month the payer pays holiday pay (T003) | `6` |
| `tax.half_tax_month` | `11` \| `12` | required | Month the payer takes half withholding (T003) | `12` |
| `tax.holiday_pay_rule` | `holiday-pay-exempt` \| `month-pay-exempt` | required | Holiday-month exemption the payer uses: holiday pay not withheld, or one ordinary month's pay exempt (T003) | `"holiday-pay-exempt"` |
| `sync.times` | `HH:MM[]` | required | Local times to fetch | `["06:00", "16:00"]` |
| `sync.timezone` | IANA zone | required | Zone for `sync.times` | `"Europe/Oslo"` |
| `alerts.consent_warn_days` | int[] | required | Days before consent expiry to warn | `[14, 3]` |
| `alerts.balance_mismatch_tolerance_ore` | Money | required | Allowed difference before a balance alert | `0` |
| `alerts.tax_card_gap_ore` | Money | required | Yearly withholding gap that triggers an alert | `200000` |
| `actual.server_url` | URL | required | Actual Budget server | `https://actual.example` |
| `store.tables_dir` | absolute path | absent | Private directory for the downloaded withholding tables, outside the repository; absent when the instance has none (T009, `src/store/SPEC.md`) | `"/var/lib/example-app/tables"` |

## Out of scope

- Resolving `secret:<name>` references to values (a later task; `store`/adapters).
- Checking config values against facts (e.g. `consent_days` against the PSD2 maximum, `sync.times`
  against an aggregator's fetch limit, whether `rate.fact_prefix` names an existing series, whether a
  tax file exists for `income_year`). `config` may not import `facts`; the composition root does this.
- Versioning of bank profiles and migrations between config versions (`version` is fixed at 1).
- JSONC, YAML or any format other than plain JSON.
- Hot reload; the config is loaded once at start.

## Open questions

- Should `loadConfig` refuse a file marked `"_synthetic": true` outside tests, so the example can never run as a real instance [?].
- Whether more `adapter`, `kind`, `channel` or `access` values are needed; each addition is a schema change [?].
- How bank quirk profiles are versioned (ADR 0003); deferred to the adapter tasks [?].
- Whether `payment_day` 29–31 needs a month-end rule; left to the loans module [?].
