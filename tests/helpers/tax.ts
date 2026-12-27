// Helpers for the src/tax withholding tests (T003). Test code only; the oracles here follow the
// SPEC's rules directly (src/tax/SPEC.md § Withholding › Rules) and are not the implementation.
import * as fc from "fast-check";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import {
  type Money,
  type MoneyResult,
  ore,
  parsePercent,
  type Rate,
} from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import { type FactsData, loadData, parseFacts } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/tax
import {
  type HolidayPayRule,
  type Month,
  type PayPeriod,
  parseWithholdingTables,
  type WithholdingCard,
  type WithholdingRules,
  type WithholdingTables,
  withholdingRules,
} from "../../src/tax/index.js";
import { type JsonObject, readJson, repoPath } from "./json.js";

// Deterministic property runs: a fixed seed, no time or randomness outside fast-check.
fc.configureGlobal({ seed: 3003, numRuns: 100, includeErrorInReport: true });

/** The income year of T003. */
export const YEAR = 2026;

/** The pay periods in text-format code order 1–7 (SPEC § PayPeriod). */
export const PERIODS: readonly PayPeriod[] = [
  "month",
  "14-days",
  "week",
  "4-days",
  "3-days",
  "2-days",
  "1-day",
];

/** Text-format period code ("1"–"7") of a pay period. */
export function periodCode(period: PayPeriod): string {
  return String(PERIODS.indexOf(period) + 1);
}

/** One text-format line: table (4) + period code (1) + table type "0" (1) + basis NOK (6) + amount NOK (6). */
export function line(
  table: string,
  period: PayPeriod,
  basisNok: number,
  amountNok: number,
): string {
  return `${table}${periodCode(period)}0${String(basisNok).padStart(6, "0")}${String(amountNok).padStart(6, "0")}`;
}

/** The lines of the SPEC's synthetic example table (fixtures/tax/withholding-synthetic.json). */
export function exampleLines(): string[] {
  const doc = readJson("fixtures/tax/withholding-synthetic.json") as JsonObject;
  return [...(doc.lines as string[])];
}

/** The example table as text: LF line endings and a final newline. */
export function exampleText(): string {
  return `${exampleLines().join("\n")}\n`;
}

/** The ok value of a result; fails the test with the error when it is not ok. */
export function ok<T, E>(r: MoneyResult<T, E>): T {
  if (!r.ok) throw new Error(`expected ok, got error ${JSON.stringify(r.error)}`);
  return r.value;
}

/** The error of a result; fails the test when it is ok. */
export function err<T, E>(r: MoneyResult<T, E>): E {
  if (r.ok) throw new Error(`expected an error, got ok ${JSON.stringify(r.value)}`);
  return r.error;
}

let cachedData: FactsData | undefined;

/** The repository's data/ directory (facts.json and data/tax/<year>.json), loaded once. */
export function repoData(): FactsData {
  if (cachedData === undefined) {
    const loaded = loadData(repoPath("data"));
    if (!loaded.ok)
      throw new Error(`test setup: data/ does not load: ${JSON.stringify(loaded.error)}`);
    cachedData = loaded.value;
  }
  return cachedData;
}

/** Synthetic FactsData: the facts of data/facts.json with `unknownIds` made unknown (`?`), and the given tax years. */
export function dataWithUnknownFacts(
  unknownIds: readonly string[],
  taxYears: FactsData["taxYears"] = repoData().taxYears,
): FactsData {
  const doc = readJson("data/facts.json") as { facts: JsonObject[] } & JsonObject;
  for (const id of unknownIds) {
    const f = doc.facts.find((x) => x.id === id);
    if (f === undefined) throw new Error(`test setup: no fact ${id} in data/facts.json`);
    Object.assign(f, {
      value: "unknown",
      status: "unknown",
      label: "?",
      source: null,
      checked_on: null,
    });
  }
  const facts = parseFacts({ ...doc, _synthetic: true }, "synthetic/facts.json");
  if (!facts.ok) throw new Error(`test setup: facts do not parse: ${JSON.stringify(facts.error)}`);
  return { facts: facts.value, taxYears };
}

/** Parsed tables for `year` from text; fails the test when the parse fails. */
export function tablesOf(text: string, year: number = YEAR): WithholdingTables {
  return ok(parseWithholdingTables(text, year));
}

/** Rules for 2026 from data/, with tables parsed from `text` (null: no tables). */
export function rulesOf(text: string | null): WithholdingRules {
  return ok(withholdingRules(repoData(), YEAR, text === null ? null : tablesOf(text)));
}

/** The payer's month choices of the SPEC's example cards. */
export type CardChoices = {
  holidayPayMonth?: Month;
  halfTaxMonth?: 11 | 12;
  holidayPayRule?: HolidayPayRule;
};

/** A table card; month choices default to the SPEC's examples (6, 12, "holiday-pay-exempt"). */
export function tableCard(tableNumber: string, over: CardChoices = {}): WithholdingCard {
  return {
    method: "table",
    tableNumber,
    holidayPayMonth: over.holidayPayMonth ?? 6,
    halfTaxMonth: over.halfTaxMonth ?? 12,
    holidayPayRule: over.holidayPayRule ?? "holiday-pay-exempt",
  };
}

/** A percentage card from a percent string such as "30"; month choices as for tableCard. */
export function percentCard(percent: string, over: CardChoices = {}): WithholdingCard {
  return {
    method: "percent",
    percent: rate(percent),
    holidayPayMonth: over.holidayPayMonth ?? 6,
    halfTaxMonth: over.halfTaxMonth ?? 12,
    holidayPayRule: over.holidayPayRule ?? "holiday-pay-exempt",
  };
}

export function rate(percent: string): Rate {
  return ok(parsePercent(percent));
}

/** Money from øre. */
export const m = (n: number): Money => ore(n);

/** Round down to whole krone (a multiple of 100 øre), for non-negative øre. */
export function floorKrone(n: number): number {
  return Math.floor(n / 100) * 100;
}

/**
 * SPEC percentage rule: (gross rounded down to whole krone) × percent, rounded down to whole krone.
 * Exact in bigint; `percent` is a decimal string such as "33" or "12.5".
 */
export function percentAmount(grossOre: number, percent: string): number {
  const match = /^([0-9]+)(?:\.([0-9]+))?$/.exec(percent);
  if (match === null) throw new Error(`test oracle: not a plain percent string: ${percent}`);
  const frac = match[2] ?? "";
  const num = BigInt(`${match[1] ?? ""}${frac}`);
  const den = 100n * 10n ** BigInt(frac.length);
  const base = BigInt(floorKrone(grossOre));
  const exactOre = (base * num) / den; // floor, all values non-negative
  return Number((exactOre / 100n) * 100n);
}

const SORTED = (xs: string[]): string[] => [...new Set(xs)].sort();

/** The SPEC's Sources list (§ Sources) for a case, with `<year>` substituted, sorted and unique. */
export function expectedSources(
  method: "table" | "percent",
  monthRule: "ordinary" | "holiday-pay-month" | "half-tax-month" | null,
  year: number = YEAR,
): string[] {
  const s = [`data/tax/${String(year)}.json#status`, "tax.withholding.rounding"];
  if (method === "table") {
    s.push(
      "tax.withholding.text_table_format",
      "tax.withholding.periods",
      `tax.withholding.table_number_scheme.${String(year)}`,
      `tax.withholding.income_bands.${String(year)}`,
    );
  }
  if (monthRule === "holiday-pay-month") s.push("tax.withholding.holiday_pay_month_rule");
  if (monthRule === "half-tax-month") s.push("tax.withholding.half_tax_month_rule");
  if (method === "percent" && (monthRule === "holiday-pay-month" || monthRule === "half-tax-month"))
    s.push("tax.withholding.percent_card_month_rules");
  return SORTED(s);
}

/** The eight facts of § Rules resolution, with the year substituted. */
export function ruleFactIds(year: number = YEAR): string[] {
  return [
    "tax.withholding.text_table_format",
    "tax.withholding.periods",
    `tax.withholding.table_number_scheme.${String(year)}`,
    `tax.withholding.income_bands.${String(year)}`,
    "tax.withholding.rounding",
    "tax.withholding.holiday_pay_month_rule",
    "tax.withholding.half_tax_month_rule",
    "tax.withholding.percent_card_month_rules",
  ];
}

// ---- Synthetic tables for property tests ----

/** One generated series: table, period and its lines (basis strictly rising, amount never falling), in NOK. */
export type Series = {
  table: string;
  period: PayPeriod;
  lines: { basisNok: number; amountNok: number }[];
};

/** A synthetic series: 1–12 lines, basis steps 1–500 NOK, amount steps 0–80 NOK, first amount 0–50 NOK. */
export function seriesArb(table: string, period: PayPeriod): fc.Arbitrary<Series> {
  return fc
    .tuple(
      fc.integer({ min: 1, max: 500 }),
      fc.integer({ min: 0, max: 50 }),
      fc.array(fc.tuple(fc.integer({ min: 1, max: 500 }), fc.integer({ min: 0, max: 80 })), {
        maxLength: 11,
      }),
    )
    .map(([firstBasis, firstAmount, steps]) => {
      const lines = [{ basisNok: firstBasis, amountNok: firstAmount }];
      for (const [db, da] of steps) {
        const prev = lines[lines.length - 1] ?? { basisNok: 0, amountNok: 0 };
        lines.push({ basisNok: prev.basisNok + db, amountNok: prev.amountNok + da });
      }
      return { table, period, lines };
    });
}

/** A synthetic table text of two tables ("1111", "2222") with a few periods each, as series. */
export const tablesArb: fc.Arbitrary<Series[]> = fc
  .tuple(fc.subarray([...PERIODS], { minLength: 1 }), fc.subarray([...PERIODS], { minLength: 1 }))
  .chain(([p1, p2]) =>
    fc.tuple(...p1.map((p) => seriesArb("1111", p)), ...p2.map((p) => seriesArb("2222", p))),
  )
  .map((s) => [...s]);

/** All text lines of the series, in series order. */
export function linesOfSeries(series: readonly Series[]): string[] {
  return series.flatMap((s) =>
    s.lines.map((l) => line(s.table, s.period, l.basisNok, l.amountNok)),
  );
}
