// `buildBaseline` (SPEC.md § Baseline from stored data, T130, built in T170): checks the input, and puts the items by
// hand and those from the records together. Pure: no clock and no store. No message holds a value of the input.
import type { InstanceConfig, PlannerBaselineConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import type { Category, Debt, FixedCost, Income } from "../planner/index.js";
import {
  addUp,
  averageAmount,
  baselineRest,
  isInRange,
  type ItemSums,
  itemSums,
  monthlyAmounts,
  recordTotals,
  restAmounts,
} from "./amounts.js";
import {
  bookedRecords,
  type BookedRecord,
  countedAccountIds,
  countedMonths,
  isValidDay,
} from "./months.js";
import { placeRecords, type Rule, type RuleList, rulesInOrder } from "./places.js";
import type {
  AbsentItem,
  BaselineBuildError,
  BaselineInput,
  BaselineItem,
  BaselineList,
  BaselineRest,
  LoanDebts,
  Month,
  StoredBaseline,
} from "./types.js";

/** The category of the spending that no rule takes. No rule and no category by hand can have this id. */
const UNSORTED: Rule = {
  list: "categories",
  id: "unsorted",
  label: "Spending without a rule",
  match: [],
  monthly: "each-month",
  leavesOutSpecial: false,
};

// ---- Wrong use ----

/** What the config says, from the sections that this function needs. */
type Settings = {
  readonly baseline: PlannerBaselineConfig;
  readonly wantedMonths: number;
  readonly transferMatchDays: number;
};

function settingsOf({ planner_baseline, planner, reconcile }: InstanceConfig): Settings {
  if (planner_baseline === undefined || planner === undefined || reconcile === undefined)
    throw new TypeError("config: a section that the baseline needs is absent");
  return {
    baseline: planner_baseline,
    wantedMonths: planner.past_spending_months,
    transferMatchDays: reconcile.transfer_match_days,
  };
}

function sameTexts(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((text, index) => text === b[index]);
}

/** True when each loan is in exactly one of the lists, and both are in the order of `loanIds`. */
function holdsEachLoanOnce(loanIds: readonly string[], { debts, absent }: LoanDebts): boolean {
  const withDebt = debts.map(({ debt }) => debt.id);
  const without = absent.map(({ loanId }) => loanId);
  const hasDebt = (id: string) => withDebt.includes(id);
  const expected = {
    withDebt: loanIds.filter((id) => hasDebt(id)),
    without: loanIds.filter((id) => !hasDebt(id)),
  };
  return sameTexts(withDebt, expected.withDebt) && sameTexts(without, expected.without);
}

function checkedSettings({ config, accounts, debts, today }: BaselineInput): Settings {
  if (!isValidDay(today)) throw new TypeError("today: not a valid calendar day");
  const settings = settingsOf(config);
  const given = accounts.map(({ accountId }) => accountId);
  const configured = config.accounts.map(({ id }) => id);
  if (!sameTexts(given, configured))
    throw new TypeError("accounts: not exactly the configured accounts, in config order");
  const loanIds = config.loans.map(({ id }) => id);
  if (!holdsEachLoanOnce(loanIds, debts))
    throw new TypeError("debts: not each configured loan in exactly one list, in config order");
  return settings;
}

// ---- What the records give ----

type FromRecords = {
  /** By rule, `UNSORTED` included; null for an income that has special months only. */
  readonly items: ReadonlyMap<Rule, ItemSums | null>;
  readonly rest: BaselineRest;
};

type Counted = {
  readonly booked: readonly BookedRecord[];
  readonly countedAccounts: ReadonlySet<string>;
  readonly months: readonly Month[];
  readonly historyMonths: number;
  readonly rules: readonly Rule[];
  readonly transferMatchDays: number;
};

/** The loans whose payments are in no item: those with a debt, from the loans or by hand, and those paid off. */
function settledLoanIds({ debts, manual }: BaselineInput): ReadonlySet<string> {
  return new Set([
    ...debts.debts.map(({ debt }) => debt.id),
    ...manual.debts.map(({ id }) => id),
    ...debts.absent.filter(({ reason }) => reason === "paid-off").map(({ loanId }) => loanId),
  ]);
}

/** Null when a sum that the result shows is outside the safe-integer range. */
function fromRecords(input: BaselineInput, counted: Counted): FromRecords | null {
  const { booked, countedAccounts, months, historyMonths, rules, transferMatchDays } = counted;
  const { loans, tax } = input.config;
  const settledLoans = settledLoanIds(input);
  const placed = placeRecords({
    booked,
    countedAccounts,
    months,
    rules,
    loans,
    settledLoans,
    transferMatchDays,
  });
  const { byRule, unsorted, rest } = addUp(placed, months, rules);

  const special = [tax.holiday_pay_month, tax.half_tax_month];
  const items = new Map<Rule, ItemSums | null>();
  for (const [rule, totals] of byRule)
    items.set(rule, itemSums(rule, totals, special, historyMonths));
  const unsortedSums = itemSums(UNSORTED, unsorted, special, historyMonths);
  // The notes say how a rule did, and this category has none.
  items.set(UNSORTED, unsortedSums === null ? null : { ...unsortedSums, notes: [] });

  // An amount of the plan is an average or one of these totals, so it is in range when they are.
  const totals = [...items.values()].flatMap((item) => item?.stored ?? []);
  const shown = [...totals.map(({ total }) => total), ...restAmounts(rest)];
  return shown.every(isInRange) ? { items, rest: baselineRest(rest) } : null;
}

// ---- Putting the parts together ----

/** One list of the plan, with where each item comes from and what is not in it. */
type Part<T> = {
  readonly plan: readonly T[];
  readonly items: readonly BaselineItem[];
  readonly absent: readonly AbsentItem[];
};

function manualItem(list: BaselineList, id: string, sums: ItemSums | null): BaselineItem {
  const stored = sums === null ? null : recordTotals(sums);
  return { list, id, origin: { kind: "manual", stored }, notes: [] };
}

/** The items by hand, then those of the rules that no item by hand replaces. `sums` is null without counted months. */
function rulePart<T extends { readonly id: string }>(
  list: RuleList,
  manual: readonly T[],
  rules: readonly Rule[],
  sums: FromRecords["items"] | null,
  make: (rule: Rule, sums: ItemSums) => T,
): Part<T> {
  const ofList = rules.filter((rule) => rule.list === list);
  const sumsOf = (rule: Rule | undefined): ItemSums | null =>
    rule === undefined ? null : (sums?.get(rule) ?? null);

  const byHand = new Set(manual.map(({ id }) => id));
  const plan: T[] = [...manual];
  const items = manual.map(({ id }) =>
    manualItem(list, id, sumsOf(ofList.find((rule) => rule.id === id))),
  );
  const absent: AbsentItem[] = [];
  for (const rule of ofList) {
    const { id, monthly } = rule;
    if (byHand.has(id)) continue;
    const own = sumsOf(rule);
    if (own === null) {
      absent.push({ list, id, reason: sums === null ? "no-months" : "only-special-months" });
      continue;
    }
    plan.push(make(rule, own));
    const origin = { kind: "records", stored: recordTotals(own), monthly } as const;
    items.push({ list, id, origin, notes: own.notes });
  }
  return { plan, items, absent };
}

function incomeOf({ id, label }: Rule, sums: ItemSums): Income {
  return { id, label, amount: { kind: "net", monthly: averageAmount(sums, "down") } };
}

function fixedCostOf({ id, label }: Rule, sums: ItemSums): FixedCost {
  return { id, label, monthly: averageAmount(sums, "up") };
}

function categoryOf({ id, label }: Rule, sums: ItemSums): Category {
  return { id, label, pastMonthly: monthlyAmounts(sums) };
}

/** The debts by hand, then those of the loans that no debt by hand replaces. */
function debtPart({ manual, debts }: BaselineInput): Part<Debt> {
  const byHand = new Set(manual.debts.map(({ id }) => id));
  const stored = debts.debts.filter(({ debt }) => !byHand.has(debt.id));
  const absent = debts.absent.filter(({ loanId }) => !byHand.has(loanId));
  return {
    plan: [...manual.debts, ...stored.map(({ debt }) => debt)],
    items: [
      ...manual.debts.map(({ id }) => manualItem("debts", id, null)),
      ...stored.map(({ debt, balanceDay, rate }): BaselineItem => {
        const origin = { kind: "loan", balanceDay, rate } as const;
        return { list: "debts", id: debt.id, origin, notes: [] };
      }),
    ],
    absent: absent.map(({ loanId, reason }) => ({ list: "debts", id: loanId, reason })),
  };
}

// ---- The whole ----

/** Builds the baseline from the stored records, the debts and what was entered by hand. Pure. */
export function buildBaseline(
  input: BaselineInput,
): MoneyResult<StoredBaseline, BaselineBuildError> {
  const { baseline, wantedMonths, transferMatchDays } = checkedSettings(input);
  const { config, accounts, manual, today } = input;
  if (manual.categories.some(({ id }) => id === UNSORTED.id))
    return { ok: false, error: { kind: "reserved-id" } };

  const booked = bookedRecords(accounts);
  const countedAccounts = countedAccountIds(config);
  const months = countedMonths(accounts, booked, countedAccounts, {
    from: baseline.from,
    wanted: wantedMonths,
    today,
  });
  let rules = rulesInOrder(baseline);
  let categoriesByHand = manual.categories;
  let historyMonths: number | null = null;
  let records: FromRecords | null = null;
  if (months.kind === "counted") {
    const empty = manual.categories.find(({ pastMonthly }) => pastMonthly.length === 0);
    if (empty !== undefined)
      return { ok: false, error: { kind: "manual-history-empty", id: empty.id } };
    const history = Math.min(
      months.months.length,
      ...manual.categories.map(({ pastMonthly }) => pastMonthly.length),
    );
    records = fromRecords(input, {
      booked,
      countedAccounts,
      months: months.months,
      historyMonths: history,
      rules,
      transferMatchDays,
    });
    if (records === null) return { ok: false, error: { kind: "amount-out-of-range" } };
    // The one change to an item by hand: the planner needs the same number of months for every category.
    categoriesByHand = manual.categories.map((category) => ({
      ...category,
      pastMonthly: category.pastMonthly.slice(-history),
    }));
    historyMonths = history;
    rules = [...rules, UNSORTED];
  }

  const sums = records?.items ?? null;
  const incomes = rulePart("incomes", manual.incomes, rules, sums, incomeOf);
  const debts = debtPart(input);
  const fixedCosts = rulePart("fixedCosts", manual.fixedCosts, rules, sums, fixedCostOf);
  const categories = rulePart("categories", categoriesByHand, rules, sums, categoryOf);
  return {
    ok: true,
    value: {
      plan: {
        incomes: incomes.plan,
        debts: debts.plan,
        fixedCosts: fixedCosts.plan,
        categories: categories.plan,
        borrowers: manual.borrowers,
      },
      months,
      items: [
        ...incomes.items,
        ...debts.items,
        ...fixedCosts.items,
        ...categories.items,
        ...manual.borrowers.map(({ id }) => manualItem("borrowers", id, null)),
      ],
      absent: [...debts.absent, ...incomes.absent, ...fixedCosts.absent, ...categories.absent],
      historyMonths,
      rest: records?.rest ?? null,
    },
  };
}
