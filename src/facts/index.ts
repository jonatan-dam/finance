// Public API of src/facts (SPEC.md § Fact schema, Lookup, Tax-year files, facts:due; T002).
// Only re-exports: the implementation lives in the internal files of this module.

import type { FactIndex, FactsResult, PinnedTables, PinnedTablesError } from "./types.js";

export type { IsoDate } from "../core/index.js";
export type {
  DueItem,
  Fact,
  FactIndex,
  FactLookupError,
  FactSource,
  FactStatus,
  FactsData,
  FactsIssue,
  FactsLoadError,
  FactsResult,
  FactUnit,
  FactValueError,
  Label,
  PendingChange,
  PinnedTables,
  PinnedTablesError,
  RunFactsDueOptions,
  TaxBracket,
  TaxValue,
  TaxValueError,
  TaxYear,
  TaxYearError,
} from "./types.js";

// ---- Loading ----

export { formatFactsIssues } from "./issues.js";
export { loadData, loadFacts, parseFacts } from "./load.js";

// ---- Lookup ----

export {
  allFacts,
  asBoolean,
  asDate,
  asDecimal,
  asInteger,
  asMoney,
  asRate,
  asText,
  factOn,
  getFact,
  UnknownFactError,
} from "./lookup.js";

// ---- Tax-year files ----

export { known, loadTaxYear, parseTaxYear, taxYear } from "./tax-year.js";

// ---- Pinned tables ----

/** The values pinned in `tax.text_tables.<year>.*`. Pure; never throws. */
export const pinnedTables: (
  index: FactIndex,
  year: number,
) => FactsResult<PinnedTables, PinnedTablesError> = () => {
  throw new Error("not implemented");
};

// ---- facts:due ----

export { dueFacts, runFactsDue } from "./due.js";
