// Shared helpers for the tests of src/planner-baseline (T170): builders for a config, stored records, debts
// and entries by hand, and the whole of example E2 of its SPEC (§ Synthetic examples). Test code only. Every
// value is invented.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import {
  type CategoryRuleConfig,
  type FixedCostRuleConfig,
  type IncomeRuleConfig,
  type InstanceConfig,
  type LoanConfig,
  type LoanDetection,
  parseConfig,
  type RecordMatcherConfig,
} from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate, Money } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type { IngestRecord } from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/planner-baseline
import {
  type AbsentItem,
  type BaselineBuildError,
  type BaselineInput,
  type BaselineItem,
  type BaselineList,
  buildBaseline,
  type LoanDebt,
  type LoanDebts,
  type NoDebtReason,
  type RecordTotals,
  type StoredBaseline,
} from "../../src/planner-baseline/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/planner
import type { Category, Debt, FixedCost, Income, Plan } from "../../src/planner/index.js";
import { validConfig, valueOf } from "./config.js";
import { type Json, setAt } from "./json.js";
import { m, pct } from "./loans.js";
import { deepFreeze, errorOf, unwrap } from "./planner.js";

export { m, pct };

// ---- The months of most tests: February, March and April 2026 ----

export const TODAY = "2026-05-10";
export const IMPORTED = "2026-05-09";
export const MONTHS = ["2026-02", "2026-03", "2026-04"] as const;

/** On budget. */
export const A1 = "acc-001";
/** On budget in `configOf`; example E2 has it off budget. */
export const A2 = "acc-002";
/** Never on budget. */
export const OFF = "acc-off";

export const LOAN_ACCOUNT = "SYNTHETIC-PAYEE-ACCOUNT";

// ---- Config ----

/** Everything that the tests change in the config. */
export type ConfigOver = {
  readonly from?: IsoDate;
  readonly wanted?: number;
  readonly transferDays?: number;
  readonly incomes?: readonly IncomeRuleConfig[];
  readonly fixedCosts?: readonly FixedCostRuleConfig[];
  readonly categories?: readonly CategoryRuleConfig[];
  readonly loans?: readonly LoanConfig[];
  /** Ids of the accounts and whether they are on budget. */
  readonly accounts?: readonly (readonly [id: string, onBudget: boolean])[];
  readonly holidayPayMonth?: number;
  readonly halfTaxMonth?: 11 | 12;
};

const parsed = (config: Json): InstanceConfig =>
  valueOf(parseConfig(config, "/synthetic/instance.json"));

/** fixtures/config/valid.json as the config module returns it: the sections that these tests do not change. */
const BASE = parsed(validConfig());

const accountsOf = (accounts: NonNullable<ConfigOver["accounts"]>): InstanceConfig["accounts"] =>
  accounts.map(([id, onBudget]) => ({
    id,
    bank: "bank-a",
    nickname: `account ${id}`,
    kind: "checking",
    on_budget: onBudget,
  }));

/** The defaults: two accounts on budget and one off, no loans, no rules, 3 months from 2026-01-01, transfers within 3 days. */
export function configOf(over: ConfigOver = {}): InstanceConfig {
  return {
    ...BASE,
    accounts: accountsOf(
      over.accounts ?? [
        [A1, true],
        [A2, true],
        [OFF, false],
      ],
    ),
    loans: over.loans ?? [],
    tax: {
      ...BASE.tax,
      holiday_pay_month: over.holidayPayMonth ?? 6,
      half_tax_month: over.halfTaxMonth ?? 12,
    },
    planner: {
      savings: { kind: "percent", percent: pct("10") },
      past_spending_months: over.wanted ?? 3,
    },
    reconcile: { transfer_match_days: over.transferDays ?? 3 },
    planner_baseline: {
      from: over.from ?? "2026-01-01",
      incomes: over.incomes ?? [],
      fixed_costs: over.fixedCosts ?? [],
      categories: over.categories ?? [],
    },
  };
}

type Match = RecordMatcherConfig | readonly RecordMatcherConfig[];
const matchers = (match: Match): readonly RecordMatcherConfig[] =>
  Array.isArray(match) ? (match as readonly RecordMatcherConfig[]) : [match as RecordMatcherConfig];

export const incomeRule = (
  id: string,
  match: Match,
  over: Partial<IncomeRuleConfig> = {},
): IncomeRuleConfig => ({
  id,
  label: `label ${id}`,
  match: matchers(match),
  monthly: "average",
  special_months: "leave-out",
  ...over,
});

export const costRule = (
  id: string,
  match: Match,
  over: Partial<FixedCostRuleConfig> = {},
): FixedCostRuleConfig => ({
  id,
  label: `label ${id}`,
  match: matchers(match),
  monthly: "average",
  ...over,
});

export const categoryRule = (id: string, match: Match): CategoryRuleConfig => ({
  id,
  label: `label ${id}`,
  match: matchers(match),
});

/** A matcher on the name of the other party. */
export const named = (name: string): RecordMatcherConfig => ({ party_name_contains: name });

/** An annuity loan paid from `acc-001`, recognised by `detection`. */
export const loanOf = (
  id: string,
  detection: Omit<LoanDetection, "from_account">,
  from = A1,
): LoanConfig => ({
  id,
  nickname: `nickname ${id}`,
  kind: "other",
  amortisation: "annuity",
  rate: { source: "config", value: pct("6") },
  monthly_payment_ore: m(250_000),
  fees_per_payment_ore: m(0),
  payment_day: 15,
  interest_rounding: "half-away-from-zero",
  max_schedule_rows: 1200,
  detection: { from_account: from, ...detection },
  balance_entry: "monthly_manual",
  after_extra_payment: "keep-term",
  after_payment_holiday: "extend",
  extra_payments: [],
  payment_holidays: [],
  balance_tolerance_ore: m(0),
  own_interest_percent: null,
});

// ---- Records ----

/** The other party of a record, and what differs from an ordinary booked record of `acc-001`. */
export type RecordOver = {
  readonly name?: string | null;
  readonly account?: string | null;
  readonly accountId?: string;
  readonly id?: string;
  readonly status?: IngestRecord["status"];
  readonly description?: string;
  readonly fields?: IngestRecord["fields"];
};

export type TestRecord = Omit<IngestRecord, "id"> & { readonly id?: string };

/** The fields of the other party: the creditor of money out, the debtor of money in. */
function partyFields(amount: number, over: RecordOver): IngestRecord["fields"] {
  const party = { account: over.account ?? null, name: over.name ?? null };
  const own = { account: null, name: null };
  const [creditor, debtor] = amount < 0 ? [party, own] : [own, party];
  return {
    creditor_account: creditor.account,
    creditor_name: creditor.name,
    debtor_account: debtor.account,
    debtor_name: debtor.name,
  };
}

/** A record of `amount` øre booked on `day`; negative is money out. */
export function rec(day: IsoDate, amount: number, over: RecordOver = {}): TestRecord {
  return {
    ...(over.id === undefined ? {} : { id: over.id }),
    accountId: over.accountId ?? A1,
    status: over.status ?? "booked",
    pendingKey: null,
    bookedKey: null,
    stableId: null,
    amount: m(amount),
    bookingDate: day,
    transactionDate: day,
    description: over.description ?? "SYNTHETIC RECORD",
    fields: over.fields ?? partyFields(amount, over),
    rawRef: "synthetic-raw",
    lastSeen: "synthetic-seen",
    staleFlagged: false,
  };
}

/** A record before the counted months, so that January is the month of the first record. */
export const FIRST = rec("2026-01-05", -7, { id: "first", description: "SYNTHETIC FIRST" });

// ---- Debts and entries by hand ----

export const debtOf = (id: string, over: Partial<Debt> = {}): Debt => ({
  id,
  label: `nickname ${id}`,
  balance: m(12_000_000),
  annualRate: pct("6"),
  amortisation: "annuity",
  term: { kind: "payment", payment: m(250_000) },
  feePerPayment: m(0),
  creditLimit: null,
  propertyValue: null,
  otherSecuredDebt: m(0),
  ...over,
});

export const loanDebt = (id: string, over: Partial<LoanDebt> = {}): LoanDebt => ({
  debt: debtOf(id),
  balanceDay: "2026-04-30",
  rate: { source: "config", annualRate: pct("6") },
  ...over,
});

/** The debts of `loans`: a reason for the ids in `absent`, a debt for the others. */
export const debtsOf = (
  loans: readonly LoanConfig[],
  absent: Readonly<Record<string, NoDebtReason>> = {},
): LoanDebts => ({
  debts: loans.filter(({ id }) => absent[id] === undefined).map(({ id }) => loanDebt(id)),
  absent: loans.flatMap(({ id }) => {
    const reason = absent[id];
    return reason === undefined ? [] : [{ loanId: id, reason }];
  }),
});

export const manualOf = (over: Partial<Plan> = {}): Plan => ({
  incomes: [],
  debts: [],
  fixedCosts: [],
  categories: [],
  borrowers: [],
  ...over,
});

export const manualIncome = (id: string, monthly: number): Income => ({
  id,
  label: `by hand ${id}`,
  amount: { kind: "net", monthly: m(monthly) },
});
export const manualCost = (id: string, monthly: number): FixedCost => ({
  id,
  label: `by hand ${id}`,
  monthly: m(monthly),
});
export const manualCategory = (id: string, months: readonly number[]): Category => ({
  id,
  label: `by hand ${id}`,
  pastMonthly: months.map(m),
});

// ---- Input ----

export type InputOver = {
  readonly records?: readonly TestRecord[];
  /** The imported day of every account, or of each account by id (2026-05-09 for the others). */
  readonly importedTo?: IsoDate | null | Readonly<Record<string, IsoDate | null>>;
  readonly absent?: Readonly<Record<string, NoDebtReason>>;
  readonly manual?: Partial<Plan>;
  readonly today?: IsoDate;
};

/** The input with exactly these records. A record without an id gets one from its place in the list. */
export function inputOf(config: InstanceConfig, over: InputOver = {}): BaselineInput {
  const { importedTo = IMPORTED } = over;
  const records = (over.records ?? []).map((r, i) => ({ ...r, id: r.id ?? `r-${String(i)}` }));
  return {
    config,
    accounts: config.accounts.map(({ id }) => ({
      accountId: id,
      importedTo:
        importedTo === null || typeof importedTo === "string"
          ? importedTo
          : (importedTo[id] ?? (id in importedTo ? null : IMPORTED)),
      records: records.filter(({ accountId }) => accountId === id),
    })),
    debts: debtsOf(config.loans, over.absent),
    manual: manualOf(over.manual),
    today: over.today ?? TODAY,
  };
}

/** `buildBaseline` on frozen arguments, so a change of an argument throws. */
export const tryBuild = (input: BaselineInput) => buildBaseline(deepFreeze(input));

export const build = (input: BaselineInput): StoredBaseline => unwrap(tryBuild(input));

export const buildError = (input: BaselineInput): BaselineBuildError => errorOf(tryBuild(input));

/** The baseline of `records` in February to April, with a first record in January. */
export const baselineOf = (
  config: ConfigOver,
  records: readonly TestRecord[],
  over: Omit<InputOver, "records"> = {},
): StoredBaseline => build(inputOf(configOf(config), { ...over, records: [FIRST, ...records] }));

// ---- Reading results ----

export function itemOf(result: StoredBaseline, list: BaselineList, id: string): BaselineItem {
  const [only, ...others] = result.items.filter((i) => i.list === list && i.id === id);
  if (only === undefined || others.length > 0)
    throw new Error(`expected one item ${id} in ${list}, found ${String(others.length)} more`);
  return only;
}

/** `origin.stored` of an item; fails when it has none. */
export function storedOf(result: StoredBaseline, list: BaselineList, id: string): RecordTotals {
  const { origin } = itemOf(result, list, id);
  if (origin.kind === "loan" || origin.stored === null) throw new Error(`${id} has no totals`);
  return origin.stored;
}

/** The monthly amount of an income or a fixed cost in the plan. */
export function amountOf(
  result: StoredBaseline,
  list: "incomes" | "fixedCosts",
  id: string,
): Money {
  const found =
    list === "incomes"
      ? result.plan.incomes.find((i) => i.id === id)?.amount.monthly
      : result.plan.fixedCosts.find((i) => i.id === id)?.monthly;
  if (found === undefined) throw new Error(`no ${id} in ${list} of the plan`);
  return found;
}

/** The past months of a category in the plan. */
export function spentOn(result: StoredBaseline, id: string): readonly Money[] {
  const found = result.plan.categories.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no category ${id} in the plan`);
  return found.pastMonthly;
}

/** `rest`; fails when it is null. */
export function restOf(result: StoredBaseline): NonNullable<StoredBaseline["rest"]> {
  if (result.rest === null) throw new Error("rest is null");
  return result.rest;
}

export const absentIds = (absent: readonly AbsentItem[]): string[] =>
  absent.map(({ list, id, reason }) => `${list} ${id} ${reason}`);

// ---- Example E2 ----

const EMPLOYER = { name: "EXAMPLE EMPLOYER" };
const RENT = { account: "SYNTHETIC-RENT-ACCOUNT" };
const GROCER = { name: "EXAMPLE GROCER" };
const LENDER = { account: LOAN_ACCOUNT };

/** The day of the pay in April. */
export const PAY_DAY = "2026-04-20";

/** The records of E2: the table row by row, after the first record of `acc-001`. */
export const E2_RECORDS: readonly TestRecord[] = [
  rec("2026-01-05", -12_300, { name: "EXAMPLE SHOP" }),
  rec("2026-02-20", 3_000_000, EMPLOYER),
  rec("2026-03-20", 3_000_000, EMPLOYER),
  rec(PAY_DAY, 3_100_000, EMPLOYER),
  rec("2026-02-01", -1_000_000, RENT),
  rec("2026-03-01", -1_000_000, RENT),
  rec("2026-03-31", -1_000_000, RENT),
  rec("2026-02-11", -400_000, GROCER),
  rec("2026-03-11", -500_000, GROCER),
  rec("2026-03-13", 50_000, GROCER),
  rec("2026-04-11", -450_000, GROCER),
  rec("2026-04-12", -70_000, { name: "EXAMPLE SHOP" }),
  rec("2026-02-15", -250_000, LENDER),
  rec("2026-03-15", -250_000, LENDER),
  rec("2026-04-15", -250_000, LENDER),
  rec("2026-03-10", -200_000, { description: "SYNTHETIC SAVING" }),
  rec("2026-03-12", 200_000, { accountId: A2, description: "SYNTHETIC SAVING" }),
  rec("2026-04-25", 30_000, { name: "EXAMPLE PERSON" }),
];

/** Changes by path (from the root of the config), applied before the config is parsed. */
export type ConfigEdits = Readonly<Record<string, Json>>;

/** The config of E2, parsed by the config module: every option that E2 does not name has its default. */
export function configE2(edits: ConfigEdits = {}): InstanceConfig {
  const config = validConfig();
  const values: ConfigEdits = {
    accounts: [
      { id: A1, bank: "bank-a", nickname: "everyday", kind: "checking", on_budget: true },
      { id: A2, bank: "bank-a", nickname: "savings", kind: "savings", on_budget: false },
    ],
    loans: [
      {
        id: "loan-001",
        nickname: "example loan",
        kind: "other",
        amortisation: "annuity",
        rate: { source: "config", value: "6" },
        monthly_payment_ore: 250_000,
        payment_day: 15,
        detection: { from_account: A1, payee_account: LOAN_ACCOUNT },
        balance_entry: "monthly_manual",
      },
    ],
    "tax.holiday_pay_month": 6,
    "tax.half_tax_month": 12,
    "planner.past_spending_months": 3,
    reconcile: { transfer_match_days: 3 },
    planner_baseline: {
      from: "2026-01-01",
      incomes: [
        { id: "inc-pay", label: "pay", match: [{ party_name_contains: "EXAMPLE EMPLOYER" }] },
      ],
      fixed_costs: [
        { id: "fc-rent", label: "rent", match: [{ party_account: "SYNTHETIC-RENT-ACCOUNT" }] },
      ],
      categories: [
        { id: "cat-food", label: "food", match: [{ party_name_contains: "EXAMPLE GROCER" }] },
      ],
    },
    ...edits,
  };
  for (const [path, value] of Object.entries(values)) setAt(config, path, value);
  return parsed(config);
}

/** The debt of E2 and the borrower and fixed cost entered by hand. */
export const E2_DEBT = loanDebt("loan-001", {
  debt: debtOf("loan-001", { label: "example loan" }),
});
export const E2_CLUB: FixedCost = { id: "fc-club", label: "club", monthly: m(20_000) };
export const E2_BORROWER = {
  id: "b1",
  grossYearlyIncome: m(60_000_000),
  otherDebt: m(0),
} as const;

export type ChangeE2 = {
  readonly config?: ConfigEdits;
  readonly more?: readonly TestRecord[];
  /** The reason for which `loan-001` is absent; absent itself when the loan has its debt. */
  readonly loanAbsent?: NoDebtReason;
  readonly manual?: Partial<Plan>;
};

/** The input of E2 with the changes of one row of E3. */
export function inputE2(change: ChangeE2 = {}): BaselineInput {
  const input = inputOf(configE2(change.config), {
    records: [...E2_RECORDS, ...(change.more ?? [])],
    manual: { fixedCosts: [E2_CLUB], borrowers: [E2_BORROWER], ...change.manual },
  });
  const debts: LoanDebts =
    change.loanAbsent === undefined
      ? { debts: [E2_DEBT], absent: [] }
      : { debts: [], absent: [{ loanId: "loan-001", reason: change.loanAbsent }] };
  return { ...input, debts };
}
