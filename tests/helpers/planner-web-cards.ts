// Shared helpers for the card balances of the planner page (src/planner-web/SPEC.md § Card balances, T175, T176). Test
// code only: the cards of example S10, the texts of the SPEC, and a reader of the part `data-baseline-cards`. Every
// value is invented.
// eslint-disable-next-line no-restricted-imports -- index.ts does not export the types of the stored baseline
import type { CardBalance, ShownCard, StoredBaselineView } from "../../src/planner-web/types.js";
import { type HtmlElement, textContent } from "./html.js";
import { m } from "./loans.js";
import { kr } from "./planner-web.js";
import { childElements, only } from "./planner-web-layout.js";
import { withAttribute } from "./planner-web-stored.js";

// ---- Texts of the SPEC ----

export const CARDS_HEADING = "Card balances";
export const CARDS_PARAGRAPH =
  "What the bank says is owed on each credit card. No card balance is in the plan, because the purchases on a card that is on budget count as spending already.";
/** Text 3, "off budget" in the examples. */
export const OFF_BUDGET = "; this card is not on budget, so its purchases do not count as spending";

export type Reason = Extract<CardBalance, { readonly kind: "unknown" }>["reason"];

/** Text 1 of a balance that is not known, for each reason. */
export const REASON_TEXTS: Readonly<Record<Reason, string>> = {
  "not-configured": "balance not known, because the config does not say how to read it",
  "balance-includes-pending":
    "balance not known, because what the bank gives includes items that are not booked yet",
  "no-balance": "balance not known, because no balance that can be used is stored",
};
export const REASONS = Object.keys(REASON_TEXTS) as Reason[];

// ---- The cards of example S10 ----

/** The first card of S10, `first card`: 2 500,00 kr owed on 2026-05-09, on budget; with other values where given. */
export const firstCard = (
  over: { readonly owed?: number; readonly day?: string; readonly onBudget?: boolean } = {},
): ShownCard => ({
  kind: "balance",
  accountId: "acc-101",
  label: "first card",
  day: over.day ?? "2026-05-09",
  owed: m(over.owed ?? 250_000),
  onBudget: over.onBudget ?? true,
});

/** A card on budget, or not, whose balance is not known. */
export const unknownCard = (reason: Reason, onBudget = true): ShownCard => ({
  kind: "unknown",
  accountId: "acc-104",
  label: "unknown card",
  reason,
  onBudget,
});

/** The six cards of S10. */
export const S10_CARDS: readonly ShownCard[] = [
  firstCard(),
  { ...firstCard({ owed: 0 }), accountId: "acc-102", label: "second card" },
  { ...firstCard({ owed: -3_000 }), accountId: "acc-103", label: "third card" },
  { ...unknownCard("not-configured"), accountId: "acc-104", label: "fourth card" },
  { ...unknownCard("balance-includes-pending"), accountId: "acc-105", label: "fifth card" },
  { ...unknownCard("no-balance", false), accountId: "acc-106", label: "sixth card" },
];

/** `data-card` and the line of each card of S10, in the order of the table there. */
export const S10_LINES: readonly (readonly [accountId: string, line: string])[] = [
  ["acc-101", `first card: you owe ${kr(250_000)}, balance fetched 2026-05-09`],
  ["acc-102", `second card: nothing is owed (${kr(0)}), balance fetched 2026-05-09`],
  ["acc-103", `third card: the bank owes you ${kr(3_000)}, balance fetched 2026-05-09`],
  ["acc-104", "fourth card: balance not known, because the config does not say how to read it"],
  [
    "acc-105",
    "fifth card: balance not known, because what the bank gives includes items that are not booked yet",
  ],
  [
    "acc-106",
    "sixth card: balance not known, because no balance that can be used is stored; this card is not on budget, so its purchases do not count as spending",
  ],
];

export const withCards = (
  view: StoredBaselineView,
  ...cards: readonly ShownCard[]
): StoredBaselineView => ({ ...view, cards });

// ---- Reading the part ----

export type CardsPart = {
  readonly element: HtmlElement;
  /** The heading, the paragraph and the list: the only elements directly in the part. */
  readonly heading: HtmlElement;
  readonly paragraph: string;
  /** `data-card` and the text of each entry of the list. */
  readonly lines: readonly (readonly [accountId: string, line: string])[];
};

/** The one part `data-baseline-cards` of a page: a `div` with exactly a heading, a paragraph and a list of cards. */
export function cardsPart(root: HtmlElement): CardsPart {
  const element = only(withAttribute(root, "data-baseline-cards"), "part with the card balances");
  const [heading, paragraph, list, ...more] = childElements(element);
  if (
    element.tag !== "div" ||
    heading === undefined ||
    paragraph?.tag !== "p" ||
    list?.tag !== "ul" ||
    more.length > 0
  )
    throw new Error("the part is not a div with a heading, a paragraph and a list");
  const entries = childElements(list);
  if (entries.some(({ tag, attrs }) => tag !== "li" || !attrs.has("data-card")))
    throw new Error("an entry of the list is not a card");
  // Every data-card of the page is an entry of this list.
  if (withAttribute(root, "data-card").length !== entries.length)
    throw new Error("there is a data-card outside the list");
  return {
    element,
    heading,
    paragraph: textContent(paragraph).trim(),
    lines: entries.map((li) => [li.attrs.get("data-card") ?? "", textContent(li).trim()]),
  };
}

/** Whether anything of the card balances is on a page: the part, a card or the heading. */
export const hasCards = (root: HtmlElement): boolean =>
  withAttribute(root, "data-baseline-cards").length > 0 ||
  withAttribute(root, "data-card").length > 0 ||
  textContent(root).includes(CARDS_HEADING);
