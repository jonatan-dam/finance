// The two investment pages (SPEC § Investments, Overview page and Fund page; T214). They only show, and link to
// the forms (T215, T217): no form but the logout form, no script, and no figure that is computed here.

import type {
  FundOverview,
  InvestmentFund,
  InvestmentOverview,
  Investments,
  MovementType,
} from "../investments/index.js";
import { shareBar } from "./bars.js";
import { TOO_LARGE } from "./describe.js";
import { formatMoney } from "./format.js";
import { type Html, html, NOTHING } from "./html.js";
import {
  fundFigures,
  fundMarks,
  fundShares,
  groupShares,
  SHARES_NOTE,
  type ShownFigure,
  type ShownMark,
  type ShownShare,
  totalFigures,
} from "./investment-figures.js";
import { entryLinkText, NEW_FUND_TITLE } from "./investment-form-pages.js";
import { pageReply, type Reply } from "./pages.js";
import {
  ENTRY_KINDS,
  type EntryName,
  entryPath,
  fundPath,
  INVESTMENTS_PATH,
  NEW_FUND_PATH,
  storedEntryPath,
  withdrawPath,
} from "./routes.js";

// ---- Parts of both pages ----

const note = (text: string): Html => html`<p class="note">${text}</p>`;

const NOTES: readonly Html[] = [
  "This is an overview of what was entered, not financial advice.",
  "A gain or loss here is not a taxable gain and not a yearly return.",
  "The app cannot see that an entry is missing. A missing entry makes the figures wrong.",
].map(note);

const markLines = (prefix: string, marks: readonly ShownMark[]): readonly Html[] =>
  marks.map(({ path, text }) => html`<p data-mark="${prefix}.${path}">${text}</p>`);

/** A figure under its name, with `marks` right after it. `prefix` is the first part of each path. */
function figureBlock(
  prefix: string,
  { path, heading, text, isAmount }: ShownFigure,
  marks: readonly ShownMark[] = [],
): Html {
  // A reason is a sentence, so it does not get the large type of an amount.
  const size = isAmount ? html` class="figure-amount"` : NOTHING;
  return html`
<div><h3>${heading}</h3><p${size} data-figure="${prefix}.${path}">${text}</p>${markLines(prefix, marks)}</div>`;
}

/** A table in a box of its own, so that a wide one scrolls and the page does not. `rows` are `tr` elements. */
function table(columns: readonly string[], rows: readonly Html[]): Html {
  const head = columns.map((name) => html`<th scope="col">${name}</th>`);
  return html`<div class="table-scroll"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** Only an amount is aligned to the right, never a reason. */
const amountClass = (isAmount: boolean): Html => (isAmount ? html` class="amount"` : NOTHING);

const fundLink = ({ fundId, name }: { readonly fundId: string; readonly name: string }): Html =>
  html`<a href="${fundPath(fundId)}">${name}</a>`;

const TOO_LARGE_LINE: Html = html`<div class="errors"><p>${TOO_LARGE}</p></div>`;

// ---- Overview page ----

const FUND_COLUMNS = [
  "Fund",
  "Paid in",
  "Received",
  "Value",
  "Day of the value",
  "Gain or loss",
  "Share",
  "Notes",
] as const;

function fundRow(fund: FundOverview): Html {
  const prefix = `funds.${fund.fundId}`;
  const cells = fundFigures(fund).map(
    ({ path, text, isAmount }) =>
      html`<td${amountClass(isAmount)} data-figure="${prefix}.${path}">${text}</td>`,
  );
  const marks = markLines(prefix, fundMarks(fund));
  return html`<tr><th scope="row">${fundLink(fund)}</th>${cells}<td>${marks.length === 0 ? "None" : marks}</td></tr>`;
}

const shareBars = (shares: readonly ShownShare[]): readonly Html[] =>
  shares.map(({ path, text, width }) => shareBar(path, text, width));

const TOTAL_NOTE: Html = note(
  "A sale or a payout does not lower what was paid in. Each gain or loss is on the day of the fund's own value, so the total can differ from value plus received minus paid in.",
);

/** The parts 2 to 4 of the page. */
function overviewParts(overview: InvestmentOverview): Html {
  const total = totalFigures(overview).map(({ figure, marks }) =>
    figureBlock("total", figure, marks),
  );
  const groups = groupShares(overview);
  const byGroup = groups.length === 0 ? NOTHING : html`<h3>By group</h3>${shareBars(groups)}`;
  return html`<section><h2>Total</h2><div class="figures">${total}</div>${TOTAL_NOTE}</section>
<section><h2>Funds</h2>${table(FUND_COLUMNS, overview.funds.map(fundRow))}</section>
<section class="comparison"><h2>How the value is divided</h2>${note(SHARES_NOTE)}<h3>By fund</h3>${shareBars(fundShares(overview))}${byGroup}</section>`;
}

/** `overview` is null when the amounts are too large; the funds are then listed without any figure. */
export function overviewPage(
  csrf: string,
  { funds }: Investments,
  overview: InvestmentOverview | null,
): Reply {
  let parts: Html;
  if (funds.length === 0) parts = html`<p>No funds are entered yet.</p>`;
  else if (overview === null)
    parts = html`${TOO_LARGE_LINE}<ul>${funds.map((fund) => html`<li>${fundLink(fund)}</li>`)}</ul>`;
  else parts = overviewParts(overview);
  const body = html`${NOTES}
${parts}
<p><a href="${NEW_FUND_PATH}">${NEW_FUND_TITLE}</a></p>
<p><a href="/">All scenarios</a></p>`;
  return pageReply(200, "Investments", csrf, body);
}

// ---- Fund page ----

const TYPE_TEXT: Readonly<Record<MovementType, string>> = {
  purchase: "Purchase",
  sale: "Sale",
  payout: "Payout",
};

const HOW_IT_COUNTS = "How it counts";
const CHANGE = "Change";

/** The last cell of each row: the links to the pages that correct and withdraw the entry. */
const changeCell = (fundId: string, name: EntryName): Html =>
  html`<td><a href="${storedEntryPath(fundId, name)}">Correct</a> <a href="${withdrawPath(fundId, name)}">Withdraw</a></td>`;

/** One of the tables of entries under its heading, or the text `empty` in its place. */
const entryTable = (
  heading: string,
  columns: readonly string[],
  rows: readonly Html[],
  empty: string,
): Html =>
  html`<h3>${heading}</h3>${rows.length === 0 ? html`<p>${empty}</p>` : table(columns, rows)}`;

function openingTable({ fundId, opening }: InvestmentFund): Html {
  const rows: Html[] = [];
  if (opening !== null) {
    const { day, paidIn } = opening;
    const text = paidIn === null ? "Unknown: not entered" : formatMoney(paidIn);
    rows.push(
      html`<tr><td>${day}</td><td${amountClass(paidIn !== null)}>${text}</td>${changeCell(fundId, { kind: "opening" })}</tr>`,
    );
  }
  const columns = ["Day", "Paid in", CHANGE];
  return entryTable("Opening holding", columns, rows, "No opening holding is entered.");
}

/**
 * How a movement counts follows from its place, without comparing days: the covered ones are the first and the
 * later ones the last. Without `counts` the column "How it counts" is left out.
 */
function movementTable({ fundId, movements }: InvestmentFund, counts: FundOverview | null): Html {
  const covered = counts?.coveredByOpening ?? 0;
  const later = counts?.value.known === true ? counts.value.later.count : 0;
  const howItCounts = (at: number): string => {
    if (at < covered) return "Part of the opening holding";
    return at >= movements.length - later ? "After the day of the value" : "Counted";
  };
  const rows = movements.map(({ movementId, day, type, amount }, at) => {
    const how = counts === null ? NOTHING : html`<td>${howItCounts(at)}</td>`;
    const change = changeCell(fundId, { kind: "movement", movementId });
    return html`<tr><td>${day}</td><td>${TYPE_TEXT[type]}</td><td class="amount">${formatMoney(amount)}</td>${how}${change}</tr>`;
  });
  const columns = ["Day", "Type", "Amount", ...(counts === null ? [] : [HOW_IT_COUNTS]), CHANGE];
  return entryTable("Movements", columns, rows, "No movements are entered.");
}

/** The values are ordered by day, so the last one is the newest. Without `counts` "How it counts" is left out. */
function valueTable({ fundId, values }: InvestmentFund, counts: FundOverview | null): Html {
  const rows = values.map(({ day, value }, at) => {
    const text = at === values.length - 1 ? "Newest" : "Not used, a newer one is entered";
    const how = counts === null ? NOTHING : html`<td>${text}</td>`;
    const change = changeCell(fundId, { kind: "value", day });
    return html`<tr><td>${day}</td><td class="amount">${formatMoney(value)}</td>${how}${change}</tr>`;
  });
  const columns = ["Day", "Value", ...(counts === null ? [] : [HOW_IT_COUNTS]), CHANGE];
  return entryTable("Values", columns, rows, "No values are entered.");
}

const FUND_NOTE: Html = note(
  "The gain or loss is the value plus what was received minus what was paid in, each up to and including the day of the value.",
);

/** The figures, then all marks, then the note. */
function figuresPart(fund: FundOverview): Html {
  const figures = fundFigures(fund).map((figure) => figureBlock("fund", figure));
  return html`<div class="figures">${figures}</div>${markLines("fund", fundMarks(fund))}${FUND_NOTE}`;
}

/** The links to the forms of the fund. An opening that counts is not entered again, so it has no link then. */
function entryLinks({ fundId, opening }: InvestmentFund): Html {
  const links = ENTRY_KINDS.filter((kind) => kind !== "opening" || opening === null).map(
    (kind) => html`<li><a href="${entryPath(fundId, kind)}">${entryLinkText(kind)}</a></li>`,
  );
  return html`<section><h2>Add an entry</h2><ul>${links}</ul></section>`;
}

/** `overview` is that of all funds, since the share needs them; null when the amounts are too large. */
export function fundPage(
  csrf: string,
  fund: InvestmentFund,
  overview: InvestmentOverview | null,
): Reply {
  const counts = overview?.funds.find(({ fundId }) => fundId === fund.fundId) ?? null;
  if (overview !== null && counts === null) throw new Error("the fund is not in the overview");
  const body = html`${NOTES}
<p>${fund.group === null ? "No group" : `Group: ${fund.group}`}</p>
<section><h2>Figures</h2>${counts === null ? TOO_LARGE_LINE : figuresPart(counts)}</section>
<section><h2>Entries</h2>${note("Corrected and withdrawn entries are not shown.")}${openingTable(fund)}${movementTable(fund, counts)}${valueTable(fund, counts)}</section>
${entryLinks(fund)}
<p><a href="${INVESTMENTS_PATH}">All investments</a></p>`;
  return pageReply(200, fund.name, csrf, body);
}
