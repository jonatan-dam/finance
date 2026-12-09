// Lookup by fact id, dated series and typed accessors (SPEC.md § Lookup). Lookup of an unknown id
// throws; typed reads return errors and never a default value.

import type { Money, Rate } from "../core/index.js";
import { UNKNOWN } from "./schema.js";
import { type Parsed, UNIT_PARSERS } from "./units.js";
import type {
  Fact,
  FactIndex,
  FactLookupError,
  FactsResult,
  FactUnit,
  FactValueError,
  IsoDate,
} from "./types.js";

/** Lookup of a fact id or series prefix that does not exist: a programming error. */
export class UnknownFactError extends Error {
  // A declared field, not a parameter property (plan D5: native type stripping).
  readonly id: string;
  constructor(id: string) {
    super(`unknown fact id: ${id}`);
    this.name = "UnknownFactError";
    this.id = id;
  }
}

/** The opaque FactIndex: frozen facts in file order plus a map by id. */
class Index {
  readonly facts: readonly Fact[];
  readonly #byId: ReadonlyMap<string, Fact>;
  constructor(facts: readonly Fact[]) {
    this.facts = facts;
    this.#byId = new Map(facts.map((f) => [f.id, f]));
    Object.freeze(this);
  }
  get(id: string): Fact | undefined {
    return this.#byId.get(id);
  }
}

/** Build the index from validated, frozen facts (load.ts). */
export function makeIndex(facts: readonly Fact[]): FactIndex {
  return new Index(Object.freeze([...facts])) as unknown as FactIndex;
}

function internal(index: FactIndex): Index {
  const value: unknown = index;
  if (!(value instanceof Index))
    throw new TypeError("not a FactIndex from loadFacts or parseFacts");
  return value;
}

/** The fact with this id. Throws UnknownFactError (a programming error) when there is none. */
export function getFact(index: FactIndex, id: string): Fact {
  const fact = internal(index).get(id);
  if (fact === undefined) throw new UnknownFactError(id);
  return fact;
}

/** Every fact, in file order. */
export function allFacts(index: FactIndex): readonly Fact[] {
  return internal(index).facts;
}

/**
 * The fact in series `prefix` (ids `prefix.<segment>` with non-null applies_from) whose period covers
 * `date`. `no-period` when none does. Throws UnknownFactError when no such series exists at all.
 */
export function factOn(
  index: FactIndex,
  prefix: string,
  date: IsoDate,
): FactsResult<Fact, FactLookupError> {
  const head = `${prefix}.`;
  const series = internal(index).facts.filter(
    (f) =>
      f.applies_from !== null && f.id.startsWith(head) && !f.id.slice(head.length).includes("."),
  );
  if (series.length === 0) throw new UnknownFactError(prefix);
  // ISO dates compare correctly as strings.
  const hit = series.find(
    (f) =>
      f.applies_from !== null &&
      f.applies_from <= date &&
      (f.applies_to === null || date <= f.applies_to),
  );
  return hit === undefined
    ? { ok: false, error: { kind: "no-period", prefix, date } }
    : { ok: true, value: hit };
}

function read<T>(
  f: Fact,
  expected: readonly FactUnit[],
  parse: (value: string) => Parsed<T>,
): FactsResult<T, FactValueError> {
  if (f.value === UNKNOWN) return { ok: false, error: { kind: "unknown-value", id: f.id } };
  if (!expected.includes(f.unit)) {
    return { ok: false, error: { kind: "unit-mismatch", id: f.id, unit: f.unit, expected } };
  }
  const parsed = parse(f.value);
  // Loaded facts always parse under their unit; a hand-built Fact that does not is a programming error.
  if (!parsed.ok) throw new TypeError(`fact value does not parse under its unit: ${f.id}`);
  return { ok: true, value: parsed.value };
}

const RATE_UNITS: readonly FactUnit[] = Object.freeze(["percent", "percent_per_year"]);
const DECIMAL_UNITS: readonly FactUnit[] = Object.freeze(["factor", "months"]);
const INTEGER_UNITS: readonly FactUnit[] = Object.freeze(["days", "minutes", "fetches_per_day"]);
const MONEY_UNITS: readonly FactUnit[] = Object.freeze(["NOK"]);
const BOOLEAN_UNITS: readonly FactUnit[] = Object.freeze(["boolean"]);
const DATE_UNITS: readonly FactUnit[] = Object.freeze(["date"]);
const TEXT_UNITS: readonly FactUnit[] = Object.freeze(["text", "account_number"]);

/** percent | percent_per_year → Rate (e.g. "4.5" → 0.045). */
export function asRate(f: Fact): FactsResult<Rate, FactValueError> {
  return read(f, RATE_UNITS, UNIT_PARSERS.percent);
}

/** factor | months → exact decimal Rate (e.g. "10.5" → 10.5). */
export function asDecimal(f: Fact): FactsResult<Rate, FactValueError> {
  return read(f, DECIMAL_UNITS, UNIT_PARSERS.factor);
}

/** days | minutes | fetches_per_day → non-negative safe integer. */
export function asInteger(f: Fact): FactsResult<number, FactValueError> {
  return read(f, INTEGER_UNITS, UNIT_PARSERS.days);
}

/** NOK → Money (decimal kroner string to øre). */
export function asMoney(f: Fact): FactsResult<Money, FactValueError> {
  return read(f, MONEY_UNITS, UNIT_PARSERS.NOK);
}

/** boolean → true | false. */
export function asBoolean(f: Fact): FactsResult<boolean, FactValueError> {
  return read(f, BOOLEAN_UNITS, UNIT_PARSERS.boolean);
}

/** date → IsoDate. */
export function asDate(f: Fact): FactsResult<IsoDate, FactValueError> {
  return read(f, DATE_UNITS, UNIT_PARSERS.date);
}

/** text | account_number → string. */
export function asText(f: Fact): FactsResult<string, FactValueError> {
  return read(f, TEXT_UNITS, UNIT_PARSERS.text);
}
