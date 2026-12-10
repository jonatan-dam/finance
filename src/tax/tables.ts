// Parser and lookup for the text-format wage tables (SPEC.md § Withholding › Rules › Parsing;
// fact tax.withholding.text_table_format). Pure: the caller reads the file and passes the text.

import type { MoneyResult } from "../core/index.js";
import type { PayPeriod, TableParseError, WithholdingTables } from "./types.js";

// ---- Text-format layout (fact tax.withholding.text_table_format; format, not rates or limits) ----

/** Characters per line: table (4) + period code (1) + table type (1) + basis (6) + amount (6). */
const LINE_LENGTH = 18;
const TABLE_START = 0;
const TABLE_END = 4;
const PERIOD_AT = 4;
const TYPE_AT = 5;
const BASIS_START = 6;
const BASIS_END = 12;
const AMOUNT_START = 12;
const AMOUNT_END = LINE_LENGTH;
/** Table type of wage tables; the only type accepted (fact tax.withholding.table_number_scheme.<year>). */
const WAGE_TABLE_TYPE = "0";

/** Pay periods in text-format code order, code 1 first (fact tax.withholding.periods). */
export const PERIODS: readonly PayPeriod[] = Object.freeze([
  "month",
  "14-days",
  "week",
  "4-days",
  "3-days",
  "2-days",
  "1-day",
]);

/** Øre per krone; basis and amount are whole NOK and stored as øre [U: unit not stated]. */
const ORE_PER_KRONE = 100;
const DECIMAL_BASE = 10;
const DIGIT_ZERO = "0".charCodeAt(0);
const DIGIT_NINE = "9".charCodeAt(0);
const CR = "\r";

// ---- Parsed tables ----

/** One (table, period) series, sorted by basis; values in øre. */
export type Series = { readonly bases: Int32Array; readonly amounts: Int32Array };

/** The internal form behind the opaque WithholdingTables. */
export class Tables {
  readonly year: number;
  readonly #byTable: ReadonlyMap<string, ReadonlyMap<PayPeriod, Series>>;
  constructor(year: number, byTable: ReadonlyMap<string, ReadonlyMap<PayPeriod, Series>>) {
    this.year = year;
    this.#byTable = byTable;
    Object.freeze(this);
  }
  /** The periods of a table, or undefined when the table has no lines. */
  table(tableNumber: string): ReadonlyMap<PayPeriod, Series> | undefined {
    return this.#byTable.get(tableNumber);
  }
}

/** Unwraps a WithholdingTables value; throws TypeError on a value not made by the parser. */
export function internalTables(tables: WithholdingTables): Tables {
  const value: unknown = tables;
  if (!(value instanceof Tables))
    throw new TypeError("not a WithholdingTables from parseWithholdingTables");
  return value;
}

/** The first index with `bases[i] >= x`, or `bases.length` when there is none. */
export function lowerBound(bases: Int32Array, x: number): number {
  let lo = 0;
  let hi = bases.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((bases[mid] ?? 0) < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// ---- Parsing ----

type Builder = {
  readonly tableNumber: string;
  readonly periodCode: number;
  readonly bases: number[];
  readonly amounts: number[];
  readonly seen: Set<number>;
};

function isDigits(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < DIGIT_ZERO || c > DIGIT_NINE) return false;
  }
  return true;
}

/** The value of the digit field s[start, end), which is known to be ASCII digits. */
function digitsValue(s: string, start: number, end: number): number {
  let n = 0;
  for (let i = start; i < end; i++) n = n * DECIMAL_BASE + (s.charCodeAt(i) - DIGIT_ZERO);
  return n;
}

const fail = (error: TableParseError): MoneyResult<WithholdingTables, TableParseError> => ({
  ok: false,
  error,
});

/** Parses the text-format wage tables of one income year; `options.tables` keeps only the listed table numbers (all lines are still validated). */
export function parseWithholdingTables(
  text: string,
  year: number,
  options?: { readonly tables?: readonly string[] },
): MoneyResult<WithholdingTables, TableParseError> {
  const lines = text.split("\n");
  // One empty last line (after a final newline) is ignored.
  if (lines[lines.length - 1] === "") lines.pop();
  if (lines.length === 0 || (lines.length === 1 && (lines[0] === "" || lines[0] === CR)))
    return fail({ kind: "empty" });

  const builders = new Map<number, Builder>();
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    let s = lines[i] ?? "";
    if (s.endsWith(CR)) s = s.slice(0, -1);
    if (s.length !== LINE_LENGTH || !isDigits(s)) return fail({ kind: "bad-line", line: lineNo });

    const periodCode = digitsValue(s, PERIOD_AT, PERIOD_AT + 1);
    if (periodCode < 1 || periodCode > PERIODS.length)
      return fail({ kind: "unknown-period-code", line: lineNo, code: s.charAt(PERIOD_AT) });
    const type = s.charAt(TYPE_AT);
    if (type !== WAGE_TABLE_TYPE)
      return fail({ kind: "unknown-table-type", line: lineNo, code: type });

    const table = digitsValue(s, TABLE_START, TABLE_END);
    const key = table * (PERIODS.length + 1) + periodCode;
    let b = builders.get(key);
    if (b === undefined) {
      b = {
        tableNumber: s.slice(TABLE_START, TABLE_END),
        periodCode,
        bases: [],
        amounts: [],
        seen: new Set(),
      };
      builders.set(key, b);
    }
    const basis = digitsValue(s, BASIS_START, BASIS_END) * ORE_PER_KRONE;
    if (b.seen.has(basis)) return fail({ kind: "duplicate-line", line: lineNo });
    b.seen.add(basis);
    b.bases.push(basis);
    b.amounts.push(digitsValue(s, AMOUNT_START, AMOUNT_END) * ORE_PER_KRONE);
  }

  // Sort each series by basis; check monotone amounts in table, then period-code order.
  const ordered = [...builders.values()].sort((x, y) =>
    x.tableNumber === y.tableNumber
      ? x.periodCode - y.periodCode
      : x.tableNumber < y.tableNumber
        ? -1
        : 1,
  );
  const keep = options?.tables === undefined ? null : new Set(options.tables);
  const byTable = new Map<string, Map<PayPeriod, Series>>();
  for (const b of ordered) {
    const order = b.bases.map((_, i) => i).sort((x, y) => (b.bases[x] ?? 0) - (b.bases[y] ?? 0));
    const bases = new Int32Array(order.length);
    const amounts = new Int32Array(order.length);
    order.forEach((from, to) => {
      bases[to] = b.bases[from] ?? 0;
      amounts[to] = b.amounts[from] ?? 0;
    });
    const period = PERIODS[b.periodCode - 1] ?? "month";
    for (let i = 1; i < amounts.length; i++) {
      if ((amounts[i] ?? 0) < (amounts[i - 1] ?? 0))
        return fail({ kind: "not-monotone", tableNumber: b.tableNumber, period });
    }
    if (keep !== null && !keep.has(b.tableNumber)) continue;
    let periods = byTable.get(b.tableNumber);
    if (periods === undefined) {
      periods = new Map();
      byTable.set(b.tableNumber, periods);
    }
    periods.set(period, Object.freeze({ bases, amounts }));
  }

  return { ok: true, value: new Tables(year, byTable) as unknown as WithholdingTables };
}
