// The version-1 scenario document (SPEC § Scenario document; plan D6, D7). Every issue is reported.
// Messages are fixed strings: a value from the input never appears in one.

import {
  type Money,
  type MoneyResult,
  ore,
  parsePercent,
  type Rate,
  rateToPercentString,
} from "../core/index.js";
import type { Amortisation } from "../loans/index.js";
import { fail, isCardPercent, isId, isLabel, isPositiveInteger, ok } from "./rules.js";
import type { BudgetEdits, Change, IncomeCard, Scenario, ScenarioIssue } from "./types.js";

const VERSION = 1;

type JsonObject = Readonly<Record<string, unknown>>;

/** Reads one value; on a problem it adds the issues and gives undefined. */
type Reader<T> = (value: unknown, path: string, issues: ScenarioIssue[]) => T | undefined;
type Shape = Readonly<Record<string, Reader<unknown>>>;
type ValueOf<R> = R extends Reader<infer T> ? T : never;
type Values<S extends Shape> = { readonly [K in keyof S]: ValueOf<S[K]> };

// ---- Paths ----

/** A key shown as-is in a path; any other key may hold pasted data or control characters. */
const SAFE_KEY = /^[A-Za-z0-9_.-]{1,64}$/;
const UNSAFE_KEY = "<unprintable key>";

function join(path: string, key: string): string {
  const name = SAFE_KEY.test(key) ? key : UNSAFE_KEY;
  return path === "" ? name : `${path}.${name}`;
}

// ---- Readers of single values ----

/** A reader from a conversion that gives undefined for a value it does not accept. */
function reader<T>(message: string, convert: (value: unknown) => T | undefined): Reader<T> {
  return (value, path, issues) => {
    const result = convert(value);
    if (result === undefined) issues.push({ path, message });
    return result;
  };
}

/** A reader of text that passes `accept`. */
const text = (message: string, accept: (value: string) => boolean): Reader<string> =>
  reader(message, (v) => (typeof v === "string" && accept(v) ? v : undefined));

const id = text("must be an id: lower-case letters, digits and hyphens", isId);
const label = text("must be text that is not empty and not too long", isLabel);
const tableNumber = text("must be text", () => true);

const toAmount = (value: unknown): Money | undefined =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? ore(value) : undefined;
const amount: Reader<Money> = reader("must be a whole number of øre, not negative", toAmount);
const amountOrNull: Reader<Money | null> = reader(
  "must be a whole number of øre, not negative, or null",
  (v) => (v === null ? null : toAmount(v)),
);

const toRate = (value: unknown): Rate | undefined => {
  const parsed = typeof value === "string" ? parsePercent(value) : undefined;
  return parsed?.ok === true ? parsed.value : undefined;
};
const rate: Reader<Rate> = reader("must be a percent as a decimal string", toRate);
const cardPercent: Reader<Rate> = reader(
  "must be a percent from 0 to 100, as a decimal string",
  (v) => {
    const percent = toRate(v);
    return percent !== undefined && isCardPercent(percent) ? percent : undefined;
  },
);
const months: Reader<number> = reader("must be a whole number of months, at least one", (v) =>
  isPositiveInteger(v) ? v : undefined,
);
const amortisation: Reader<Amortisation> = reader("must be annuity or serial", (v) =>
  v === "annuity" || v === "serial" ? v : undefined,
);
const version = reader("must be the supported version", (v) => (v === VERSION ? v : undefined));
const synthetic = reader("must be true when present", (v) => (v === true ? v : undefined));

// ---- Readers of objects ----

/** The value as an object, or an issue. */
const object: Reader<JsonObject> = reader("must be an object", (v) =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as JsonObject) : undefined,
);

/** An object with exactly the keys of `required`, and optionally those of `optional`. */
function objectWith<R extends Shape, O extends Shape>(
  required: R,
  optional: O,
): Reader<Values<R> & Partial<Values<O>>> {
  const readers = new Map<string, Reader<unknown>>([
    ...Object.entries(required),
    ...Object.entries(optional),
  ]);
  return (value, path, issues) => {
    const source = object(value, path, issues);
    if (source === undefined) return undefined;
    const before = issues.length;
    const values: Record<string, unknown> = {};
    for (const [key, read] of readers) {
      if (Object.hasOwn(source, key)) values[key] = read(source[key], join(path, key), issues);
      else if (Object.hasOwn(required, key))
        issues.push({ path: join(path, key), message: "missing key" });
    }
    for (const key of Object.keys(source))
      if (!readers.has(key)) issues.push({ path: join(path, key), message: "unknown key" });
    // Without a new issue every required key was read, and each value has its reader's type.
    return issues.length === before ? (values as Values<R> & Partial<Values<O>>) : undefined;
  };
}

/** An object with exactly the keys of `required`. */
const objectOf = <R extends Shape>(required: R): Reader<Values<R>> => objectWith(required, {});

/** `read` followed by a conversion of a valid value. */
function mapped<A, B>(read: Reader<A>, convert: (value: A) => B): Reader<B> {
  return (value, path, issues) => {
    const result = read(value, path, issues);
    return result === undefined ? undefined : convert(result);
  };
}

/** An object whose `tag` key selects its reader. A bad tag gives one issue and skips the other keys. */
function taggedBy<T>(tag: string, variants: ReadonlyMap<unknown, Reader<T>>): Reader<T> {
  return (value, path, issues) => {
    const source = object(value, path, issues);
    if (source === undefined) return undefined;
    const tagPath = join(path, tag);
    if (!Object.hasOwn(source, tag)) {
      issues.push({ path: tagPath, message: "missing key" });
      return undefined;
    }
    const read = variants.get(source[tag]);
    if (read === undefined) {
      issues.push({ path: tagPath, message: `unknown ${tag}` });
      return undefined;
    }
    return read(value, path, issues);
  };
}

/** The tag itself, already checked by `taggedBy`. */
const tag = reader("must be text", (v) => (typeof v === "string" ? v : undefined));

const card: Reader<IncomeCard> = taggedBy<IncomeCard>(
  "method",
  new Map<string, Reader<IncomeCard>>([
    [
      "table",
      mapped(objectOf({ method: tag, table_number: tableNumber }), (v) => ({
        method: "table",
        tableNumber: v.table_number,
      })),
    ],
    [
      "percent",
      mapped(objectOf({ method: tag, percent: cardPercent }), (v) => ({
        method: "percent",
        percent: v.percent,
      })),
    ],
  ]),
);

/** One reader per change kind; the Record type makes a forgotten kind a type error. */
const CHANGES: { readonly [K in Change["kind"]]: Reader<Change> } = {
  "add-loan": mapped(
    objectOf({
      kind: tag,
      id,
      label,
      principal_ore: amount,
      rate,
      amortisation,
      term_months: months,
      fee_per_payment_ore: amount,
      property_value_ore: amountOrNull,
      other_secured_debt_ore: amount,
    }),
    (v) => ({
      kind: "add-loan",
      id: v.id,
      label: v.label,
      principal: v.principal_ore,
      annualRate: v.rate,
      amortisation: v.amortisation,
      termMonths: v.term_months,
      feePerPayment: v.fee_per_payment_ore,
      propertyValue: v.property_value_ore,
      otherSecuredDebt: v.other_secured_debt_ore,
    }),
  ),
  "set-rate": mapped(objectOf({ kind: tag, debt_id: id, rate }), (v) => ({
    kind: "set-rate",
    debtId: v.debt_id,
    annualRate: v.rate,
  })),
  "remove-debt": mapped(objectOf({ kind: tag, debt_id: id }), (v) => ({
    kind: "remove-debt",
    debtId: v.debt_id,
  })),
  "add-income": mapped(
    objectOf({ kind: tag, id, label, gross_monthly_ore: amount, card }),
    (v) => ({
      kind: "add-income",
      id: v.id,
      label: v.label,
      grossMonthly: v.gross_monthly_ore,
      card: v.card,
    }),
  ),
  "remove-income": mapped(objectOf({ kind: tag, income_id: id }), (v) => ({
    kind: "remove-income",
    incomeId: v.income_id,
  })),
  "add-fixed-cost": mapped(objectOf({ kind: tag, id, label, monthly_ore: amount }), (v) => ({
    kind: "add-fixed-cost",
    id: v.id,
    label: v.label,
    monthly: v.monthly_ore,
  })),
  "set-fixed-cost": mapped(
    objectOf({ kind: tag, fixed_cost_id: id, monthly_ore: amount }),
    (v) => ({
      kind: "set-fixed-cost",
      fixedCostId: v.fixed_cost_id,
      monthly: v.monthly_ore,
    }),
  ),
  "remove-fixed-cost": mapped(objectOf({ kind: tag, fixed_cost_id: id }), (v) => ({
    kind: "remove-fixed-cost",
    fixedCostId: v.fixed_cost_id,
  })),
  "set-borrower": mapped(
    objectOf({ kind: tag, id, gross_yearly_ore: amount, other_debt_ore: amount }),
    (v) => ({
      kind: "set-borrower",
      id: v.id,
      grossYearlyIncome: v.gross_yearly_ore,
      otherDebt: v.other_debt_ore,
    }),
  ),
  "remove-borrower": mapped(objectOf({ kind: tag, borrower_id: id }), (v) => ({
    kind: "remove-borrower",
    borrowerId: v.borrower_id,
  })),
};
const change: Reader<Change> = taggedBy("kind", new Map(Object.entries(CHANGES)));

const changes: Reader<readonly Change[]> = (value, path, issues) => {
  if (!Array.isArray(value)) {
    issues.push({ path, message: "must be a list" });
    return undefined;
  }
  return value.flatMap((item: unknown, i) => change(item, `${path}[${String(i)}]`, issues) ?? []);
};

/** Edited amounts by category id. A bad id gives one issue and its amount is skipped. */
const categoryEdits: Reader<Readonly<Record<string, Money>>> = (value, path, issues) => {
  const source = object(value, path, issues);
  if (source === undefined) return undefined;
  const amounts: Record<string, Money> = {};
  for (const [key, item] of Object.entries(source)) {
    const at = join(path, key);
    if (id(key, at, issues) === undefined) continue;
    const edited = amount(item, at, issues);
    if (edited !== undefined) amounts[key] = edited;
  }
  return amounts;
};

const edits: Reader<BudgetEdits> = mapped(
  objectWith({}, { savings_ore: amount, categories: categoryEdits }),
  (v) => ({
    ...(v.savings_ore === undefined ? {} : { savings: v.savings_ore }),
    ...(v.categories === undefined ? {} : { categories: v.categories }),
  }),
);

const scenario: Reader<Scenario> = mapped(
  objectWith({ version, id, name: label, changes, edits }, { _synthetic: synthetic }),
  (v) => ({ id: v.id, name: v.name, changes: v.changes, edits: v.edits }),
);

/** Validates a version-1 scenario document (parsed JSON); every issue is reported, never just the first. */
export function parseScenario(input: unknown): MoneyResult<Scenario, readonly ScenarioIssue[]> {
  const issues: ScenarioIssue[] = [];
  const value = scenario(input, "", issues);
  return value === undefined ? fail(issues) : ok(value);
}

// ---- Serialising ----

function cardDocument(c: IncomeCard): JsonObject {
  return c.method === "table"
    ? { method: c.method, table_number: c.tableNumber }
    : { method: c.method, percent: rateToPercentString(c.percent) };
}

function changeDocument(c: Change): JsonObject {
  const { kind } = c;
  switch (c.kind) {
    case "add-loan":
      return {
        kind,
        id: c.id,
        label: c.label,
        principal_ore: c.principal,
        rate: rateToPercentString(c.annualRate),
        amortisation: c.amortisation,
        term_months: c.termMonths,
        fee_per_payment_ore: c.feePerPayment,
        property_value_ore: c.propertyValue,
        other_secured_debt_ore: c.otherSecuredDebt,
      };
    case "set-rate":
      return { kind, debt_id: c.debtId, rate: rateToPercentString(c.annualRate) };
    case "remove-debt":
      return { kind, debt_id: c.debtId };
    case "add-income":
      return {
        kind,
        id: c.id,
        label: c.label,
        gross_monthly_ore: c.grossMonthly,
        card: cardDocument(c.card),
      };
    case "remove-income":
      return { kind, income_id: c.incomeId };
    case "add-fixed-cost":
      return { kind, id: c.id, label: c.label, monthly_ore: c.monthly };
    case "set-fixed-cost":
      return { kind, fixed_cost_id: c.fixedCostId, monthly_ore: c.monthly };
    case "remove-fixed-cost":
      return { kind, fixed_cost_id: c.fixedCostId };
    case "set-borrower":
      return {
        kind,
        id: c.id,
        gross_yearly_ore: c.grossYearlyIncome,
        other_debt_ore: c.otherDebt,
      };
    case "remove-borrower":
      return { kind, borrower_id: c.borrowerId };
  }
}

/** The version-1 JSON value of a scenario; `parseScenario(serialiseScenario(s))` gives `s` back. */
export function serialiseScenario(s: Scenario): unknown {
  return {
    version: VERSION,
    id: s.id,
    name: s.name,
    changes: s.changes.map(changeDocument),
    edits: {
      ...(s.edits.savings === undefined ? {} : { savings_ore: s.edits.savings }),
      ...(s.edits.categories === undefined ? {} : { categories: { ...s.edits.categories } }),
    },
  };
}
