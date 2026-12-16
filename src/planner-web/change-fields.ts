// The change forms: fields per kind, reading them, targets and new ids (SPEC § Routes, Change fields).

import { isNegative, type Money, type Rate, rateSign, ZERO } from "../core/index.js";
import type { Change, Plan } from "../planner/index.js";
import { parseMoneyInput, parsePercentInput } from "./format.js";
import { type FieldError, isCardPercent, isLabel, isPositiveInteger } from "./rules.js";

export type ChangeKind = Change["kind"];
type ChangeOf<K extends ChangeKind> = Extract<Change, { kind: K }>;
/** The text of a posted field; "" when it was not sent. */
export type FieldText = (name: string) => string;

type Choice = { readonly value: string; readonly text: string };
type FieldSpec = {
  readonly name: string;
  readonly caption: string;
  /** The values to choose between in this plan; a text field has none. */
  readonly choices?: (plan: Plan) => readonly Choice[];
};

// ---- Targets ----

/** The `set-borrower` target that always means a new borrower. */
const NEW_BORROWER = "new";

const labelled = (items: readonly { readonly id: string; readonly label: string }[]) =>
  items.map(({ id, label }): Choice => ({ value: id, text: `${label} (${id})` }));
const borrowers = (plan: Plan) => plan.borrowers.map(({ id }): Choice => ({ value: id, text: id }));
const fixed = (values: readonly string[]) => () =>
  values.map((v): Choice => ({ value: v, text: v }));

const DEBT: FieldSpec = { name: "target", caption: "Debt", choices: (p) => labelled(p.debts) };
const INCOME: FieldSpec = {
  name: "target",
  caption: "Income",
  choices: (p) => labelled(p.incomes),
};
const FIXED_COST: FieldSpec = {
  name: "target",
  caption: "Fixed cost",
  choices: (p) => labelled(p.fixedCosts),
};
const BORROWER: FieldSpec = { name: "target", caption: "Borrower", choices: borrowers };
/** An existing borrower whose id is `new` cannot be chosen, because `new` means a new one. */
const ANY_BORROWER: FieldSpec = {
  ...BORROWER,
  choices: (p) => [
    ...borrowers(p).filter(({ value }) => value !== NEW_BORROWER),
    { value: NEW_BORROWER, text: "A new borrower" },
  ],
};

// ---- Fields per kind ----

const LABEL: FieldSpec = { name: "label", caption: "Label" };
const RATE: FieldSpec = { name: "rate", caption: "Yearly rate (%)" };
const MONTHLY: FieldSpec = { name: "monthly", caption: "Amount a month (kr)" };

export const CHANGE_FORMS: Readonly<
  Record<ChangeKind, { readonly title: string; readonly fields: readonly FieldSpec[] }>
> = {
  "add-loan": {
    title: "Add a loan",
    fields: [
      LABEL,
      { name: "principal", caption: "Loan amount (kr)" },
      RATE,
      { name: "amortisation", caption: "Repayment", choices: fixed(["annuity", "serial"]) },
      { name: "term_months", caption: "Number of months" },
      { name: "fee", caption: "Cost of each payment (kr)" },
      { name: "property_value", caption: "Value of the home (kr), empty if not a home loan" },
      { name: "other_secured_debt", caption: "Other debt on the same home (kr), empty for none" },
    ],
  },
  "set-rate": { title: "Change the rate of a debt", fields: [DEBT, RATE] },
  "remove-debt": { title: "Remove a debt", fields: [DEBT] },
  "add-income": {
    title: "Add an income",
    fields: [
      LABEL,
      { name: "gross_monthly", caption: "Pay a month before tax (kr)" },
      { name: "card_method", caption: "Tax card", choices: fixed(["table", "percent"]) },
      { name: "table_number", caption: "Table number, for a table card" },
      { name: "card_percent", caption: "Tax (%), for a percent card" },
    ],
  },
  "remove-income": { title: "Remove an income", fields: [INCOME] },
  "add-fixed-cost": { title: "Add a fixed cost", fields: [LABEL, MONTHLY] },
  "set-fixed-cost": { title: "Change a fixed cost", fields: [FIXED_COST, MONTHLY] },
  "remove-fixed-cost": { title: "Remove a fixed cost", fields: [FIXED_COST] },
  "set-borrower": {
    title: "Add or change a borrower",
    fields: [
      ANY_BORROWER,
      { name: "gross_yearly", caption: "Pay a year before tax (kr)" },
      { name: "other_debt", caption: "Debt that is not in the plan (kr)" },
    ],
  },
  "remove-borrower": { title: "Remove a borrower", fields: [BORROWER] },
};
export const CHANGE_KINDS = Object.keys(CHANGE_FORMS) as readonly ChangeKind[];

export function isChangeKind(kind: string): kind is ChangeKind {
  return Object.hasOwn(CHANGE_FORMS, kind);
}

// ---- Reading fields ----

const DIGITS = /^\d+$/;

/** A posted integer of at least 1 in decimal digits, such as a revision; else undefined. */
export function readPositiveInteger(text: string): number | undefined {
  const value = DIGITS.test(text) ? Number(text) : undefined;
  return isPositiveInteger(value) ? value : undefined;
}

/** Reads typed fields. A bad one gives undefined and an error that never has the typed text. */
export class FieldReader {
  readonly #text: FieldText;
  readonly errors: FieldError[] = [];

  constructor(text: FieldText) {
    this.#text = text;
  }

  /** Passes `value` on; undefined means that the field broke `rule`. */
  #checked<T>(field: string, value: T | undefined, rule: string): T | undefined {
    if (value === undefined) this.errors.push({ field, rule });
    return value;
  }

  isEmpty(field: string): boolean {
    return this.#text(field).trim() === "";
  }

  /** A name or label, trimmed. */
  label(field: string): string | undefined {
    const value = this.#text(field).trim();
    return this.#checked(
      field,
      isLabel(value) ? value : undefined,
      "must have 1 to 100 characters",
    );
  }

  money(field: string): Money | undefined {
    const result = parseMoneyInput(this.#text(field));
    const value = result.ok && !isNegative(result.value) ? result.value : undefined;
    const rule = "must be an amount in kroner, 0 or more, with at most two decimals";
    return this.#checked(field, value, rule);
  }

  rate(field: string): Rate | undefined {
    const result = parsePercentInput(this.#text(field));
    const value = result.ok && rateSign(result.value) >= 0 ? result.value : undefined;
    return this.#checked(field, value, "must be a number, 0 or more, without a percent sign");
  }

  cardPercent(field: string): Rate | undefined {
    const result = parsePercentInput(this.#text(field));
    const value = result.ok && isCardPercent(result.value) ? result.value : undefined;
    return this.#checked(field, value, "must be a number from 0 to 100");
  }

  months(field: string): number | undefined {
    const value = readPositiveInteger(this.#text(field).trim());
    return this.#checked(field, value, "must be a whole number, 1 or more");
  }

  notEmpty(field: string): string | undefined {
    const value = this.#text(field).trim();
    return this.#checked(field, value === "" ? undefined : value, "must not be empty");
  }

  oneOf<T extends string>(field: string, values: readonly T[]): T | undefined {
    const text = this.#text(field);
    const value = values.find((v) => v === text);
    return this.#checked(field, value, "must be one of the choices");
  }
}

/** The value, when no field of it was refused. */
function complete<T extends object>(
  parts: {
    readonly [K in keyof T]: T[K] | undefined;
  },
): T | undefined {
  return Object.values(parts).includes(undefined) ? undefined : (parts as T);
}

// ---- A change from its fields ----

/** `<prefix>-<k>` with the smallest k ≥ 1 that no item of the baseline and no change has. */
function newId(
  prefix: string,
  items: readonly { readonly id: string }[],
  changes: readonly Change[],
): string {
  const used = new Set([...items, ...changes.filter((c) => "id" in c)].map(({ id }) => id));
  let k = 1;
  while (used.has(`${prefix}-${String(k)}`)) k += 1;
  return `${prefix}-${String(k)}`;
}

function readCard(read: FieldReader): ChangeOf<"add-income">["card"] | undefined {
  const method = read.oneOf("card_method", ["table", "percent"]);
  if (method === undefined) return undefined;
  if (method === "table") {
    const tableNumber = read.notEmpty("table_number");
    return tableNumber === undefined ? undefined : { method, tableNumber };
  }
  const percent = read.cardPercent("card_percent");
  return percent === undefined ? undefined : { method, percent };
}

/**
 * The posted change, or undefined when `read` has errors. `plan` is the plan after the current changes,
 * which has the targets; `baseline` and `changes` decide the id of an added item.
 */
export function readChange(
  kind: ChangeKind,
  read: FieldReader,
  plan: Plan,
  baseline: Plan,
  changes: readonly Change[],
): Change | undefined {
  const target = (): string | undefined => {
    const spec = CHANGE_FORMS[kind].fields.find(({ name }) => name === "target");
    return read.oneOf("target", spec?.choices?.(plan).map(({ value }) => value) ?? []);
  };
  switch (kind) {
    case "add-loan":
      return complete<ChangeOf<typeof kind>>({
        kind,
        id: newId("new-loan", baseline.debts, changes),
        label: read.label("label"),
        principal: read.money("principal"),
        annualRate: read.rate("rate"),
        amortisation: read.oneOf("amortisation", ["annuity", "serial"]),
        termMonths: read.months("term_months"),
        feePerPayment: read.money("fee"),
        propertyValue: read.isEmpty("property_value") ? null : read.money("property_value"),
        otherSecuredDebt: read.isEmpty("other_secured_debt")
          ? ZERO
          : read.money("other_secured_debt"),
      });
    case "set-rate":
      return complete<ChangeOf<typeof kind>>({
        kind,
        debtId: target(),
        annualRate: read.rate("rate"),
      });
    case "remove-debt":
      return complete<ChangeOf<typeof kind>>({ kind, debtId: target() });
    case "add-income":
      return complete<ChangeOf<typeof kind>>({
        kind,
        id: newId("new-income", baseline.incomes, changes),
        label: read.label("label"),
        grossMonthly: read.money("gross_monthly"),
        card: readCard(read),
      });
    case "remove-income":
      return complete<ChangeOf<typeof kind>>({ kind, incomeId: target() });
    case "add-fixed-cost":
      return complete<ChangeOf<typeof kind>>({
        kind,
        id: newId("new-cost", baseline.fixedCosts, changes),
        label: read.label("label"),
        monthly: read.money("monthly"),
      });
    case "set-fixed-cost":
      return complete<ChangeOf<typeof kind>>({
        kind,
        fixedCostId: target(),
        monthly: read.money("monthly"),
      });
    case "remove-fixed-cost":
      return complete<ChangeOf<typeof kind>>({ kind, fixedCostId: target() });
    case "set-borrower": {
      const chosen = target();
      return complete<ChangeOf<typeof kind>>({
        kind,
        id: chosen === NEW_BORROWER ? newId("new-borrower", baseline.borrowers, changes) : chosen,
        grossYearlyIncome: read.money("gross_yearly"),
        otherDebt: read.money("other_debt"),
      });
    }
    case "remove-borrower":
      return complete<ChangeOf<typeof kind>>({ kind, borrowerId: target() });
  }
}
