// The version-1 baseline document (SPEC § Baseline document; plan D5). Every issue is reported.
// Messages are fixed strings: a value from the input never appears in one. The readers follow the same
// pattern as the planner's scenario document, which is internal to src/planner.

import { type Money, type MoneyResult, ore, parsePercent, type Rate, ZERO } from "../core/index.js";
import type {
  Borrower,
  Category,
  Debt,
  DebtTerm,
  FixedCost,
  Income,
  IncomeCard,
  Plan,
} from "../planner/index.js";
import { fail, isCardPercent, isId, isLabel, isPositiveInteger, ok } from "./rules.js";
import type { BaselineIssue } from "./types.js";

const VERSION = 1;

type JsonObject = Readonly<Record<string, unknown>>;

/** Reads one value; on a problem it adds the issues and gives undefined. */
type Reader<T> = (value: unknown, path: string, issues: BaselineIssue[]) => T | undefined;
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
const anyText = text("must be text", () => true);

const amount: Reader<Money> = reader("must be a whole number of øre, not negative", (v) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? ore(v) : undefined,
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
const amortisation: Reader<Debt["amortisation"]> = reader("must be annuity or serial", (v) =>
  v === "annuity" || v === "serial" ? v : undefined,
);
const version = reader("must be the supported version", (v) => (v === VERSION ? v : undefined));
const synthetic = reader("must be true when present", (v) => (v === true ? v : undefined));

// ---- Readers of lists and objects ----

const isObject = (v: unknown): v is JsonObject =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const object: Reader<JsonObject> = reader("must be an object", (v) =>
  isObject(v) ? v : undefined,
);

/** A list of what `read` accepts. Bad items are left out; their issues refuse the document. */
const listOf =
  <T>(read: Reader<T>): Reader<readonly T[]> =>
  (value, path, issues) => {
    if (!Array.isArray(value)) {
      issues.push({ path, message: "must be a list" });
      return undefined;
    }
    const items: T[] = [];
    for (const [i, item] of (value as readonly unknown[]).entries()) {
      const result = read(item, `${path}[${String(i)}]`, issues);
      if (result !== undefined) items.push(result);
    }
    return items;
  };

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

// ---- The plan ----

const card = taggedBy(
  "method",
  new Map<string, Reader<IncomeCard>>([
    [
      "table",
      mapped(objectOf({ method: anyText, table_number: anyText }), (v) => ({
        method: "table",
        tableNumber: v.table_number,
      })),
    ],
    [
      "percent",
      mapped(objectOf({ method: anyText, percent: cardPercent }), (v) => ({
        method: "percent",
        percent: v.percent,
      })),
    ],
  ]),
);

const incomeFields = objectWith(
  { id, label },
  { net_monthly_ore: amount, gross_monthly_ore: amount, card },
);

/** The keys of an income: exactly `net_monthly_ore`, or exactly `gross_monthly_ore` with `card`. */
function isNetOrGross(source: JsonObject): boolean {
  const net = Object.hasOwn(source, "net_monthly_ore");
  const gross = Object.hasOwn(source, "gross_monthly_ore");
  return net !== gross && gross === Object.hasOwn(source, "card");
}

const income: Reader<Income> = (value, path, issues) => {
  if (isObject(value) && !isNetOrGross(value))
    issues.push({
      path,
      message: "net-or-gross: needs net_monthly_ore, or gross_monthly_ore with card, not both",
    });
  const v = incomeFields(value, path, issues);
  if (v === undefined) return undefined;
  const { net_monthly_ore: net, gross_monthly_ore: gross, card: withheldBy } = v;
  const base = { id: v.id, label: v.label };
  if (net !== undefined) return { ...base, amount: { kind: "net", monthly: net } };
  if (gross === undefined || withheldBy === undefined) return undefined;
  return { ...base, amount: { kind: "gross", monthly: gross, card: withheldBy } };
};

const term = taggedBy(
  "kind",
  new Map<string, Reader<DebtTerm>>([
    [
      "months",
      mapped(objectOf({ kind: anyText, months }), (v) => ({ kind: "months", months: v.months })),
    ],
    [
      "payment",
      mapped(objectOf({ kind: anyText, payment_ore: amount }), (v) => ({
        kind: "payment",
        payment: v.payment_ore,
      })),
    ],
  ]),
);

const debt: Reader<Debt> = mapped(
  objectWith(
    { id, label, balance_ore: amount, rate, amortisation, term, fee_per_payment_ore: amount },
    { credit_limit_ore: amount },
  ),
  (v) => ({
    id: v.id,
    label: v.label,
    balance: v.balance_ore,
    annualRate: v.rate,
    amortisation: v.amortisation,
    term: v.term,
    feePerPayment: v.fee_per_payment_ore,
    creditLimit: v.credit_limit_ore ?? null,
    propertyValue: null,
    otherSecuredDebt: ZERO,
  }),
);

const fixedCost: Reader<FixedCost> = mapped(objectOf({ id, label, monthly_ore: amount }), (v) => ({
  id: v.id,
  label: v.label,
  monthly: v.monthly_ore,
}));

const category: Reader<Category> = mapped(
  objectOf({ id, label, past_monthly_ore: listOf(amount) }),
  (v) => ({ id: v.id, label: v.label, pastMonthly: v.past_monthly_ore }),
);

const borrower: Reader<Borrower> = mapped(
  objectOf({ id, gross_yearly_ore: amount, other_debt_ore: amount }),
  (v) => ({ id: v.id, grossYearlyIncome: v.gross_yearly_ore, otherDebt: v.other_debt_ore }),
);

const baseline: Reader<Plan> = mapped(
  objectWith(
    {
      version,
      incomes: listOf(income),
      debts: listOf(debt),
      fixed_costs: listOf(fixedCost),
      categories: listOf(category),
      borrowers: listOf(borrower),
    },
    { _synthetic: synthetic },
  ),
  (v) => ({
    incomes: v.incomes,
    debts: v.debts,
    fixedCosts: v.fixed_costs,
    categories: v.categories,
    borrowers: v.borrowers,
  }),
);

/** Validates a version-1 baseline document into a plan; reports every issue; messages never contain input values. */
export function parseBaseline(input: unknown): MoneyResult<Plan, readonly BaselineIssue[]> {
  const issues: BaselineIssue[] = [];
  const plan = baseline(input, "", issues);
  return plan === undefined || issues.length > 0 ? fail(issues) : ok(plan);
}
