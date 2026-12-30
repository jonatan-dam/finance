// Where the baseline comes from (SPEC § Baseline from stored data, What the pages show; T174): the source block of the
// list page and the compare page. It only formats: it adds up nothing, and compares days and months as texts.

import { isNegative, type Money, ZERO } from "../core/index.js";
import type { Income, Plan } from "../planner/index.js";
import { formatMoney, formatPercent } from "./format.js";
import { type Html, html, NOTHING } from "./html.js";
import type {
  AbsentItem,
  BaselineItem,
  BaselineList,
  BaselineMonths,
  BaselineNote,
  BaselineRest,
  CardBalance,
  Month,
  RecordSum,
  ShownCard,
  StoredBaselineView,
} from "./types.js";

type Age = StoredBaselineView["age"];
type NoMonths = Extract<BaselineMonths, { readonly kind: "none" }>["reason"];
type Monthly = Extract<BaselineItem["origin"], { readonly kind: "records" }>["monthly"];
type Doubt = BaselineRest["doubtful"][number]["reason"];
type NoCardBalance = Extract<CardBalance, { readonly kind: "unknown" }>["reason"];

const NO_MONTHS: Readonly<Record<NoMonths, string>> = {
  "no-account": "no account is on budget",
  "not-imported": "an account on budget has not been imported",
  "no-whole-month": "no whole month has been imported",
};
const RECORD_SOURCES: Readonly<Record<Monthly, string>> = {
  average: "Stored records, average",
  newest: "Stored records, newest month",
  "each-month": "Stored records, each month",
};
const NOTES: Readonly<Record<BaselineNote, string>> = {
  "no-records": "no record fits the rule",
  "none-in-newest-month": "no record in the newest month",
  "raised-to-zero": "a month where more came back than was paid counts as 0",
  "fits-several": "some records also fit another rule",
};
const ABSENT: Readonly<Record<AbsentItem["reason"], string>> = {
  "no-balance": "no loan balance is entered",
  "paid-off": "paid off",
  "no-rate": "no rate is known for today",
  "term-ended": "the term has ended",
  "no-schedule": "the balance, rate and payment give no payment plan",
  "no-months": "no months to use",
  "only-special-months": "only holiday-pay and half-tax months",
};
const DOUBTS: Readonly<Record<Doubt, string>> = {
  "unclear-loan": "may be loan payments",
  "loan-without-debt": "payments on a loan that is not in the baseline",
  "ambiguous-transfer": "may be transfers",
};
const NO_CARD_BALANCE: Readonly<Record<NoCardBalance, string>> = {
  "not-configured": "the config does not say how to read it",
  "balance-includes-pending": "what the bank gives includes items that are not booked yet",
  "no-balance": "no balance that can be used is stored",
};

// ---- What is old ----

const isOldDay = (day: string, { oldBefore }: Age): boolean => day < oldBefore;

/** The newest month is old when it is before the month of `oldBefore`. */
function isNewestMonthOld(months: BaselineMonths, { oldBefore }: Age): boolean {
  const newest = months.kind === "counted" ? months.months.at(-1) : undefined;
  return newest !== undefined && newest < oldBefore.slice(0, newest.length);
}

/** Whether something is old, missing or in doubt: the cases of § Places, Compare page. */
export function needsALook({ months, items, absent, rest, age }: StoredBaselineView): boolean {
  return (
    months.kind === "none" ||
    months.months.length < months.wanted ||
    isNewestMonthOld(months, age) ||
    items.some(({ origin }) => origin.kind === "loan" && isOldDay(origin.balanceDay, age)) ||
    absent.some(({ reason }) => reason !== "paid-off") ||
    (rest !== null && rest.doubtful.length > 0)
  );
}

// ---- Parts of the block ----

function monthsLine({ months, historyMonths, age }: StoredBaselineView): string {
  if (months.kind === "none") return `No months used: ${NO_MONTHS[months.reason]}.`;
  const count = months.months.length;
  const used = `Months used: ${months.months.join(", ")} (${String(count)} of ${String(months.wanted)} wanted).`;
  const old = isNewestMonthOld(months, age)
    ? ` The newest month is older than ${String(age.days)} days.`
    : "";
  const fewer =
    historyMonths !== null && historyMonths < count
      ? ` Past spending uses only the newest ${String(historyMonths)}, because a category entered by hand has no more.`
      : "";
  return `${used}${old}${fewer}`;
}

/** An item of the plan as the table names it. */
type Entry = {
  readonly list: BaselineList;
  readonly id: string;
  readonly name: string;
  readonly amount: string;
};

const incomeAmount = ({ amount }: Income): string =>
  `${formatMoney(amount.monthly)} a month${amount.kind === "gross" ? " before tax" : ""}`;

/** Every item of the plan, in the order of its lists and items. */
function entriesOf({ incomes, debts, fixedCosts, categories, borrowers }: Plan): readonly Entry[] {
  return [
    ...incomes.map(
      (income): Entry => ({
        list: "incomes",
        id: income.id,
        name: `Income: ${income.label}`,
        amount: incomeAmount(income),
      }),
    ),
    ...debts.map(
      ({ id, label, balance }): Entry => ({
        list: "debts",
        id,
        name: `Debt: ${label}`,
        amount: formatMoney(balance),
      }),
    ),
    ...fixedCosts.map(
      ({ id, label, monthly }): Entry => ({
        list: "fixedCosts",
        id,
        name: `Fixed cost: ${label}`,
        amount: `${formatMoney(monthly)} a month`,
      }),
    ),
    ...categories.map(
      ({ id, label, pastMonthly }): Entry => ({
        list: "categories",
        id,
        name: `Category: ${label}`,
        amount: pastMonthly.map(formatMoney).join("; "),
      }),
    ),
    ...borrowers.map(
      ({ id, grossYearlyIncome, otherDebt }): Entry => ({
        list: "borrowers",
        id,
        name: `Borrower: ${id}`,
        amount: `${formatMoney(grossYearlyIncome)} a year, other debt ${formatMoney(otherDebt)}`,
      }),
    ),
  ];
}

/** For a view that contradicts itself: showing it could put an amount next to the wrong source or month. */
const misfit = (): Error => new Error("the parts of the stored baseline do not fit together");

/** `<month> <amount>` for each month, joined by ", ". */
function amountsByMonth(months: readonly Month[], amounts: readonly Money[]): string {
  if (months.length !== amounts.length) throw misfit();
  return amounts.map((amount, i) => `${months[i] ?? ""} ${formatMoney(amount)}`).join(", ");
}

/** The cells Source and Day or months. */
function originTexts(
  { origin }: BaselineItem,
  { historyMonths, age }: StoredBaselineView,
): { readonly source: string; readonly days: string } {
  switch (origin.kind) {
    case "manual":
      return { source: "Entered by hand", days: "no day" };
    case "records": {
      const { months } = origin.stored;
      // Counted from the start: slice(-0) would give every month.
      const skipped =
        origin.monthly === "each-month" && historyMonths !== null
          ? Math.max(0, months.length - historyMonths)
          : 0;
      return { source: RECORD_SOURCES[origin.monthly], days: months.slice(skipped).join(", ") };
    }
    case "loan": {
      const { balanceDay, rate } = origin;
      const from = rate.source === "config" ? "the config" : `${rate.factId} [${rate.label}]`;
      const old = isOldDay(balanceDay, age) ? `, older than ${String(age.days)} days` : "";
      return {
        source: `Entered loan balance, rate ${formatPercent(rate.annualRate)} from ${from}`,
        days: `${balanceDay}${old}`,
      };
    }
  }
}

function notesText({ origin, notes }: BaselineItem): string {
  const texts = notes.map((note) => NOTES[note]);
  if (origin.kind === "manual" && origin.stored !== null) {
    const { months, totals } = origin.stored;
    texts.unshift(`stored records of the rule with this id: ${amountsByMonth(months, totals)}`);
  }
  return texts.join("; ");
}

/** One row per item. An amount belongs to the item at the same place, since a file can hold an id twice. */
function itemsTable(view: StoredBaselineView): Html {
  const entries = entriesOf(view.plan);
  if (entries.length !== view.items.length) throw misfit();
  const rows = view.items.map((item, i) => {
    const entry = entries[i];
    if (entry?.list !== item.list || entry.id !== item.id) throw misfit();
    const { source, days } = originTexts(item, view);
    return html`<tr data-item="${item.list}.${item.id}"><th scope="row">${entry.name}</th><td>${entry.amount}</td><td>${source}</td><td>${days}</td><td>${notesText(item)}</td></tr>`;
  });
  const head = ["Item", "Amount", "Source", "Day or months", "Notes"].map(
    (name) => html`<th scope="col">${name}</th>`,
  );
  return html`<div class="table-scroll"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

const sumText = ({ records, amount }: RecordSum): string =>
  `${String(records)} ${records === 1 ? "record" : "records"}, ${formatMoney(amount)}`;

function restLines(rest: BaselineRest, months: BaselineMonths): readonly string[] {
  const { transfers, loanPayments, moneyIn, doubtful } = rest;
  const byMonth = amountsByMonth(months.kind === "counted" ? months.months : [], moneyIn);
  const fits =
    transfers.fitsRule > 0 ? `; ${String(transfers.fitsRule)} of them also fit a rule` : "";
  return [
    `Money in without a rule or in doubt, not counted as income: ${byMonth}`,
    `Transfers between accounts: ${sumText(transfers)}${fits}`,
    `Payments on loans: ${sumText(loanPayments)}`,
    ...doubtful.map((sum) => `In doubt, ${DOUBTS[sum.reason]}: ${sumText(sum)}`),
  ];
}

/** A list under its heading; nothing at all when there is nothing to list. */
const listed = (heading: string, lines: readonly string[]): Html =>
  lines.length === 0
    ? NOTHING
    : html`<h3>${heading}</h3><ul>${lines.map((line) => html`<li>${line}</li>`)}</ul>`;

/** Who owes whom, in words: the amount has no sign. */
function owedText(owed: Money): string {
  const amount = formatMoney(owed).replace("-", "");
  if (owed === ZERO) return `nothing is owed (${amount})`;
  return isNegative(owed) ? `the bank owes you ${amount}` : `you owe ${amount}`;
}

/** What is known of a card balance. One that is not known has its reason, and never an amount or a day. */
function balanceText(card: CardBalance, age: Age): string {
  if (card.kind === "unknown") return `balance not known, because ${NO_CARD_BALANCE[card.reason]}`;
  const old = isOldDay(card.day, age) ? `, older than ${String(age.days)} days` : "";
  return `${owedText(card.owed)}, balance fetched ${card.day}${old}`;
}

function cardLine(card: ShownCard, age: Age): string {
  const offBudget = card.onBudget
    ? ""
    : "; this card is not on budget, so its purchases do not count as spending";
  return `${card.label}: ${balanceText(card, age)}${offBudget}`;
}

/** The card balances (SPEC § Card balances): for show only, never in the plan. */
function cardsPart({ cards, age }: StoredBaselineView): Html {
  if (cards.length === 0) return NOTHING;
  const lines = cards.map(
    (card) => html`<li data-card="${card.accountId}">${cardLine(card, age)}</li>`,
  );
  return html`<div data-baseline-cards><h3>Card balances</h3><p>What the bank says is owed on each credit card. No card balance is in the plan, because the purchases on a card that is on budget count as spending already.</p><ul>${lines}</ul></div>`;
}

/** The heading above the block on both pages. */
export const SOURCES_HEADING = "Where the baseline comes from";

/** Where each number of the baseline comes from, and what is old, missing or in doubt. */
export function sourceBlock(view: StoredBaselineView): Html {
  const { absent, months, rest } = view;
  const missing = absent.map(({ label, reason }) => `${label}: ${ABSENT[reason]}`);
  const doubt =
    rest === null || rest.doubtful.length === 0
      ? NOTHING
      : html`<p>Money out in doubt counts as spending. Money in in doubt counts nowhere.</p>`;
  return html`<div data-baseline-sources><p>${monthsLine(view)}</p>
${itemsTable(view)}
${listed("Not in the baseline", missing)}${listed("Stored money that is in no item", rest === null ? [] : restLines(rest, months))}${doubt}${cardsPart(view)}</div>`;
}
