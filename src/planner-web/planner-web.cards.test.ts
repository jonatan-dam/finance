// T176 planner-web: the card balances in the source block on the list page (src/planner-web/SPEC.md § Card balances;
// criteria W140 to W145, examples S10 and S11). View V is in tests/helpers/planner-web-stored.ts, and the cards and the
// texts are in tests/helpers/planner-web-cards.ts. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { elements, type HtmlElement, parsePage, textContent } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { at, kr, page, SCN, seed, signedIn } from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CARDS_HEADING,
  CARDS_PARAGRAPH,
  cardsPart,
  firstCard,
  hasCards,
  OFF_BUDGET,
  REASON_TEXTS,
  REASONS,
  S10_CARDS,
  S10_LINES,
  unknownCard,
  withCards,
} from "../../tests/helpers/planner-web-cards.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { childElements, headings } from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BASELINE_ROUTES,
  fakeStored,
  sourceBlock,
  viewNotImported,
  viewV,
  visit,
} from "../../tests/helpers/planner-web-stored.js";
import type { ShownCard, StoredBaselineView } from "./types.js";

const MAX = Number.MAX_SAFE_INTEGER;

async function listPage(view: StoredBaselineView): Promise<HtmlElement> {
  const { h, s } = await signedIn({ stored: fakeStored(view).source });
  return page(h, "/", s);
}

/** The line of the only card of view V, or of view V with another `age`. */
async function lineOf(card: ShownCard, age = viewV().age): Promise<string> {
  const { lines } = cardsPart(await listPage(withCards({ ...viewV(), age }, card)));
  expect(lines.map(([id]) => id)).toEqual([card.accountId]);
  return lines[0]?.[1] ?? "";
}

describe("W140 without cards", () => {
  it("with view V, whose cards is empty, neither the list page nor the compare page has the part, a card or the heading", async () => {
    expect(viewV().cards).toEqual([]);
    const { h, s } = await signedIn({ stored: fakeStored(viewV()).source });
    seed(h);
    for (const target of ["/", at(SCN)]) {
      const root = await page(h, target, s);
      expect(sourceBlock(root).rows.length, `${target}: the block itself is there`).toBe(7);
      expect(hasCards(root), target).toBe(false);
    }
  });

  it("without stored, no page has them", async () => {
    const { h, s } = await signedIn();
    seed(h);
    expect(hasCards(await page(h, at(SCN, "/delete"), s)), "delete-confirm").toBe(false);
    let pages = 0;
    for (const route of BASELINE_ROUTES.filter(([, method]) => method === "GET")) {
      const { status, body } = await visit(h, s, route);
      expect(status, route[0]).toBe(200);
      if (route[0] === "evaluation") continue;
      pages += 1;
      expect(hasCards(parsePage(body)), route[0]).toBe(false);
    }
    expect(pages, "the list, the compare page and a change form").toBe(3);
  });
});

describe("W141 the part on the list page (example S10)", () => {
  it("has the heading, the paragraph word for word, and exactly the lines of S10 with their data-card, in that order", async () => {
    const root = await listPage(withCards(viewV(), ...S10_CARDS));
    const { heading, paragraph, lines } = cardsPart(root);
    expect(textContent(heading)).toBe(CARDS_HEADING);
    const level = headings(root).find(
      (e) => textContent(e) === "Stored money that is in no item",
    )?.tag;
    expect(heading.tag, "the level of the headings of parts 3 and 4").toBe(level);
    expect(paragraph).toBe(CARDS_PARAGRAPH);
    expect(lines).toEqual(S10_LINES);
  });

  it.each<[string, StoredBaselineView]>([
    ["example S1", viewV()],
    ["example S2, with a paragraph about doubt", viewV({ loanAbsent: "no-balance" })],
    ["example S6, without part 4", viewNotImported()],
  ])(
    "is the last part of the source block, and the other parts are those of %s",
    async (_name, view) => {
      const plain = sourceBlock(await listPage(view));
      const root = await listPage(withCards(view, ...S10_CARDS));
      const block = sourceBlock(root);
      expect(childElements(block.element).at(-1)).toBe(cardsPart(root).element);
      expect({ ...block, element: null }).toEqual({
        ...plain,
        element: null,
        cards: S10_LINES.map(([, line]) => line),
      });
      // The elements before the part are those of the block without it: nothing is added or left out.
      const own = new Set([cardsPart(root).element, ...elements(cardsPart(root).element)]);
      const outside = elements(block.element).filter((e) => !own.has(e));
      expect(outside.map((e) => [e.tag, textContent(e)])).toEqual(
        elements(plain.element).map((e) => [e.tag, textContent(e)]),
      );
    },
  );

  it("two cards with the same nickname are both there, in their order and with their own data-card", async () => {
    const same = { ...firstCard({ owed: 100 }), accountId: "acc-100" };
    const { lines } = cardsPart(await listPage(withCards(viewV(), firstCard(), same)));
    expect(lines).toEqual([
      ["acc-101", `first card: you owe ${kr(250_000)}, balance fetched 2026-05-09`],
      ["acc-100", `first card: you owe ${kr(100)}, balance fetched 2026-05-09`],
    ]);
  });
});

describe("W142 a known balance has the words for its sign and an amount without - (examples S10 and S11)", () => {
  it.each<[number, string]>([
    [250_000, `you owe ${kr(250_000)}`],
    [1, `you owe ${kr(1)}`],
    [MAX, `you owe ${kr(MAX)}`],
    [0, `nothing is owed (${kr(0)})`],
    [-1, `the bank owes you ${kr(1)}`],
    [-3_000, `the bank owes you ${kr(3_000)}`],
    [-MAX, `the bank owes you ${kr(MAX)}`],
  ])("owed %i", async (owed, text) => {
    expect(await lineOf(firstCard({ owed }))).toBe(
      `first card: ${text}, balance fetched 2026-05-09`,
    );
  });
});

describe("W143 a balance that is not known", () => {
  it.each(REASONS)(
    "%s gives its text, with no kr, no day and no mark for old, also when oldBefore is far in the future",
    async (reason) => {
      for (const oldBefore of ["2026-03-26", "9999-12-31"]) {
        const line = await lineOf(unknownCard(reason), { days: 45, oldBefore });
        expect(line, oldBefore).toBe(`unknown card: ${REASON_TEXTS[reason]}`);
        expect(line, oldBefore).not.toMatch(/kr|\d|older than/);
      }
    },
  );
});

describe("W144 an old card balance (example S11)", () => {
  it.each<[string, string, string]>([
    ["the first day that is not old", "2026-03-26", ""],
    ["the first day that is old", "2026-03-25", ", older than 45 days"],
    ["a day in an earlier year", "2025-12-31", ", older than 45 days"],
  ])("%s", async (_name, day, mark) => {
    expect(await lineOf(firstCard({ day }))).toBe(
      `first card: you owe ${kr(250_000)}, balance fetched ${day}${mark}`,
    );
  });

  it("the day before which it is old, and the days in the mark, are those of the view", async () => {
    const age = { days: 10, oldBefore: "2026-01-01" };
    const line = (day: string): Promise<string> => lineOf(firstCard({ day }), age);
    expect(await line("2026-01-01")).toMatch(/, balance fetched 2026-01-01$/);
    expect(await line("2025-12-31")).toMatch(/, balance fetched 2025-12-31, older than 10 days$/);
  });

  it("a balance of 0 and one below 0 are marked old too", async () => {
    const day = "2026-03-25";
    expect(await lineOf(firstCard({ day, owed: 0 }))).toBe(
      `first card: nothing is owed (${kr(0)}), balance fetched ${day}, older than 45 days`,
    );
    expect(await lineOf(firstCard({ day, owed: -3_000 }))).toBe(
      `first card: the bank owes you ${kr(3_000)}, balance fetched ${day}, older than 45 days`,
    );
  });
});

describe("W145 a card off budget has text 3 at the end of its line, and one on budget never has it", () => {
  it.each<[string, (onBudget: boolean) => ShownCard, string]>([
    [
      "a known balance",
      (onBudget) => firstCard({ onBudget }),
      `first card: you owe ${kr(250_000)}, balance fetched 2026-05-09`,
    ],
    [
      "an old balance, after the mark",
      (onBudget) => firstCard({ onBudget, day: "2026-03-25" }),
      `first card: you owe ${kr(250_000)}, balance fetched 2026-03-25, older than 45 days`,
    ],
    ...REASONS.map((reason): [string, (onBudget: boolean) => ShownCard, string] => [
      reason,
      (onBudget) => unknownCard(reason, onBudget),
      `unknown card: ${REASON_TEXTS[reason]}`,
    ]),
  ])("%s", async (_name, card, line) => {
    expect(await lineOf(card(false))).toBe(`${line}${OFF_BUDGET}`);
    expect(await lineOf(card(true))).toBe(line);
  });
});
