// Shared helpers for the tests of the investment pages (src/planner-web/SPEC.md § Investments; T214). Test code only:
// the examples J1 to J7 as stored documents, readers for what a page shows, and the texts that the SPEC asks for, written
// out independently of the module from the result of src/investments. Every fund, id, day and amount is synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { toOre } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/investments
import type {
  Figure,
  FundOverview,
  GroupOverview,
  InvestmentDocument,
  InvestmentDraft,
  InvestmentOverview,
  PartialSum,
  Share,
} from "../../src/investments/index.js";
import { elements, type HtmlElement, textContent, textLines } from "./html.js";
import { fund, IO, type Letter, movement, nameOf, opening, stored, value } from "./investments.js";
import {
  ancestors,
  childElements,
  hasClass,
  headings,
  only,
  trimmed,
} from "./planner-web-layout.js";
import { barElements, barPath } from "./planner-web-bars.js";
import { type Harness, kr, NBSP, page, type Session } from "./planner-web.js";

export const OVERVIEW = "/investments";
export const fundPath = (fundId: string): string => `/investments/funds/${fundId}`;

// ---- Texts of the SPEC ----

export const NOTES = [
  "This is an overview of what was entered, not financial advice.",
  "A gain or loss here is not a taxable gain and not a yearly return.",
  "The app cannot see that an entry is missing. A missing entry makes the figures wrong.",
] as const;
export const TOTAL_NOTE =
  "A sale or a payout does not lower what was paid in. Each gain or loss is on the day of the fund's own value, so the total can differ from value plus received minus paid in.";
export const FUND_NOTE =
  "The gain or loss is the value plus what was received minus what was paid in, each up to and including the day of the value.";
export const ENTRIES_NOTE = "Corrected and withdrawn entries are not shown.";
export const SHARES_NOTE = `Shares of the total value. A full bar is 100${NBSP}%.`;
export const NO_FUNDS = "No funds are entered yet.";
export const TOO_LARGE = "Amounts are too large to calculate";

/** The table of reasons. */
export const UNKNOWN = {
  openingUnknown: "Unknown: what was paid in for the opening holding is not entered",
  paidInNotEntered: "Unknown: no purchase and no opening holding is entered",
  gainNotEntered: "Unknown: no purchase or opening holding up to the day of the value is entered",
  noValue: "Unknown: no value is entered",
  valueBeforeOpening: "Unknown: the newest value is from before the day of the opening holding",
  totalZero: "No share: the total value is zero",
  everyFund: "Unknown for every fund",
} as const;

export const BEFORE_OPENING = "Outdated value. It is from before the day of the opening holding.";
/** The mark `later`. `movements` is for example `1 movement`. */
export const laterText = (movements: string, paidIn: string, received: string): string =>
  `Outdated value. ${movements} after its day: paid in ${paidIn}, received ${received}. The value and the gain or loss do not include this.`;
/** The mark `covered`. */
export const coveredText = (movements: string): string =>
  `${movements} on or before the day of the opening holding: part of it, and not counted again.`;

export const COUNTS = {
  covered: "Part of the opening holding",
  later: "After the day of the value",
  counted: "Counted",
  newest: "Newest",
  notUsed: "Not used, a newer one is entered",
} as const;

/** Text with an ordinary space where the page has U+00A0: between digits and before `kr` and `%`. */
export const nb = (text: string): string =>
  text.replace(/(?<=\d) (?=\d{3}(?!\d))| (?=kr\b|%)/g, NBSP);

// ---- The examples ----

type Entries = (letter: Letter) => readonly InvestmentDraft[];

/** The documents of one fund: the fund itself and then its entries. */
export const fundDocs = (
  letter: Letter,
  entries: Entries,
  group: string | null = null,
): InvestmentDocument[] => [fund(letter, nameOf(letter), group), ...entries(letter)].map(stored);

/** A purchase on 01-10 and a value on 01-31, as in J4. */
export const bought =
  (paid: number, worth: number): Entries =>
  (x) => [
    movement(`${x.toLowerCase()}-m1`, "purchase", x, "01-10", paid),
    value(x, "01-31", worth),
  ];

export const J1 = [
  ...fundDocs("A", IO.IO8.entries, "Stocks"),
  ...fundDocs("B", IO.IO3.entries, "Stocks"),
  ...fundDocs("C", IO.IO13.entries),
];
export const J2 = [
  ...fundDocs("A", IO.IO1.entries),
  ...fundDocs("B", IO.IO6.entries),
  ...fundDocs("C", IO.IO10.entries, "Bonds"),
];
export const J3 = fundDocs("A", IO.IO6.entries);
export const J4 = [
  ...fundDocs("A", bought(1_000_000_000, 1_000_000_000)),
  ...fundDocs("B", bought(100, 100)),
  ...fundDocs("C", bought(100, 0)),
];
export const J5 = fundDocs("A", IO.IO13.entries);
/** J6, third row: IO11 with a purchase and a sale after the opening. */
export const J6_LATER = fundDocs("A", (x) => [
  ...IO.IO11.entries(x),
  movement("a-m1", "purchase", x, "01-10", 10_000),
  movement("a-m2", "sale", x, "01-20", 5_000),
]);
/** A fund with all three marks: one movement is part of the opening, and two are after it. */
export const ALL_MARKS = [
  ...J6_LATER,
  stored(movement("a-m3", "purchase", "A", "2029-12-15", 1_000)),
];
/** An opening after the only value, without an amount. */
export const UNKNOWN_BEFORE_OPENING = fundDocs("A", (x) => [
  opening(x, "2029-12-31", null),
  value(x, "2029-12-01", 480_000),
]);

// ---- Reading a page ----

/** The text of every element with the attribute `name`, by path. Throws for a path that is there twice. */
function byPath(root: HtmlElement, name: string): Record<string, string> {
  const found = new Map<string, string>();
  for (const element of elements(root)) {
    const path = element.attrs.get(name);
    if (path === undefined) continue;
    if (found.has(path)) throw new Error(`two elements with ${name}="${path}"`);
    found.set(path, textContent(element));
  }
  return Object.fromEntries(found);
}
/** The whole text of each `data-figure` by path. */
export const figures = (root: HtmlElement): Record<string, string> => byPath(root, "data-figure");
/** The whole text of each `data-mark` by path. */
export const marks = (root: HtmlElement): Record<string, string> => byPath(root, "data-mark");

/** Those entries whose path starts with `prefix`, without it. */
export const below = (
  texts: Readonly<Record<string, string>>,
  prefix: string,
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(texts).flatMap(([path, text]) =>
      path.startsWith(prefix) ? [[path.slice(prefix.length), text]] : [],
    ),
  );

/** The paths of the figures and marks in document order. */
export const pathsInOrder = (root: HtmlElement): string[] =>
  elements(root).flatMap(({ attrs }) => attrs.get("data-figure") ?? attrs.get("data-mark") ?? []);

/** The one element with this `data-figure`. */
export const figureElement = (root: HtmlElement, path: string): HtmlElement =>
  only(
    elements(root).filter((e) => e.attrs.get("data-figure") === path),
    `figure ${path}`,
  );

/** One share: its path, its text, and the width of its bar, null without a bar. */
export type ShareBar = readonly [path: string, text: string, width: string | null];

/** Every `data-bar` in document order. Throws when a bar is not drawn as § Shares and bars says. */
export function shareBars(root: HtmlElement): ShareBar[] {
  return barElements(root).map((element): ShareBar => {
    const path = barPath(element);
    const svgs = elements(element, "svg");
    if (svgs.length === 0) return [path, trimmed(element), null];
    const svg = only(svgs, `svg in ${path}`);
    const [line, rect, ...more] = childElements(svg);
    const drawn =
      svg.attrs.get("aria-hidden") === "true" &&
      textContent(svg).trim() === "" &&
      more.length === 0 &&
      line?.tag === "line" &&
      line.attrs.get("class") === "axis" &&
      line.attrs.get("x1") === "0%" &&
      line.attrs.get("x2") === "0%" &&
      rect?.tag === "rect" &&
      hasClass(rect, "bar") &&
      hasClass(rect, "share") &&
      rect.attrs.get("x") === "0%" &&
      elements(svg).length === 2;
    if (!drawn) throw new Error(`the bar ${path} is not drawn as the SPEC says`);
    return [path, trimmed(element), rect.attrs.get("width") ?? "no width"];
  });
}

/** The readable text in front of `element`, without white space and a colon at its end. */
export function textBefore(root: HtmlElement, element: HtmlElement): string {
  const pieces: string[] = [];
  const walk = (at: HtmlElement): boolean =>
    at.children.some((child) => {
      if (child === element) return true;
      if (typeof child !== "string") return child.tag !== "head" && walk(child);
      pieces.push(child);
      return false;
    });
  if (!walk(root)) throw new Error("the element is not on the page");
  return pieces.join("").trimEnd().replace(/:$/, "");
}

export type TableText = {
  readonly element: HtmlElement;
  /** Its caption, or else the last heading in front of it. */
  readonly heading: string;
  readonly columns: readonly string[];
  /** The cells of each row under the column names. */
  readonly cells: readonly (readonly HtmlElement[])[];
  readonly rows: readonly (readonly string[])[];
};

/** Every table on the page. Throws for one that is not alone in a `div.table-scroll`. */
export function tables(root: HtmlElement): TableText[] {
  const order = elements(root);
  return elements(root, "table").map((element) => {
    const box = ancestors(element).find((e) => e.tag === "div" && hasClass(e, "table-scroll"));
    if (box === undefined || elements(box, "table").length !== 1)
      throw new Error("a table that is not alone in its own div.table-scroll");
    const [caption] = elements(element, "caption");
    const heading =
      caption ?? headings(root).findLast((h) => order.indexOf(h) < order.indexOf(element));
    const [head = [], ...cells] = elements(element, "tr").map((row) =>
      elements(row).filter(({ tag }) => tag === "td" || tag === "th"),
    );
    return {
      element,
      heading: heading === undefined ? "" : trimmed(heading),
      columns: head.map(trimmed),
      cells,
      rows: cells.map((row) => row.map(trimmed)),
    };
  });
}

/** The one table with this heading. */
export function tableOf(root: HtmlElement, heading: string): TableText {
  const [found, ...more] = tables(root).filter((t) => t.heading === heading);
  if (found === undefined || more.length > 0) throw new Error(`not one table "${heading}"`);
  return found;
}

/** The readable line right after the line that is exactly `heading`. */
export function lineAfter(root: HtmlElement, heading: string): string | undefined {
  const lines = textLines(root);
  const at = lines.indexOf(heading);
  if (at < 0) throw new Error(`no line "${heading}"`);
  return lines[at + 1];
}

/** The places of these lines among the lines of the page; -1 for one that is not there. */
export const placesOf = (root: HtmlElement, lines: readonly string[]): number[] => {
  const all = textLines(root);
  return lines.map((line) => all.indexOf(line));
};

/** The whole text of each paragraph. */
export const paragraphs = (root: HtmlElement): string[] => elements(root, "p").map(trimmed);

/** The text of the `title` element. */
export const titleOf = (root: HtmlElement): string =>
  textContent(only(elements(root, "title"), "title"));

/** Path and text of each link in `main`. */
export const linksIn = (root: HtmlElement): (readonly [href: string, text: string])[] =>
  elements(root, "a").map((a) => [a.attrs.get("href") ?? "", trimmed(a)]);

/** Stores these documents and opens the overview. */
export async function overviewOf(
  { h, s }: { readonly h: Harness; readonly s: Session },
  documents: readonly unknown[],
): Promise<HtmlElement> {
  h.investments.documents = documents;
  return page(h, OVERVIEW, s);
}

/** Stores these documents and opens the page of one fund. */
export async function fundPageOf(
  { h, s }: { readonly h: Harness; readonly s: Session },
  documents: readonly unknown[],
  fundId = "fund-a",
): Promise<HtmlElement> {
  h.investments.documents = documents;
  return page(h, fundPath(fundId), s);
}

// ---- What the SPEC asks for, from the result of src/investments ----

const count = (n: number): string => `${String(n)} ${n === 1 ? "movement" : "movements"}`;

const signed = (amount: number): string => `${amount > 0 ? "+" : ""}${kr(amount)}`;

const PAID_IN = {
  "opening-unknown": UNKNOWN.openingUnknown,
  "not-entered": UNKNOWN.paidInNotEntered,
} as const;
const GAIN = {
  "opening-unknown": UNKNOWN.openingUnknown,
  "not-entered": UNKNOWN.gainNotEntered,
  "no-value": UNKNOWN.noValue,
  "value-before-opening": UNKNOWN.valueBeforeOpening,
} as const;

const figureText = <Reason extends string>(
  figure: Figure<Reason>,
  reasons: Readonly<Record<Reason, string>>,
  text: (amount: number) => string = kr,
): string => (figure.known ? text(toOre(figure.amount)) : reasons[figure.reason]);

/** `worth`: the value of the fund or group in øre, null when it is not known. */
function shareText(share: Share, worth: number | null): string {
  if (!share.known) return share.reason === "no-value" ? UNKNOWN.noValue : UNKNOWN.totalZero;
  if (share.basisPoints === 0 && worth !== null && worth > 0) return `less than 0,01${NBSP}%`;
  const digits = String(share.basisPoints).padStart(3, "0");
  return `${digits.slice(0, -2)},${digits.slice(-2)}${NBSP}%`;
}

const worthOf = ({ value: v }: FundOverview): number | null => (v.known ? toOre(v.amount) : null);

/** The figures of one fund, by the last word of the path. */
export const expectedFigures = (f: FundOverview): Record<string, string> => ({
  paidIn: figureText(f.paidIn, PAID_IN),
  received: kr(toOre(f.received)),
  value: f.value.known ? kr(toOre(f.value.amount)) : UNKNOWN.noValue,
  day: f.value.known ? f.value.day : UNKNOWN.noValue,
  gain: figureText(f.gain, GAIN, signed),
  share: shareText(f.share, worthOf(f)),
});

/** The marks of one fund, in the order of the SPEC. */
export function expectedMarks(f: FundOverview): Record<string, string> {
  const found: Record<string, string> = {};
  if (!f.gain.known && f.gain.reason === "value-before-opening")
    found["before-opening"] = BEFORE_OPENING;
  if (f.value.known && f.value.later.count > 0) {
    const { later } = f.value;
    found.later = laterText(count(later.count), kr(toOre(later.paidIn)), kr(toOre(later.received)));
  }
  if (f.coveredByOpening > 0) found.covered = coveredText(count(f.coveredByOpening));
  return found;
}

const prefixed = (prefix: string, texts: Readonly<Record<string, string>>): [string, string][] =>
  Object.entries(texts).map(([path, text]) => [`${prefix}${path}`, text]);

export type Texts = {
  readonly figures: Readonly<Record<string, string>>;
  readonly marks: Readonly<Record<string, string>>;
};

/** Every figure and mark of the overview page. */
export function expectedOverview({ funds, total }: InvestmentOverview): Texts {
  const names = (ids: readonly string[]): string =>
    ids.map((id) => funds.find(({ fundId }) => fundId === id)?.name ?? "no such fund").join(", ");
  const sumText = ({ amount }: PartialSum, text: (amount: number) => string = kr): string =>
    amount === null ? UNKNOWN.everyFund : text(toOre(amount));
  const shown: Record<string, string> = {};
  for (const key of ["paidIn", "value", "gain"] as const) {
    const { amount, without } = total[key];
    if (amount !== null && without.length > 0)
      shown[`total.${key}.without`] = `Without: ${names(without)}.`;
  }
  if (total.valueDays !== null) {
    const { first, last } = total.valueDays;
    shown["total.value.days"] =
      first === last
        ? `Value on ${first}.`
        : `Values from ${first} to ${last}, added up as they are.`;
  }
  if (total.outdated.length > 0)
    shown["total.value.outdated"] = `Outdated: ${names(total.outdated)}.`;
  return {
    figures: Object.fromEntries([
      ["total.paidIn", sumText(total.paidIn)],
      ["total.received", kr(toOre(total.received))],
      ["total.value", sumText(total.value)],
      ["total.gain", sumText(total.gain, signed)],
      ...funds.flatMap((f) => prefixed(`funds.${f.fundId}.`, expectedFigures(f))),
    ]),
    marks: {
      ...shown,
      ...Object.fromEntries(funds.flatMap((f) => prefixed(`funds.${f.fundId}.`, expectedMarks(f)))),
    },
  };
}

/** Every figure and mark of the page of this fund. */
export const expectedFund = (f: FundOverview): Texts => ({
  figures: Object.fromEntries(prefixed("fund.", expectedFigures(f))),
  marks: Object.fromEntries(prefixed("fund.", expectedMarks(f))),
});

/** Path and text of each share of the overview, in order; those by group only when a fund has a group. */
export function expectedShares({ funds, groups }: InvestmentOverview): [string, string][] {
  const nameOfFund = (id: string): string =>
    funds.find(({ fundId }) => fundId === id)?.name ?? "no such fund";
  const groupText = ({ group, value: v, share }: GroupOverview): string => {
    const worth = v.amount === null ? null : toOre(v.amount);
    const name = group ?? "Funds without a group";
    if (!share.known || worth === null) return `${name}: ${shareText(share, worth)}`;
    const without =
      v.without.length === 0 ? "" : `, without ${v.without.map(nameOfFund).join(", ")}`;
    return `${name}: ${shareText(share, worth)}, value ${kr(worth)}${without}`;
  };
  return [
    ...funds.map((f): [string, string] => [
      `funds.${f.fundId}`,
      `${f.name}: ${shareText(f.share, worthOf(f))}`,
    ]),
    ...(groups.some(({ group }) => group !== null)
      ? groups.map((g, n): [string, string] => [`groups.${String(n)}`, groupText(g)])
      : []),
  ];
}

/** A width such as `85.53%` in hundredths of a per cent; throws for another form, such as `85.530%` or `85,53%`. */
export function basisPointsOf(width: string): number {
  const [, whole = "", decimals = ""] = /^(0|[1-9]\d*)(?:\.(\d?[1-9]))?%$/.exec(width) ?? [];
  if (whole === "") throw new Error(`the width ${width} does not have the stated form`);
  return Number(whole) * 100 + Number(decimals.padEnd(2, "0"));
}
