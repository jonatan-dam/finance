// Rules resolution for one income year (SPEC.md § Withholding › Rules › Rules resolution, Sources).

import type { MoneyResult } from "../core/index.js";
import { allFacts, type FactsData, taxYear } from "../facts/index.js";
import { internalTables, type Tables } from "./tables.js";
import type { MonthRule, WithholdingError, WithholdingRules, WithholdingTables } from "./types.js";

/** Fact ids that the withholding rules rely on (SPEC § Rules resolution, § Sources). */
const FACT = {
  textTableFormat: "tax.withholding.text_table_format",
  periods: "tax.withholding.periods",
  tableNumberScheme: (year: number) => `tax.withholding.table_number_scheme.${String(year)}`,
  incomeBands: (year: number) => `tax.withholding.income_bands.${String(year)}`,
  rounding: "tax.withholding.rounding",
  holidayPayMonthRule: "tax.withholding.holiday_pay_month_rule",
  halfTaxMonthRule: "tax.withholding.half_tax_month_rule",
  percentCardMonthRules: "tax.withholding.percent_card_month_rules",
} as const;

/** The tax-year value every result relies on: the year's adopted status. */
export const statusSource = (year: number) => `data/tax/${String(year)}.json#status`;

/** Label of a fact whose value is unknown. */
export const UNKNOWN_LABEL = "?";

type Method = "table" | "percent";
type SourceKey = `${Method}:${MonthRule}`;

export const sortedUnique = (xs: readonly string[]): readonly string[] =>
  Object.freeze([...new Set(xs)].sort());

/** The SPEC § Sources list for every method and month rule, with `<year>` substituted. */
function sourceLists(year: number): ReadonlyMap<SourceKey, readonly string[]> {
  const out = new Map<SourceKey, readonly string[]>();
  for (const method of ["table", "percent"] as const) {
    for (const rule of ["ordinary", "holiday-pay-month", "half-tax-month"] as const) {
      const s = [statusSource(year), FACT.rounding];
      if (method === "table")
        s.push(
          FACT.textTableFormat,
          FACT.periods,
          FACT.tableNumberScheme(year),
          FACT.incomeBands(year),
        );
      if (rule === "holiday-pay-month") s.push(FACT.holidayPayMonthRule);
      if (rule === "half-tax-month") s.push(FACT.halfTaxMonthRule);
      if (method === "percent" && rule !== "ordinary") s.push(FACT.percentCardMonthRules);
      out.set(`${method}:${rule}`, sortedUnique(s));
    }
  }
  return out;
}

/** The internal form behind the opaque WithholdingRules. */
export class Rules {
  readonly year: number;
  readonly tables: Tables | null;
  readonly #sources: ReadonlyMap<SourceKey, readonly string[]>;
  constructor(year: number, tables: Tables | null) {
    this.year = year;
    this.tables = tables;
    this.#sources = sourceLists(year);
    Object.freeze(this);
  }
  /** Sorted, unique, frozen sources for a method and month rule (null: the period, no month rule). */
  sources(method: Method, rule: MonthRule | null): readonly string[] {
    const list = this.#sources.get(`${method}:${rule ?? "ordinary"}`);
    if (list === undefined) throw new RangeError("no source list for this method and month rule");
    return list;
  }
}

/** Unwraps a WithholdingRules value; throws TypeError on a value not made by withholdingRules. */
export function internalRules(rules: WithholdingRules): Rules {
  const value: unknown = rules;
  if (!(value instanceof Rules))
    throw new TypeError("not a WithholdingRules from withholdingRules");
  return value;
}

/** Resolves the withholding rules for `year`; `tables` may be null (percentage cards need none). */
export function withholdingRules(
  data: FactsData,
  year: number,
  tables: WithholdingTables | null,
): MoneyResult<WithholdingRules, WithholdingError> {
  const ty = taxYear(data, year);
  if (!ty.ok) return { ok: false, error: { kind: "missing-year", year } };
  if (ty.value.status === "proposal") return { ok: false, error: { kind: "proposal-year", year } };

  const t = tables === null ? null : internalTables(tables);
  if (t !== null && t.year !== year)
    return { ok: false, error: { kind: "table-year-mismatch", year, tablesYear: t.year } };

  // A rule fact that is absent counts as unknown: it is a data failure, not a programming error
  // (plan decision).
  const labels = new Map(allFacts(data.facts).map((f) => [f.id, f.label]));
  const required = [
    FACT.textTableFormat,
    FACT.periods,
    FACT.tableNumberScheme(year),
    FACT.incomeBands(year),
    FACT.rounding,
    FACT.holidayPayMonthRule,
    FACT.halfTaxMonthRule,
    FACT.percentCardMonthRules,
  ].sort();
  for (const id of required) {
    const label = labels.get(id);
    if (label === undefined || label === UNKNOWN_LABEL)
      return { ok: false, error: { kind: "unknown-value", source: id } };
  }

  return { ok: true, value: new Rules(year, t) as unknown as WithholdingRules };
}
