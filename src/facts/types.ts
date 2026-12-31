// Public types of src/facts (SPEC.md § Fact schema, Lookup, Tax-year files, facts:due; T002).

import type { IsoDate, Money, Rate } from "../core/index.js";

export type Label = "V" | "L" | "U" | "?";
export type FactStatus = "current" | "unknown";

/** Closed list; a new unit is a schema change. */
export type FactUnit =
  | "text"
  | "account_number" // string
  | "percent"
  | "percent_per_year" // Rate via parsePercent
  | "factor"
  | "months" // Rate via parseRate (exact decimal)
  | "days"
  | "minutes"
  | "fetches_per_day" // non-negative safe integer
  | "NOK" // Money via parseMoney (decimal kroner)
  | "boolean" // "true" | "false"
  | "date"; // IsoDate

export type FactSource = {
  readonly title: string;
  readonly url: string;
  readonly publisher: string;
  readonly published: IsoDate | null;
};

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

export type FactsResult<T, E = FactsLoadError> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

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
export type FactsData = {
  readonly facts: FactIndex;
  readonly taxYears: ReadonlyMap<number, TaxYear>;
};

// ---- Lookup ----

export type FactLookupError = {
  readonly kind: "no-period";
  readonly prefix: string;
  readonly date: IsoDate;
};

export type FactValueError =
  | { readonly kind: "unknown-value"; readonly id: string }
  | {
      readonly kind: "unit-mismatch";
      readonly id: string;
      readonly unit: FactUnit;
      readonly expected: readonly FactUnit[];
    };

// ---- Tax-year files ----

/** A leaf of a tax-year file; `path` is its location in the file, e.g. "bracket_tax[2].rate". */
export type TaxValue<T> =
  | {
      readonly known: true;
      readonly value: T;
      readonly label: Label;
      readonly path: string;
      readonly note?: string;
    }
  | { readonly known: false; readonly label: "?"; readonly path: string; readonly note?: string };

export type TaxBracket = { readonly threshold: TaxValue<Money>; readonly rate: TaxValue<Rate> };

export type PendingChange = {
  readonly path: string;
  readonly value?: string | number;
  readonly unit?: string;
  readonly change?: string;
};

export type TaxYear = {
  readonly year: number;
  readonly status: "adopted" | "proposal";
  readonly label: Label;
  readonly checked_on: IsoDate;
  readonly next_check: IsoDate | null;
  readonly trigger?: string;
  readonly sources: readonly FactSource[];
  readonly ordinary_income: {
    readonly rate: TaxValue<Rate>;
    readonly rate_finnmark_nord_troms: TaxValue<Rate>;
  };
  readonly personal_allowance: TaxValue<Money>;
  readonly standard_deduction_wages: {
    readonly rate: TaxValue<Rate>;
    readonly max: TaxValue<Money>;
  };
  readonly national_insurance_wages: {
    readonly rate: TaxValue<Rate>;
    readonly floor: TaxValue<Money>;
    readonly cap_share_above_floor: TaxValue<Rate>;
  };
  readonly bracket_tax: readonly TaxBracket[];
  readonly finnmark_deduction: TaxValue<Money>;
  readonly union_fees_max: TaxValue<Money>;
  readonly commuting: {
    readonly rate_per_km: TaxValue<Money>;
    readonly non_deductible_first: TaxValue<Money>;
    readonly max: TaxValue<Money>;
  };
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
    readonly changes: readonly PendingChange[];
  };
};

export type TaxYearError = { readonly kind: "missing-year"; readonly year: number };
export type TaxValueError = { readonly kind: "unknown-value"; readonly path: string };

// ---- Pinned tables ----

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

/** `id` is the first fact, in the order of SPEC § Pinned tables, that is missing, unknown or malformed. */
export type PinnedTablesError = { readonly kind: "no-pinned-values"; readonly id: string };

// ---- facts:due ----

export type DueItem =
  | {
      readonly kind: "fact";
      readonly id: string;
      readonly next_check: IsoDate;
      readonly trigger: string | null;
    }
  | { readonly kind: "tax-year"; readonly file: string; readonly next_check: IsoDate };

export type RunFactsDueOptions = {
  readonly dataDir: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly now: () => Date;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
};
