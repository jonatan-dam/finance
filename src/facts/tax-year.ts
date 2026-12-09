// Tax-year files (SPEC.md § Tax-year files). Validation with zod, then a build pass that turns each
// leaf into a TaxValue with its path. `pending_changes` is copied as data and never applied.

import { basename } from "node:path";
import * as z from "zod";
import { kroner, type Money, parseMoney, parsePercent, type Rate } from "../core/index.js";
import { deepFreeze, fail, fixedMessage, fromZodIssues, readJson, renderPath } from "./issues.js";
import { isoDate, labelSchema, sourceSchema, UNKNOWN } from "./schema.js";
import type {
  FactsData,
  FactsIssue,
  FactsResult,
  Label,
  TaxValue,
  TaxValueError,
  TaxYear,
  TaxYearError,
} from "./types.js";

// ---- Leaf schemas, one per unit ----

const unknownValue = z.literal(UNKNOWN);

function leaf<U extends string, V extends z.ZodType>(unit: U, value: V) {
  // The rule "value unknown ⇔ label ?" is checked in checkRaw, so it is reported even when the leaf
  // has other problems (review round 1).
  return z.strictObject({
    value: z.union([unknownValue, value], { error: `value is not valid for unit ${unit}` }),
    unit: z.literal(unit, { error: `unit must be ${unit}` }),
    label: labelSchema,
    note: z.string({ error: "note must be a string" }).exactOptional(),
  });
}

const decimalString = (parse: (s: string) => { ok: boolean }, what: string) =>
  z.string({ error: `value must be a ${what} string` }).refine((s) => parse(s).ok, {
    error: `value must be a ${what} string`,
  });

/** Whole kroner as a JSON integer. */
const nok = leaf(
  "NOK",
  z
    .int({ error: "value must be whole kroner as an integer" })
    .min(0, { error: "value must not be negative" })
    .refine(fitsInOre, { error: "value is too large to hold in øre" }),
);

/** True when whole kroner n converts to a safe number of øre. */
function fitsInOre(n: number): boolean {
  try {
    kroner(n);
    return true;
  } catch {
    return false;
  }
}
const nokPerKm = leaf("NOK_per_km", decimalString(parseMoney, "decimal kroner"));
const percent = leaf("percent", decimalString(parsePercent, "decimal percent"));
const text = leaf("text", z.string({ error: "value must be a string" }));

const bracket = z.strictObject({ threshold: nok, rate: percent });

const taxYearSchema = z.strictObject({
  _comment: z.string({ error: "_comment must be a string" }).exactOptional(),
  _synthetic: z.literal(true, { error: "_synthetic must be true" }).exactOptional(),
  year: z.int({ error: "year must be an integer" }),
  status: z.enum(["adopted", "proposal"], { error: "status must be adopted or proposal" }),
  label: labelSchema,
  checked_on: isoDate,
  next_check: isoDate.nullable(),
  trigger: z.string({ error: "trigger must be a string" }).exactOptional(),
  sources: z.array(sourceSchema, { error: "sources must be a list" }),
  ordinary_income: z.strictObject({ rate: percent, rate_finnmark_nord_troms: percent }),
  personal_allowance: nok,
  standard_deduction_wages: z.strictObject({ rate: percent, max: nok }),
  national_insurance_wages: z.strictObject({
    rate: percent,
    floor: nok,
    cap_share_above_floor: percent,
  }),
  bracket_tax: z.array(bracket, { error: "bracket_tax must be a list" }).min(1, {
    error: "bracket_tax must not be empty",
  }),
  finnmark_deduction: nok,
  union_fees_max: nok,
  commuting: z.strictObject({ rate_per_km: nokPerKm, non_deductible_first: nok, max: nok }),
  ips_max: nok,
  bracket_tax_finnmark_note: text.exactOptional(),
  wealth_tax_primary_home: z
    .strictObject({
      valuation_share: percent,
      valuation_share_limit: nok,
      tax_free_net_wealth: nok,
      debt_deductible: text,
    })
    .exactOptional(),
  pending_changes: z
    .strictObject({
      label: labelSchema,
      source: sourceSchema,
      changes: z.array(
        z.strictObject({
          path: z.string({ error: "path must be a string" }),
          value: z
            .union([z.string(), z.number()], { error: "value must be a string or number" })
            .exactOptional(),
          unit: z.string({ error: "unit must be a string" }).exactOptional(),
          change: z.string({ error: "change must be a string" }).exactOptional(),
        }),
        { error: "changes must be a list" },
      ),
    })
    .exactOptional(),
});

type Leaf<V> = {
  readonly value: V | typeof UNKNOWN;
  readonly label: Label;
  readonly note?: string;
};

// ---- Rules over the raw input (always run, so every problem is reported; plan D1) ----

type Obj = Readonly<Record<string, unknown>>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);

const LABELS: ReadonlySet<string> = new Set(["V", "L", "U", "?"]);

/** `<year>.json` (plan D6). */
const FILE_NAME = /^([0-9]+)\.json$/;

function checkRaw(input: unknown, file: string): FactsIssue[] {
  const issues: FactsIssue[] = [];
  if (!isObj(input)) return issues;
  const add = (path: string, message: string) => {
    issues.push({ kind: "invalid-schema", file, path, message });
  };

  // Every leaf (an object with `value` and `label`): value "unknown" goes with label "?".
  // `sources` and `pending_changes` hold no leaves.
  const walk = (node: unknown, path: readonly PropertyKey[]): void => {
    if (Array.isArray(node)) {
      node.forEach((child: unknown, i) => {
        walk(child, [...path, i]);
      });
      return;
    }
    if (!isObj(node)) return;
    if ("value" in node && "label" in node) {
      const labelOk = typeof node.label === "string" && LABELS.has(node.label);
      if (labelOk && (node.value === UNKNOWN) !== (node.label === "?")) {
        add(renderPath([...path, "label"]), 'value "unknown" must go with label "?"');
      }
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      if (path.length === 0 && (key === "sources" || key === "pending_changes")) continue;
      walk(child, [...path, key]);
    }
  };
  walk(input, []);

  // Known bracket thresholds strictly increase.
  if (Array.isArray(input.bracket_tax)) {
    const brackets: unknown[] = input.bracket_tax;
    let prev: number | undefined;
    brackets.forEach((b, i) => {
      if (!isObj(b) || !isObj(b.threshold)) return;
      const v = b.threshold.value;
      if (typeof v !== "number" || !Number.isSafeInteger(v)) return;
      if (prev !== undefined && v <= prev) {
        add(
          renderPath(["bracket_tax", i, "threshold", "value"]),
          "bracket thresholds must strictly increase",
        );
      }
      prev = v;
    });
  }

  if (input.status === "proposal" && (input.next_check === null || !("next_check" in input))) {
    add("next_check", "a proposal needs next_check");
  }

  // The file name is <year>.json and matches `year`.
  const name = FILE_NAME.exec(basename(file));
  if (name === null) {
    add("", "file name must be <year>.json");
  } else if (typeof input.year === "number" && Number(name[1]) !== input.year) {
    add("year", "year does not match the file name");
  }
  return issues;
}

// ---- Build ----

function build<V, T>(l: Leaf<V>, path: readonly PropertyKey[], convert: (v: V) => T): TaxValue<T> {
  const p = renderPath(path);
  const note = l.note === undefined ? {} : { note: l.note };
  if (l.value === UNKNOWN) return { known: false, label: "?", path: p, ...note };
  return { known: true, value: convert(l.value), label: l.label, path: p, ...note };
}

function mustParse<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new TypeError("validated tax value does not parse");
  return r.value;
}

const toMoney = (n: number): Money => kroner(n);
const toRate = (s: string): Rate => mustParse(parsePercent(s));
const toMoneyPerKm = (s: string): Money => mustParse(parseMoney(s));
const toText = (s: string): string => s;

/**
 * The file each parsed TaxYear came from, for `facts:due` output. Kept outside TaxYear so its shape
 * stays as in the SPEC.
 */
const FILE_OF = new WeakMap<TaxYear, string>();

/** The file a TaxYear was parsed from. */
export function taxYearFile(year: TaxYear): string | undefined {
  return FILE_OF.get(year);
}

/** Validate an already-parsed tax-year document (pure). */
export function parseTaxYear(input: unknown, file: string): FactsResult<TaxYear> {
  const parsed = taxYearSchema.safeParse(input, { error: fixedMessage });
  const issues = [
    ...(parsed.success ? [] : fromZodIssues(parsed.error.issues, file)),
    ...checkRaw(input, file),
  ];
  if (!parsed.success || issues.length > 0) {
    return fail(
      issues.length > 0
        ? issues
        : [{ kind: "invalid-schema", file, path: "", message: "invalid tax-year file" }],
    );
  }
  const d = parsed.data;
  const year: TaxYear = {
    year: d.year,
    status: d.status,
    label: d.label,
    checked_on: d.checked_on,
    next_check: d.next_check,
    ...(d.trigger === undefined ? {} : { trigger: d.trigger }),
    sources: d.sources,
    ordinary_income: {
      rate: build(d.ordinary_income.rate, ["ordinary_income", "rate"], toRate),
      rate_finnmark_nord_troms: build(
        d.ordinary_income.rate_finnmark_nord_troms,
        ["ordinary_income", "rate_finnmark_nord_troms"],
        toRate,
      ),
    },
    personal_allowance: build(d.personal_allowance, ["personal_allowance"], toMoney),
    standard_deduction_wages: {
      rate: build(d.standard_deduction_wages.rate, ["standard_deduction_wages", "rate"], toRate),
      max: build(d.standard_deduction_wages.max, ["standard_deduction_wages", "max"], toMoney),
    },
    national_insurance_wages: {
      rate: build(d.national_insurance_wages.rate, ["national_insurance_wages", "rate"], toRate),
      floor: build(
        d.national_insurance_wages.floor,
        ["national_insurance_wages", "floor"],
        toMoney,
      ),
      cap_share_above_floor: build(
        d.national_insurance_wages.cap_share_above_floor,
        ["national_insurance_wages", "cap_share_above_floor"],
        toRate,
      ),
    },
    bracket_tax: d.bracket_tax.map((b, i) => ({
      threshold: build(b.threshold, ["bracket_tax", i, "threshold"], toMoney),
      rate: build(b.rate, ["bracket_tax", i, "rate"], toRate),
    })),
    finnmark_deduction: build(d.finnmark_deduction, ["finnmark_deduction"], toMoney),
    union_fees_max: build(d.union_fees_max, ["union_fees_max"], toMoney),
    commuting: {
      rate_per_km: build(d.commuting.rate_per_km, ["commuting", "rate_per_km"], toMoneyPerKm),
      non_deductible_first: build(
        d.commuting.non_deductible_first,
        ["commuting", "non_deductible_first"],
        toMoney,
      ),
      max: build(d.commuting.max, ["commuting", "max"], toMoney),
    },
    ips_max: build(d.ips_max, ["ips_max"], toMoney),
    ...(d.bracket_tax_finnmark_note === undefined
      ? {}
      : {
          bracket_tax_finnmark_note: build(
            d.bracket_tax_finnmark_note,
            ["bracket_tax_finnmark_note"],
            toText,
          ),
        }),
    ...(d.wealth_tax_primary_home === undefined
      ? {}
      : {
          wealth_tax_primary_home: {
            valuation_share: build(
              d.wealth_tax_primary_home.valuation_share,
              ["wealth_tax_primary_home", "valuation_share"],
              toRate,
            ),
            valuation_share_limit: build(
              d.wealth_tax_primary_home.valuation_share_limit,
              ["wealth_tax_primary_home", "valuation_share_limit"],
              toMoney,
            ),
            tax_free_net_wealth: build(
              d.wealth_tax_primary_home.tax_free_net_wealth,
              ["wealth_tax_primary_home", "tax_free_net_wealth"],
              toMoney,
            ),
            debt_deductible: build(
              d.wealth_tax_primary_home.debt_deductible,
              ["wealth_tax_primary_home", "debt_deductible"],
              toText,
            ),
          },
        }),
    // Copied as data; never applied to the values above.
    ...(d.pending_changes === undefined ? {} : { pending_changes: d.pending_changes }),
  };
  FILE_OF.set(year, file);
  return { ok: true, value: deepFreeze(year) };
}

/** Read and validate one tax-year file; the file name must be `<year>.json` matching `year`. */
export function loadTaxYear(path: string): FactsResult<TaxYear> {
  const json = readJson(path);
  return json.ok ? parseTaxYear(json.value, path) : json;
}

/** The loaded tax year, or `missing-year`. */
export function taxYear(data: FactsData, year: number): FactsResult<TaxYear, TaxYearError> {
  const found = data.taxYears.get(year);
  return found === undefined
    ? { ok: false, error: { kind: "missing-year", year } }
    : { ok: true, value: found };
}

/** The value of a known leaf, or `unknown-value` with its path. */
export function known<T>(v: TaxValue<T>): FactsResult<T, TaxValueError> {
  return v.known
    ? { ok: true, value: v.value }
    : { ok: false, error: { kind: "unknown-value", path: v.path } };
}
