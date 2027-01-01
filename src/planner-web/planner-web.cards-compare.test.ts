// T176 planner-web: the card balances on the compare page, the note there, and escaping on both pages
// (src/planner-web/SPEC.md § Card balances; criteria W146, W147 and the first sentence of W149, example S12). View V is in
// tests/helpers/planner-web-stored.ts, and the cards are in tests/helpers/planner-web-cards.ts. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  elements,
  type HtmlElement,
  parsePage,
  readableText,
  textContent,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  cells,
  expectSafePage,
  get,
  type Harness,
  page,
  post,
  SCN,
  seed,
  type Session,
  signedIn,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CARDS_HEADING,
  CARDS_PARAGRAPH,
  cardsPart,
  firstCard,
  hasCards,
  S10_CARDS,
  S10_LINES,
  unknownCard,
  withCards,
} from "../../tests/helpers/planner-web-cards.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ancestors, childElements, only } from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BASELINE_ROUTES,
  type FakeStored,
  fakeStored,
  PROBLEM_LINES,
  sourceBlock,
  viewV,
  visit,
  withAttribute,
} from "../../tests/helpers/planner-web-stored.js";
import type { Change } from "../planner/index.js";
import type { ShownCard, StoredBaselineView } from "./types.js";

const FIRST = "The baseline is built from stored data and the baseline file.";
const BOTH = `${FIRST} Some of it is old, missing or in doubt. See "Where the baseline comes from" below.`;

type World = { readonly h: Harness; readonly s: Session; readonly stored: FakeStored };

/** A stored scenario on a baseline from stored data. */
async function world(
  view: StoredBaselineView,
  over: Parameters<typeof seed>[1] = {},
): Promise<World> {
  const stored = fakeStored(view);
  const { h, s } = await signedIn({ stored: stored.source });
  seed(h, over);
  return { h, s, stored };
}
const compare = ({ h, s }: World): Promise<HtmlElement> => page(h, at(SCN), s);

describe("W146 the part on the compare page", () => {
  const WITH_CARDS = withCards(viewV(), ...S10_CARDS);

  /** The part of S10, last in the source block, inside the closed `details` "Sources of the baseline". */
  function expectPart(root: HtmlElement): void {
    const { element, heading, paragraph, lines } = cardsPart(root);
    expect(textContent(heading)).toBe(CARDS_HEADING);
    expect(paragraph).toBe(CARDS_PARAGRAPH);
    expect(lines).toEqual(S10_LINES);
    const block = sourceBlock(root).element;
    expect(childElements(block).at(-1)).toBe(element);
    const details = only(
      ancestors(element).filter(({ tag }) => tag === "details"),
      "details around the part",
    );
    expect(details.attrs.has("open")).toBe(false);
    expect(elements(details, "summary").map(textContent)).toEqual(["Sources of the baseline"]);
  }

  it("with an evaluation it is the part of the list page", async () => {
    const w = await world(WITH_CARDS);
    const root = await compare(w);
    expect(cells(root)).not.toEqual({});
    expectPart(root);
    const onList = cardsPart(await page(w.h, "/", w.s));
    expect(cardsPart(root).heading.tag).toBe(onList.heading.tag);
    expect(cardsPart(root).lines).toEqual(onList.lines);
  });

  it("with a planner error", async () => {
    const changes: readonly Change[] = [{ kind: "remove-debt", debtId: "debt-999" }];
    const root = await compare(await world(WITH_CARDS, { changes }));
    expect(readableText(root)).toContain("unknown-reference");
    expect(cells(root)).toEqual({});
    expectPart(root);
  });

  it.each([
    ["edits", "/edits", { savings: "-1", revision: "1" }],
    ["rename", "/rename", { name: "", revision: "1" }],
  ] as const)("after a refused write (422), %s", async (_name, rest, fields) => {
    const { h, s } = await world(WITH_CARDS);
    const response = await post(h, at(SCN, rest), fields, s);
    expect(response.status).toBe(422);
    expectPart(parsePage(response.body));
  });

  it("with each baseline error, card-balance included, no page has it", async () => {
    const w = await world(WITH_CARDS);
    expectPart(await compare(w));
    const parts = PROBLEM_LINES.map(([problem]) => ("part" in problem ? problem.part : null));
    expect(parts).toContain("card-balance");
    let pages = 0;
    for (const [problem, line] of PROBLEM_LINES) {
      w.stored.answer = problem;
      for (const route of BASELINE_ROUTES) {
        const { body, headers } = await visit(w.h, w.s, route);
        expect(body, `${line}: ${route[0]}`).not.toContain("data-card");
        if (!(headers["content-type"] ?? "").startsWith("text/html")) continue;
        pages += 1;
        const root = parsePage(body);
        expect(readableText(root), route[0]).toContain(line);
        expect(hasCards(root), `${line}: ${route[0]}`).toBe(false);
      }
    }
    // The list, the compare page, a change form and the two refused writes.
    expect(pages).toBe(5 * PROBLEM_LINES.length);
  });

  it("no other page has it", async () => {
    const { h, s } = await world(WITH_CARDS);
    expectPart(await page(h, at(SCN), s));
    for (const rest of ["/delete", "/changes/new?kind=add-loan"])
      expect(hasCards(await page(h, at(SCN, rest), s)), rest).toBe(false);
  });
});

describe("W147 the note on the compare page (example S12)", () => {
  const CASES: readonly (readonly [string, ShownCard])[] = [
    ["an old balance", firstCard({ day: "2026-03-25" })],
    ["a balance not known, not-configured", unknownCard("not-configured")],
    ["a balance not known, balance-includes-pending", unknownCard("balance-includes-pending")],
    ["a balance not known, no-balance", unknownCard("no-balance")],
    ["the sixth card of S10, not known and off budget", unknownCard("no-balance", false)],
    ["a card off budget", firstCard({ onBudget: false })],
  ];

  /** The text of the note, on a page that is seen to show the card. */
  async function noteWith(view: StoredBaselineView, card: ShownCard): Promise<string> {
    const root = await compare(await world(withCards(view, card)));
    expect(cardsPart(root).lines.map(([id]) => id)).toEqual([card.accountId]);
    return textContent(only(withAttribute(root, "data-baseline-note"), "note"));
  }

  it.each(CASES)("%s alone on view V gives only the first sentence", async (_name, card) => {
    expect(await noteWith(viewV(), card)).toBe(FIRST);
  });

  it.each(CASES)("%s with example S2 gives both sentences", async (_name, card) => {
    expect(await noteWith(viewV({ loanAbsent: "no-balance" }), card)).toBe(BOTH);
  });
});

describe("W149 escaping", () => {
  it("a nickname and an id with <>&\"' are escaped on both pages, for each kind of card", async () => {
    const evil = (tag: string): string => `<b ${tag}="x">&amp;'${tag}'</b>`;
    const cards: readonly ShownCard[] = [
      { ...firstCard(), accountId: evil("known-id"), label: evil("known") },
      { ...unknownCard("no-balance"), accountId: evil("unknown-id"), label: evil("unknown") },
    ];
    const { h, s } = await world(withCards(viewV(), ...cards));
    for (const target of ["/", at(SCN)]) {
      const { status, body } = await get(h, target, s);
      expect(status, target).toBe(200);
      expectSafePage(body, target);
      expect(body, target).not.toMatch(/<b (?:un)?known/);
      const { lines } = cardsPart(parsePage(body));
      expect(lines.map(([id]) => id)).toEqual([evil("known-id"), evil("unknown-id")]);
      expect(lines[0]?.[1].startsWith(`${evil("known")}: you owe `), target).toBe(true);
      expect(lines[1]?.[1].startsWith(`${evil("unknown")}: balance not known, `), target).toBe(
        true,
      );
    }
  });
});
