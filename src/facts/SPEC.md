# Facts: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Loads `data/facts.json` and `data/tax/<year>.json`, validates them with a zod schema in `src/facts/schema.ts`, offers lookup by fact id, and lists facts that are due for a re-check (`pnpm facts:due`).

## Public API (TypeScript signatures)

All exports go through `src/facts/index.ts`.

### Fact schema

```ts
import type { IsoDate, Money, Rate } from "../core/index.js";

export type { IsoDate } from "../core/index.js";

export type Label = "V" | "L" | "U" | "?";
export type FactStatus = "current" | "unknown";

/** Closed list; a new unit is a schema change. */
export type FactUnit =
  | "text" | "account_number"           // string
  | "percent" | "percent_per_year"      // Rate via parsePercent
  | "factor" | "months"                 // Rate via parseRate (exact decimal)
  | "days" | "minutes" | "fetches_per_day" // non-negative safe integer
  | "NOK"                               // Money via parseMoney (decimal kroner)
  | "boolean"                           // "true" | "false"
  | "date";                             // IsoDate

export type FactSource = { readonly title: string; readonly url: string; readonly publisher: string; readonly published: IsoDate | null };

/** One record of data/facts.json, as stored (value stays a string). */
export type Fact = {
  readonly id: string;
  readonly value: string;
  readonly unit: FactUnit;
  readonly applies_from: IsoDate | null;
  readonly applies_to: IsoDate | null;
  readonly status: FactStatus;
  readonly label: Label;
  readonly source: FactSource | null;
  readonly checked_on: IsoDate | null;
  readonly next_check: IsoDate | null;
  readonly trigger: string | null;
  readonly notes: string;
};

// ---- Loading ----

export type FactsResult<T, E = FactsLoadError> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

/** One problem; `path` is "" for file-level problems, else e.g. "facts[3].applies_to". */
export type FactsIssue = {
  readonly kind: "not-found" | "unreadable" | "invalid-json" | "invalid-schema";
  readonly file: string;
  readonly path: string;
  readonly message: string;
};

/** Every problem in every file read, never just the first; `issues` is non-empty. */
export type FactsLoadError = { readonly issues: readonly FactsIssue[] };

/** Validated, deeply frozen facts with an id index. Opaque. */
export type FactIndex = { readonly __brand: "FactIndex" };

/** All loaded data: facts plus every tax-year file, keyed by year. */
export type FactsData = { readonly facts: FactIndex; readonly taxYears: ReadonlyMap<number, TaxYear> };

/** Read and validate a facts file (read-only). */
export function loadFacts(path: string): FactsResult<FactIndex>;

/** Validate an already-parsed facts document (pure). */
export function parseFacts(input: unknown, file: string): FactsResult<FactIndex>;

/** Read `<dataDir>/facts.json` and every `<dataDir>/tax/<year>.json`; issues from all files are combined. */
export function loadData(dataDir: string): FactsResult<FactsData>;

/** One line per issue: `<file>: <path>: <message>`. */
export function formatFactsIssues(error: FactsLoadError): string;
```

#### Fact validation rules

- Top level: `{ facts: Fact[] }` plus optional `_comment` (string) and `_synthetic` (`true`). Unknown
  keys are rejected at every level; all twelve fact keys must be present (null where allowed).
- `id` matches `^[a-z][a-z0-9_]*(\.[a-z0-9][a-z0-9_-]*)*$` and is unique.
- `value` is a string. Unknown triple: `label` is `"?"` ⇔ `status` is `"unknown"` ⇔ `value` is `"unknown"`.
- Otherwise `value` must parse under its `unit` (table above), so typed reads can only fail on unit
  mismatch.
- `source` and `checked_on` may be null only when `label` is `"?"`.
- Dates are valid YYYY-MM-DD. `applies_to` non-null requires `applies_from`; `applies_from ≤ applies_to`.
- Dated series: facts whose `applies_from` is non-null, grouped by parent id (the id without its last
  segment). Within a group, all facts have the same `unit` and no two periods overlap
  (`applies_to: null` means open-ended).
- Key names in issue paths (T028; the same rule as in `src/config/SPEC.md`, and already how the code
  behaves): an object key is written into `path` as it is only when it is 1–64 characters from
  `[A-Za-z0-9_.-]`. Any other key is written as the fixed text `<unprintable key>`. This holds for
  facts documents and tax-year files, at every level. The key's own text then appears in no `path`,
  `message` or `formatFactsIssues` line. Issues are not merged: each unknown key gives its own issue,
  also when two of them get the same `path`.

### Lookup

```ts
/** The fact with this id. Throws UnknownFactError (a programming error) when there is none. */
export function getFact(index: FactIndex, id: string): Fact;

/** Every fact, in file order. */
export function allFacts(index: FactIndex): readonly Fact[];

export class UnknownFactError extends Error { readonly id: string }

export type FactLookupError = { readonly kind: "no-period"; readonly prefix: string; readonly date: IsoDate };

/**
 * The fact in series `prefix` (ids `prefix.<segment>` with non-null applies_from) whose period covers
 * `date`. `no-period` when none does. Throws UnknownFactError when no such series exists at all.
 */
export function factOn(index: FactIndex, prefix: string, date: IsoDate): FactsResult<Fact, FactLookupError>;

export type FactValueError =
  | { readonly kind: "unknown-value"; readonly id: string }
  | { readonly kind: "unit-mismatch"; readonly id: string; readonly unit: FactUnit; readonly expected: readonly FactUnit[] };

/** percent | percent_per_year → Rate (e.g. "4.5" → 0.045). */
export function asRate(f: Fact): FactsResult<Rate, FactValueError>;
/** factor | months → exact decimal Rate (e.g. "10.5" → 10.5). */
export function asDecimal(f: Fact): FactsResult<Rate, FactValueError>;
/** days | minutes | fetches_per_day → non-negative safe integer. */
export function asInteger(f: Fact): FactsResult<number, FactValueError>;
/** NOK → Money (decimal kroner string to øre). */
export function asMoney(f: Fact): FactsResult<Money, FactValueError>;
/** boolean → true | false. */
export function asBoolean(f: Fact): FactsResult<boolean, FactValueError>;
/** date → IsoDate. */
export function asDate(f: Fact): FactsResult<IsoDate, FactValueError>;
/** text | account_number → string. */
export function asText(f: Fact): FactsResult<string, FactValueError>;
```

Every typed accessor returns `unknown-value` for a fact whose value is `"unknown"` (before checking
the unit) and `unit-mismatch` when the unit is not in its list. None returns a default.

### Tax-year files

```ts
/** A leaf of a tax-year file; `path` is its location in the file, e.g. "bracket_tax[2].rate". */
export type TaxValue<T> =
  | { readonly known: true; readonly value: T; readonly label: Label; readonly path: string; readonly note?: string }
  | { readonly known: false; readonly label: "?"; readonly path: string; readonly note?: string };

export type TaxBracket = { readonly threshold: TaxValue<Money>; readonly rate: TaxValue<Rate> };

export type TaxYear = {
  readonly year: number;
  readonly status: "adopted" | "proposal";
  readonly label: Label;
  readonly checked_on: IsoDate;
  readonly next_check: IsoDate | null;
  readonly trigger?: string;
  readonly sources: readonly FactSource[];
  readonly ordinary_income: { readonly rate: TaxValue<Rate>; readonly rate_finnmark_nord_troms: TaxValue<Rate> };
  readonly personal_allowance: TaxValue<Money>;
  readonly standard_deduction_wages: { readonly rate: TaxValue<Rate>; readonly max: TaxValue<Money> };
  readonly national_insurance_wages: { readonly rate: TaxValue<Rate>; readonly floor: TaxValue<Money>; readonly cap_share_above_floor: TaxValue<Rate> };
  readonly bracket_tax: readonly TaxBracket[];
  readonly finnmark_deduction: TaxValue<Money>;
  readonly union_fees_max: TaxValue<Money>;
  readonly commuting: { readonly rate_per_km: TaxValue<Money>; readonly non_deductible_first: TaxValue<Money>; readonly max: TaxValue<Money> };
  readonly ips_max: TaxValue<Money>;
  readonly bracket_tax_finnmark_note?: TaxValue<string>;
  readonly wealth_tax_primary_home?: {
    readonly valuation_share: TaxValue<Rate>;
    readonly valuation_share_limit: TaxValue<Money>;
    readonly tax_free_net_wealth: TaxValue<Money>;
    readonly debt_deductible: TaxValue<string>;
  };
  /** Carried as data, never applied to the values above. */
  readonly pending_changes?: {
    readonly label: Label;
    readonly source: FactSource;
    readonly changes: readonly { readonly path: string; readonly value?: string | number; readonly unit?: string; readonly change?: string }[];
  };
};

/** Read and validate one tax-year file; the file name must be `<year>.json` matching `year`. */
export function loadTaxYear(path: string): FactsResult<TaxYear>;

/** Validate an already-parsed tax-year document (pure). */
export function parseTaxYear(input: unknown, file: string): FactsResult<TaxYear>;

export type TaxYearError = { readonly kind: "missing-year"; readonly year: number };
export type TaxValueError = { readonly kind: "unknown-value"; readonly path: string };

/** The loaded tax year, or `missing-year`. */
export function taxYear(data: FactsData, year: number): FactsResult<TaxYear, TaxYearError>;

/** The value of a known leaf, or `unknown-value` with its path. */
export function known<T>(v: TaxValue<T>): FactsResult<T, TaxValueError>;
```

#### Tax-year validation rules

- Leaves are `{ value, unit, label, note? }`, strict. The unit is fixed per key: `NOK` for amounts,
  `percent` for rates, `NOK_per_km` for `commuting.rate_per_km`, `text` for notes.
- `NOK` values are JSON integers of whole kroner, converted with core `kroner()`; `NOK_per_km` is a
  decimal string converted with `parseMoney`; `percent` is a decimal string converted with
  `parsePercent`; `text` is a string.
- `value: "unknown"` is allowed only with `label: "?"` and gives `{ known: false }`; `label: "?"` with
  any other value is rejected.
- Required keys as in `TaxYear`; optional keys are those marked `?`. Unknown keys are rejected; the top
  level also allows `_comment` and `_synthetic`.
- `bracket_tax` is non-empty; its known thresholds are strictly increasing.
- `status: "proposal"` requires non-null `next_check`.

<a id="pinned-tables"></a>

### Pinned tables

The one reader of the facts `tax.text_tables.<year>.*`, which describe the published file with the withholding tables of an income year. The tables
command (`src/tables-command/SPEC.md`) and the planner page (`src/planner-web/SPEC.md` § Startup) both use it. T158 specifies it, T159 builds it.

```ts
/** The pinned description of one income year's table file. The same fields as `PinnedTablesSource` of `src/store`, which facts may not import. */
export type PinnedTables = {
  readonly year: number;
  readonly url: string;
  readonly zipSha256: string;
  readonly zipBytes: number;
  readonly entryName: string;
  readonly entrySha256: string;
  readonly entryBytes: number;
};

/** `id` is the first fact, in the order of the table below, that is missing, unknown or malformed. */
export type PinnedTablesError = { readonly kind: "no-pinned-values"; readonly id: string };

/** The values pinned in `tax.text_tables.<year>.*`. Pure; never throws. */
export function pinnedTables(index: FactIndex, year: number): FactsResult<PinnedTables, PinnedTablesError>;
```

| Order | Fact `tax.text_tables.<year>.` | Field | Read as |
|---|---|---|---|
| 1 | `url` | `url` | the text before the first white space; a description may follow it |
| 2 | `zip_sha256` | `zipSha256` | the text as it is |
| 3 | `zip_bytes` | `zipBytes` | decimal digits `0` to `9` and nothing else, as a number; any other text is malformed |
| 4 | `entry_name` | `entryName` | the text as it is |
| 5 | `entry_sha256` | `entrySha256` | the text as it is |
| 6 | `entry_bytes` | `entryBytes` | as `zip_bytes` |

- `year` in the result is the argument. A fact of another year is never used.
- A fact with the status `unknown` counts as unknown. The label, the unit and the dates of a fact are not looked at.
- Whether the address is `https:`, a checksum has 64 hex digits, or a size is in range is not checked here. `src/store` checks that before it uses the
  values (`src/store/SPEC.md` § Withholding tables, Arguments), so the rule is in one place.
- These are the rules of the internal function `pinnedSource` in `src/planner-web/run.ts`, which T159 replaces with this one. New is only that the error
  names the fact.

### facts:due

```ts
export type DueItem =
  | { readonly kind: "fact"; readonly id: string; readonly next_check: IsoDate; readonly trigger: string | null }
  | { readonly kind: "tax-year"; readonly file: string; readonly next_check: IsoDate };

/** Facts and tax-year files with next_check ≤ today, sorted by next_check, then id or file. Pure. */
export function dueFacts(data: FactsData, today: IsoDate): readonly DueItem[];

/**
 * The `pnpm facts:due` command as a testable function. Loads `dataDir`; on load issues prints them to
 * `err` and returns 1. Otherwise prints the due list to `out` and returns 0. `today` comes from
 * `env.FACTS_TODAY` (must be a valid IsoDate, else exit code 2) or the current UTC date.
 */
export function runFactsDue(opts: {
  readonly dataDir: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly now: () => Date;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}): 0 | 1 | 2;
```

The output format is fixed, because the runner and CI parse the output of `pnpm facts:due`
(`src/facts/due-main.ts`):
`facts:due: none due on <today>` when nothing is due; otherwise `facts due on <today>:` followed by one
line per item: `- <id> (next_check <date>; <trigger or "no trigger">)` or
`- data/tax/<year>.json (next_check <date>)`.

The entry file is `src/facts/due-main.ts`. It calls `runFactsDue` with `data/`, `process.env`, the
clock and the console, and exits with its code. `package.json`, the runner and CI have used it since
PR #13, which removed the old script.

## Acceptance criteria

### Facts (T002)

- [ ] `loadData("data")` on the repository's own `data/` returns `ok: true` (every fact in `data/facts.json`, and every tax-year file present).
- [ ] `loadFacts` / `loadTaxYear` / `loadData` return `not-found`, `unreadable` and `invalid-json` issues for a missing file, a directory and malformed JSON; `loadData` reports issues from all broken files at once.
- [ ] A facts document with several problems returns all of them, each with its `path`.
- [ ] Unknown keys, a missing fact key, a duplicate id, an id not matching the pattern, an unknown unit, label, or status are each rejected.
- [ ] The unknown triple is enforced: `label "?"` with status `current`, status `unknown` with a real value, and value `"unknown"` with label `V` are each rejected.
- [ ] A known value that does not parse under its unit is rejected at load (e.g. `percent` `"4,5"`, `days` `"1.5"`, `boolean` `"yes"`, `date` `"2026-02-30"`, `NOK` `"10.001"`).
- [ ] Null `source` or `checked_on` is rejected unless the label is `"?"`.
- [ ] `applies_to` without `applies_from`, and `applies_from > applies_to`, are rejected.
- [ ] Two overlapping periods in one dated series, or mixed units in one series, are rejected; adjacent periods (one ends the day before the next starts) are accepted.
- [ ] `getFact` returns the stored record unchanged (label included); an unknown id throws `UnknownFactError` carrying the id.
- [ ] `factOn` returns the fact whose period covers the date, including both end dates; `no-period` for a date in a gap or outside all periods; open-ended `applies_to` covers every later date; an unknown prefix throws `UnknownFactError`; undated facts sharing the prefix are ignored.
- [ ] Each typed accessor returns the parsed value for each of its units, `unknown-value` for an unknown fact, and `unit-mismatch` (with `expected`) for any other unit; `asRate` of `"4.5"` equals core `parsePercent("4.5")`; `asDecimal` of `"10.5"` equals `parseRate("10.5")`.
- [ ] Tax files: the repository's 2026 file gives `personal_allowance` as known Money equal to `kroner(<file value>)`; 2027 `unknown` leaves are `{ known: false }` and `known()` on them returns `unknown-value` with the path.
- [ ] Tax files: a wrong unit for a key, a `NOK` value given as a string or fraction, a `percent` given as a number, `"unknown"` with a label other than `"?"`, non-increasing bracket thresholds, a file name not matching `year`, and `proposal` without `next_check` are each rejected.
- [ ] `pending_changes` is returned as data and does not change any leaf value.
- [ ] `taxYear(data, y)` returns the year when loaded and `missing-year` otherwise.
- [ ] `dueFacts` returns exactly the facts and tax files with `next_check ≤ today`, sorted by `next_check`, then id or file; items with `next_check` null are never due.
- [ ] `runFactsDue` prints the exact lines described above (golden strings for none due, a due fact with and without trigger, a due tax file), returns 0; returns 1 with the issues on `err` when data is invalid; returns 2 for an invalid `FACTS_TODAY`.
- [ ] Returned facts and tax years are deeply frozen.
- [ ] `src/facts` only reads files under the given data directory, never writes, and imports only `src/core/index.ts` (checked by test or lint rule).
- [ ] No rate, limit or tax value appears as a literal in `src/facts` code; tests use synthetic fixtures with `"_synthetic": true` except the load test of the repository's own `data/`.
- [ ] Everything above is exported from `src/facts/index.ts`.

<a id="key-names"></a>

### Key names in issue paths (T028)

Public API: no change. `safeKey` stays internal to `src/facts` and is tested only through `parseFacts`,
`parseTaxYear` and `formatFactsIssues`. These criteria describe what the code already does, so the
tests are expected to pass without an implementation change. Every case starts from a valid synthetic
document (`fixtures/facts/data`) with only the named keys added, each with the value `1` unless stated.

- [ ] K1 An unknown key whose name is plain is shown as it is. Inside `facts[0]`, the key
      `"zz_extra-key.1"` gives an `invalid-schema` issue at `facts[0].zz_extra-key.1`, and a key of
      exactly 64 `a` characters gives one at `facts[0].` followed by those 64 characters. In a
      tax-year document, `"zz_extra-key.1"` inside `commuting` gives one at `commuting.zz_extra-key.1`.
- [ ] K2 Each of these unknown keys inside `facts[0]` gives exactly one issue, `invalid-schema` at
      `facts[0].<unprintable key>`, and no issue `path` or `message` contains the key's text (not
      checked for `""` or for the literal key `"<unprintable key>"`, whose text is the placeholder):
      65 `a` characters, `"bad key"`, `"x\nf.json: forged: line"`, `""`, `"nøkkel"`, `"a:b"`, `"a/b"`,
      `"a\"b"` and `"<unprintable key>"`. The two keys `"bad key"` and `"a:b"` together give two
      issues at that path.
- [ ] K3 The placeholder is used at every level. For `parseFacts`, the unknown key `"bad key"` at the
      top level gives an issue at `<unprintable key>`, and inside `facts[0].source` at
      `facts[0].source.<unprintable key>`. For `parseTaxYear`, it gives an issue at
      `<unprintable key>` (top level), `commuting.<unprintable key>`,
      `personal_allowance.<unprintable key>` (inside a leaf) and `bracket_tax[0].<unprintable key>`.
- [ ] K4 The rule also holds for the tax-year check that `value: "unknown"` goes with `label: "?"`,
      which runs on unknown keys too. The unknown top-level key `"bad key"` holding
      `{"value": "unknown", "label": "V"}` gives two issues, at `<unprintable key>` and at
      `<unprintable key>.label`, and no issue `path` or `message` contains `bad key`.
- [ ] K5 A key cannot forge a line. For a facts document, and for a tax-year document, whose only
      problem is the unknown top-level key `"x\nf.json: forged: line"`, `formatFactsIssues` returns
      exactly one line, which does not contain `forged`.

### Pinned tables (T158)

- [ ] `pinnedTables` and its two types: criterion WT2 of `src/tables-command/SPEC.md`, built by T159.

## Invariants

- Every fact has: id, value, unit, applies_from, applies_to, status, label, source{title,url,publisher,published}, checked_on, next_check, trigger, notes.
- Values are strings in data/ and are parsed by unit; money and rates never become floats.
- Lookup by an unknown id is an error, never a default value.
- Labels are read as stored; code never upgrades a label.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

Property-test invariants (T002):
- `parseFacts(x)` never throws for any JSON value; it is `ok` or has non-empty `issues`.
- For every valid fact, `getFact(index, f.id)` deep-equals the input record, label included.
- For a generated non-overlapping series and any date, `factOn` returns the unique fact whose period
  contains the date, or `no-period` exactly when no period contains it.
- `dueFacts(data, t)` is monotone in `t`: every item due at `t` is due at any later date.
- Every typed accessor either returns the value parsed by core for its unit or an error; never a number
  from `parseFloat`/`Number()` of a rate or money string.

Property-test invariants (T158, built by T159; generated years and values of the six facts):
- `pinnedTables` never throws. It gives a value exactly when all six facts of the year are there and known and both sizes are decimal digits.
- An error names the first fact in the stated order for which that does not hold. Facts of other years never change the result.

Property-test invariants (T028; generated unknown key names, each with the value `1`):
- For any key `k` added to `facts[0]` of a valid facts document that is not one of the twelve fact keys
  or `__proto__`, there is exactly one issue. It is at `facts[0].<k>` when `k` matches
  `^[A-Za-z0-9_.-]{1,64}$`, and otherwise at `facts[0].<unprintable key>`. In the second case no issue
  `path` or `message` contains `k` (for `k` of at least 4 characters that is not a substring of a fixed
  message or of the placeholder).
- The same holds for a key added to `commuting` of a valid tax-year document, at `commuting.<k>` or
  `commuting.<unprintable key>`, for `k` that is not one of the keys of `commuting` or `__proto__`.
- `formatFactsIssues(error)` has exactly `error.issues.length` lines, whatever the key names (for a
  `file` without a line break).

## Synthetic examples

Every example and fixture carries `"_synthetic": true`.

Synthetic series `example.rate` (unit `percent_per_year`):

| id | value | applies_from | applies_to |
|---|---|---|---|
| `example.rate.p1` | `"4.0"` | 2030-01-01 | 2030-06-30 |
| `example.rate.p2` | `"5.0"` | 2030-07-01 | null |
| `example.rate.note` | `"how the rate is set"` (unit `text`) | null | null |

| Call | Result |
|---|---|
| `factOn(ix, "example.rate", "2030-01-01")` | `example.rate.p1` |
| `factOn(ix, "example.rate", "2030-06-30")` | `example.rate.p1` |
| `factOn(ix, "example.rate", "2030-07-01")` | `example.rate.p2` |
| `factOn(ix, "example.rate", "2099-12-31")` | `example.rate.p2` |
| `factOn(ix, "example.rate", "2029-12-31")` | `no-period` |
| `factOn(ix, "example.nothing", "2030-01-01")` | throws `UnknownFactError` |
| `asRate(getFact(ix, "example.rate.p1"))` | `parsePercent("4.0")` (0.04) |
| `asRate(getFact(ix, "example.rate.note"))` | `unit-mismatch`, expected `["percent", "percent_per_year"]` |
| changing p2's `applies_from` to `2030-06-30` | load fails: overlap in `example.rate` |

Other synthetic facts:

| Fact | Accessor | Result |
|---|---|---|
| `{id: "example.wait", unit: "days", value: "30"}` | `asInteger` | `30` |
| `{id: "example.months", unit: "months", value: "10.5"}` | `asDecimal` | `parseRate("10.5")` |
| `{id: "example.flag", unit: "boolean", value: "false"}` | `asBoolean` | `false` |
| `{id: "example.fee", unit: "NOK", value: "49.50"}` | `asMoney` | `4950` øre |
| `{id: "example.open", unit: "text", value: "unknown", label: "?", status: "unknown"}` | `asText` | `unknown-value` |

Synthetic tax leaf: `{"value": 100000, "unit": "NOK", "label": "V"}` → `{known: true, value: 10000000 øre}`;
`{"value": "unknown", "unit": "percent", "label": "?"}` → `{known: false}`.

Unknown keys added to a valid synthetic document (T028):

| Key added | Issue path |
|---|---|
| `facts[0]["zz_extra-key.1"]` | `facts[0].zz_extra-key.1` |
| `facts[0]["bad key"]` | `facts[0].<unprintable key>` |
| `facts[0]["x\nf.json: forged: line"]` | `facts[0].<unprintable key>`; one output line |
| `commuting["bad key"]` (tax year) | `commuting.<unprintable key>` |

Pinned tables (T158). `P` is an index with six facts for 2030: `url` `"https://tables.example/2030/tables.zip — an invented file"`, `zip_sha256` 64
times `a`, `zip_bytes` `"1200"`, `entry_name` `"tables.txt"`, `entry_sha256` 64 times `b`, `entry_bytes` `"4800"`:

| Index and year | Result |
|---|---|
| `P`, 2030 | value `{ year: 2030, url: "https://tables.example/2030/tables.zip", zipSha256: "aaa…", zipBytes: 1200, entryName: "tables.txt", entrySha256: "bbb…", entryBytes: 4800 }` (64 characters each) |
| `P` with `url` `"https://tables.example/2030/tables.zip"` | the same value |
| `P`, 2031 | `no-pinned-values`, `tax.text_tables.2031.url` |
| `P` without `entry_name` | `no-pinned-values`, `tax.text_tables.2030.entry_name` |
| `P` with `zip_sha256` unknown | `no-pinned-values`, `tax.text_tables.2030.zip_sha256` |
| `P` with `zip_bytes` `"1 200"`, `"1.2"`, `"-1"`, `"0x10"` or `"1200 bytes"` | `no-pinned-values`, `tax.text_tables.2030.zip_bytes` |
| `P` with `entry_bytes` `"4,800"` and without `zip_sha256` | `no-pinned-values`, `tax.text_tables.2030.zip_sha256` |
| `P` with `url` `"http://tables.example/a.zip"`, or `zip_sha256` `"ABC"` | a value with that text; `src/store` refuses it |

facts:due with `FACTS_TODAY=2030-03-01` and synthetic facts `a.b` (next_check 2030-03-01, trigger "T"),
`c.d` (next_check 2030-02-01, trigger null), `e.f` (next_check 2030-03-02), and a tax file
`data/tax/2031.json` with next_check 2030-01-15:

```
facts due on 2030-03-01:
- data/tax/2031.json (next_check 2030-01-15)
- c.d (next_check 2030-02-01; no trigger)
- a.b (next_check 2030-03-01; T)
```

## Config options

| Option | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `FACTS_TODAY` (env, `facts:due` only) | IsoDate | current UTC date | Overrides "today" for tests and the runner | `2030-03-01` |

## Out of scope

- Fetching or re-verifying facts from the web (`/reverify-facts`, `pnpm task facts`).
- Applying `pending_changes` to a tax year, or merging proposal and adopted values.
- Choosing a tax year by date; callers pass the year.
- Editing `scripts/` or CI (owner-only); they have called `src/facts/due-main.ts` since PR #13.
- Schemas for future `data/` files other than `facts.json` and `tax/<year>.json`.
- Exporting `safeKey`, or sharing it with `src/config`; the modules may not import each other (T028).
- Merging issues that have the same path and message (T028).

## Open questions

- How the `facts:due` entry runs under Node without a build step or a new dependency: settled, `src/facts/due-main.ts` runs on Node's native type stripping (PR #13).
- Whether "today" for `facts:due` should be the Europe/Oslo date rather than UTC; UTC is kept, as in the output the runner and CI already use [L].
- Whether tax-year files should move to the fact schema (one leaf per fact id) later; kept as typed files for T003 [?].
- `formatFactsIssues` prints `file` as given, so a file name with a line break under `data/tax/` could
  still split an output line. File names come from the repository, not from pasted data, so this is
  left as it is [L] (T028).
