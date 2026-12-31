// Generated inputs for the property tests of src/planner-baseline (T170), and a reference for the place of each
// record (SPEC § Which item a record belongs to). A rule in these worlds fits a record when the description holds the
// rule's tag, so the reference needs no comparison of texts; the loans and the transfers come from the public API of
// src/loans and src/reconcile, as the SPEC says. It is a test oracle, not the implementation. Test code only; every
// value is invented.
import * as fc from "fast-check";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type { IngestRecord } from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import { findLoanPayments } from "../../src/loans/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/planner
import type { Plan } from "../../src/planner/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/planner-baseline
import type {
  BaselineInput,
  LoanDebts,
  NoDebtReason,
  StoredBaseline,
} from "../../src/planner-baseline/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/reconcile
import { matchTransfers } from "../../src/reconcile/index.js";
import {
  A1,
  A2,
  categoryRule,
  type ConfigOver,
  configOf,
  costRule,
  debtOf,
  incomeRule,
  inputOf,
  loanDebt,
  loanOf,
  m,
  manualCategory,
  manualCost,
  manualIncome,
  manualOf,
  OFF,
  pct,
  rec,
  type TestRecord,
} from "./stored-baseline.js";

// ---- Rules and loans ----

/** The id of a rule is also the tag that its records have in their description. */
const INCOME_IDS = ["inc-1", "inc-2"] as const;
const COST_IDS = ["fc-1", "fc-2"] as const;
const CATEGORY_IDS = ["cat-1", "cat-2"] as const;
const TAGS = [...INCOME_IDS, ...COST_IDS, ...CATEGORY_IDS];

/** Two loans that an account number finds, and one that also needs a KID, so a record without it is unclear. */
const LOANS = [
  loanOf("loan-a", { payee_account: "SYNTHETIC-A" }),
  loanOf("loan-b", { payee_account: "SYNTHETIC-B" }),
  loanOf("loan-u", { payee_account: "SYNTHETIC-U", kid: "SYNTHETICKID" }),
];

const tag = (id: string) => ({ description_contains: id });
const monthlyArb = fc.constantFrom("average" as const, "newest" as const);
const specialArb = fc.constantFrom("leave-out" as const, "count" as const);

type Rules = Required<Pick<ConfigOver, "incomes" | "fixedCosts" | "categories">>;

const rulesArb: fc.Arbitrary<Rules> = fc.record({
  incomes: fc
    .tuple(fc.shuffledSubarray([...INCOME_IDS]), monthlyArb, specialArb)
    .map(([ids, monthly, special_months]) =>
      ids.map((id) => incomeRule(id, tag(id), { monthly, special_months })),
    ),
  fixedCosts: fc
    .tuple(fc.shuffledSubarray([...COST_IDS]), monthlyArb)
    .map(([ids, monthly]) => ids.map((id) => costRule(id, tag(id), { monthly }))),
  categories: fc
    .shuffledSubarray([...CATEGORY_IDS])
    .map((ids) => ids.map((id) => categoryRule(id, tag(id)))),
});

/** The rules of the invariant "Each record once": `average` everywhere and special months that count. */
const everyMonth = (rules: Rules): Rules => ({
  incomes: rules.incomes.map((r) => ({ ...r, monthly: "average", special_months: "count" })),
  fixedCosts: rules.fixedCosts.map((r) => ({ ...r, monthly: "average" })),
  categories: rules.categories,
});

// ---- Records ----

/** From December 2025 to 9 May 2026, the greatest imported day. */
const DAYS: readonly string[] = [
  ...["2025-12-31", "2026-01-01", "2026-01-15", "2026-01-31", "2026-02-01", "2026-02-14"],
  ...["2026-02-28", "2026-03-01", "2026-03-15", "2026-03-31", "2026-04-01", "2026-04-15"],
  ...["2026-04-29", "2026-04-30", "2026-05-01", "2026-05-09"],
];

/** Few sizes, so that opposite amounts meet, and some of any size that keeps every sum safe. */
const amountArb = fc
  .tuple(
    fc.oneof(
      { weight: 1, arbitrary: fc.constantFrom(100, 200) },
      { weight: 1, arbitrary: fc.integer({ min: 0, max: 1_000_000_000_000 }) },
    ),
    fc.boolean(),
  )
  .map(([size, out]) => (out ? 0 - size : size));

const recordArb: fc.Arbitrary<TestRecord> = fc
  .record({
    day: fc.constantFrom(...DAYS),
    amount: amountArb,
    accountId: fc.constantFrom(A1, A1, A2, OFF),
    account: fc.oneof(
      { weight: 3, arbitrary: fc.constant(null) },
      { weight: 1, arbitrary: fc.constantFrom("SYNTHETIC-A", "SYNTHETIC-B", "SYNTHETIC-U") },
    ),
    status: fc.constantFrom(
      ...(["booked", "booked", "booked", "booked", "pending", "vanished"] as const),
    ),
    texts: fc.oneof(
      { weight: 3, arbitrary: fc.subarray([...TAGS, "SYNTHETICKID"], { maxLength: 3 }) },
      { weight: 2, arbitrary: fc.constantFrom(...TAGS, "inc-1").map((id) => [id]) },
    ),
  })
  .map(({ day, amount, texts, ...over }) =>
    rec(day, amount, { ...over, description: `SYNTHETIC ${texts.join(" ")}` }),
  );

// ---- Debts and entries by hand ----

const REASONS: readonly NoDebtReason[] = [
  ...(["no-balance", "paid-off", "no-rate", "term-ended", "no-schedule"] as const),
];

const debtsArb: fc.Arbitrary<LoanDebts> = fc
  .tuple(
    ...LOANS.map(({ id }) =>
      fc.record({
        id: fc.constant(id),
        reason: fc.option(fc.constantFrom(...REASONS), { freq: 2 }),
        label: fc.constantFrom("V" as const, "L" as const, "U" as const, null),
        balanceDay: fc.constantFrom("2026-01-31", "2026-04-30"),
      }),
    ),
  )
  .map((loans) => ({
    debts: loans
      .filter(({ reason }) => reason === null)
      .map(({ id, label, balanceDay }) =>
        loanDebt(id, {
          balanceDay,
          rate:
            label === null
              ? { source: "config", annualRate: pct("6") }
              : { source: "fact", annualRate: pct("6"), factId: "example.rate", label },
        }),
      ),
    absent: loans.flatMap(({ id, reason }) => (reason === null ? [] : [{ loanId: id, reason }])),
  }));

const smallArb = fc.integer({ min: 0, max: 1_000_000 });
const historyArb = fc.array(smallArb, { minLength: 1, maxLength: 8 });

/** Entries by hand: some with the id of a rule or a loan, some with an id of their own. */
const manualArb: fc.Arbitrary<Plan> = fc
  .record({
    incomes: fc.uniqueArray(fc.constantFrom("inc-1", "inc-2", "inc-own", "fc-1")),
    debts: fc.uniqueArray(fc.constantFrom("loan-a", "loan-u", "debt-own")),
    fixedCosts: fc.uniqueArray(fc.constantFrom("fc-1", "fc-2", "fc-own", "cat-1")),
    categories: fc.uniqueArray(
      fc.record({ id: fc.constantFrom("cat-1", "cat-2", "cat-own", "inc-1"), months: historyArb }),
      { selector: ({ id }) => id, maxLength: 2 },
    ),
    borrower: fc.boolean(),
    amount: smallArb,
  })
  .map((x) =>
    manualOf({
      incomes: x.incomes.map((id) => manualIncome(id, x.amount)),
      debts: x.debts.map((id) => debtOf(id)),
      fixedCosts: x.fixedCosts.map((id) => manualCost(id, x.amount)),
      categories: x.categories.map(({ id, months }) => manualCategory(id, months)),
      borrowers: x.borrower ? [{ id: "b1", grossYearlyIncome: m(x.amount), otherDebt: m(0) }] : [],
    }),
  );

// ---- Worlds ----

export type WorldOptions = {
  /** `average` for every rule and `count` for every income. */
  readonly everyMonth?: boolean;
  /** Nothing entered by hand. */
  readonly nothingByHand?: boolean;
  /** Counted accounts hold only money out. */
  readonly onlyMoneyOut?: boolean;
};

/** An input that `buildBaseline` accepts; every sum in it is inside the safe range. */
export const worldArb = (options: WorldOptions = {}): fc.Arbitrary<BaselineInput> =>
  fc
    .record({
      rules: rulesArb,
      from: fc.constantFrom("2025-12-01", "2026-01-01", "2026-01-02", "2026-03-15"),
      wanted: fc.constantFrom(1, 1, 2, 3, 6, 24),
      transferDays: fc.constantFrom(0, 1, 3, 31),
      holidayPayMonth: fc.constantFrom(1, 3, 4, 4, 6),
      records: fc.array(recordArb, { maxLength: 100, size: "max" }),
      importedTo: fc.record({
        [A1]: fc.constantFrom("2026-05-09", "2026-05-01", "2026-04-30"),
        [A2]: fc.oneof(
          { weight: 8, arbitrary: fc.constant("2026-05-09") },
          { weight: 1, arbitrary: fc.constantFrom("2026-03-01", null) },
        ),
        [OFF]: fc.constantFrom("2026-05-09", null),
      }),
      debts: debtsArb,
      manual: options.nothingByHand === true ? fc.constant(manualOf()) : manualArb,
    })
    .map(({ rules, records, importedTo, debts, manual, ...config }) => {
      const used = options.everyMonth === true ? everyMonth(rules) : rules;
      const rows =
        options.onlyMoneyOut === true
          ? records.map((r) =>
              r.accountId !== OFF && r.amount > 0 ? { ...r, amount: m(0 - r.amount) } : r,
            )
          : records;
      const input = inputOf(configOf({ ...config, ...used, loans: LOANS }), {
        records: rows,
        importedTo,
        manual,
      });
      return { ...input, debts };
    });

// ---- Reference: the place of each record ----

export type DoubtfulReason = "unclear-loan" | "loan-without-debt" | "ambiguous-transfer";

export type Placed = {
  readonly record: IngestRecord;
  readonly month: string;
  /** `rest.loanPayments`, `rest.transfers`, `rest.moneyIn`, or the list and id of an item. */
  readonly place: string;
  readonly doubtful: DoubtfulReason | null;
};

/** The booked records of the counted accounts in the counted months of `result`, with an amount other than 0. */
export function countedRecords({ config, accounts }: BaselineInput, result: StoredBaseline) {
  const { months } = result;
  if (months.kind === "none") return [];
  const onBudget = new Set(config.accounts.filter((a) => a.on_budget).map(({ id }) => id));
  return accounts
    .filter(({ accountId }) => onBudget.has(accountId))
    .flatMap(({ records }) => records)
    .filter(({ status, amount }) => status === "booked" && amount !== 0)
    .map((record) => ({ record, month: record.bookingDate?.slice(0, 7) ?? "" }))
    .filter(({ month }) => months.months.includes(month));
}

/** The place of each counted record by the table of the SPEC, line by line. */
export function referencePlaces(input: BaselineInput, result: StoredBaseline): Placed[] {
  const { config, debts, manual } = input;
  const booked = input.accounts
    .flatMap(({ records }) => records)
    .filter(({ status }) => status === "booked");
  const key = (accountId: string, id: string) => `${accountId} ${id}`;
  const loans = findLoanPayments(config.loans, booked);
  const transfers = matchTransfers(
    booked.map(({ accountId, id, bookingDate, amount }) => {
      if (bookingDate === null) throw new Error("test helper: a booked record has a booking date");
      return { accountId, id, bookingDate, amount };
    }),
    config.reconcile?.transfer_match_days ?? 0,
  );
  const loanIds = new Map(loans.payments.map((p) => [key(p.accountId, p.recordId), p.loanId]));
  const unclear = new Set(loans.unclear.map((u) => key(u.accountId, u.recordId)));
  const paired = new Set(
    transfers.pairs.flatMap(({ from, to }) => [from, to]).map((r) => key(r.accountId, r.id)),
  );
  const ambiguous = new Set(transfers.ambiguous.flat().map((r) => key(r.accountId, r.id)));
  const settled = (id: string) =>
    manual.debts.some((d) => d.id === id) ||
    debts.debts.some(({ debt }) => debt.id === id) ||
    debts.absent.some(({ loanId, reason }) => loanId === id && reason === "paid-off");

  const rules = config.planner_baseline;
  const firstRule = ({ description, amount }: IngestRecord): string | null => {
    const has = ({ id }: { readonly id: string }) => description.includes(id);
    const income = amount > 0 ? rules?.incomes.find(has) : undefined;
    if (income !== undefined) return `incomes ${income.id}`;
    const cost = rules?.fixed_costs.find(has);
    if (cost !== undefined) return `fixedCosts ${cost.id}`;
    const category = rules?.categories.find(has);
    return category === undefined ? null : `categories ${category.id}`;
  };

  return countedRecords(input, result).map(({ record, month }): Placed => {
    const at = key(record.accountId, record.id);
    const loanId = loanIds.get(at);
    const placed = (place: string, doubtful: DoubtfulReason | null = null): Placed => ({
      record,
      month,
      place,
      doubtful,
    });
    if (loanId !== undefined && settled(loanId)) return placed("rest.loanPayments");
    if (paired.has(at)) return placed("rest.transfers");
    let doubtful: DoubtfulReason | null = null;
    if (unclear.has(at)) doubtful = "unclear-loan";
    else if (loanId !== undefined) doubtful = "loan-without-debt";
    else if (ambiguous.has(at)) doubtful = "ambiguous-transfer";
    if (record.amount > 0 && doubtful !== null) return placed("rest.moneyIn", doubtful);
    const otherwise = record.amount < 0 ? "categories unsorted" : "rest.moneyIn";
    return placed(firstRule(record) ?? otherwise, doubtful);
  });
}
