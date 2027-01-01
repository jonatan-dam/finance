// T176 planner-web: the two invariants marked T175 (src/planner-web/SPEC.md § Invariants; criterion W150), and what W149
// says about the types and the log. The exports of index.ts and the imports of src/planner-baseline (also W149) are
// tested in planner-web.exports.test.ts and planner-web.stored-properties.test.ts, and stderr in
// planner-web.cards-startup.test.ts. Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { HtmlElement } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { at, get, kr, page, SCN, seed, signedIn } from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  cardsPart,
  firstCard,
  hasCards,
  REASON_TEXTS,
  REASONS,
  unknownCard,
  withCards,
} from "../../tests/helpers/planner-web-cards.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BASELINE_ROUTES,
  fakeStored,
  routesNamed,
  sourceBlock,
  viewOf,
  viewV,
  visit,
} from "../../tests/helpers/planner-web-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { build, m } from "../../tests/helpers/stored-baseline.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { worldArb } from "../../tests/helpers/stored-baseline-worlds.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";
import type { ShownCard, StoredBaselineView } from "./types.js";

const PROPERTY_TIMEOUT_MS = 60_000;
const TYPE_TIMEOUT_MS = 60_000;

// ---- Generators ----

const MAX = Number.MAX_SAFE_INTEGER;
const labelArb = fc.constantFrom("example card", "example card", "other card", `<b>&amp;"'`, "1");
const owedArb = fc.oneof(
  fc.constantFrom(0, 0, 1, -1, MAX, -MAX),
  fc.integer({ min: -10_000_000, max: 10_000_000 }),
  fc.maxSafeInteger(),
);
/** Around `oldBefore` of view V, 2026-03-26, and up to its today. */
const dayArb = fc.constantFrom(
  "2025-12-31",
  "2026-03-25",
  "2026-03-26",
  "2026-03-27",
  "2026-05-10",
);

const cardArb: fc.Arbitrary<ShownCard> = fc
  .record({
    accountId: fc.nat({ max: 99 }).map((n) => `acc-${String(n)}`),
    label: labelArb,
    onBudget: fc.boolean(),
    balance: fc.oneof(
      { weight: 2, arbitrary: fc.record({ day: dayArb, owed: owedArb }) },
      { weight: 1, arbitrary: fc.constantFrom(...REASONS) },
    ),
  })
  .map(({ balance, ...card }) =>
    typeof balance === "string"
      ? { ...card, kind: "unknown", reason: balance }
      : { ...card, kind: "balance", day: balance.day, owed: m(balance.owed) },
  );

/** 0 to 6 cards of every kind. As in the config, no id is there twice; a nickname can be. */
const cardsArb = fc.uniqueArray(cardArb, {
  maxLength: 6,
  size: "max",
  selector: ({ accountId }) => accountId,
});

/** View V or the view of another baseline that can be built. */
const viewArb: fc.Arbitrary<StoredBaselineView> = fc.oneof(
  { weight: 1, arbitrary: fc.constant(viewV()) },
  { weight: 3, arbitrary: worldArb().map((input) => viewOf(build(input), input.config)) },
);

// ---- Comparing pages ----

type Tree = readonly [
  tag: string,
  attrs: readonly (readonly [string, string])[],
  children: readonly (Tree | string)[],
];

/** Everything of a page but the part with the cards, and but spaces and line breaks between elements. */
const outsideCards = ({ tag, attrs, children }: HtmlElement): Tree => [
  tag,
  [...attrs],
  children.flatMap((child): (Tree | string)[] => {
    if (typeof child === "string") return /^[ \n]*$/.test(child) ? [] : [child];
    return child.attrs.has("data-baseline-cards") ? [] : [outsideCards(child)];
  }),
];

describe("W150 (T175) invariants", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("one data-card line per entry of cards, in its order; the part is there exactly when cards is not empty; an amount and a day only when known", async () => {
    const stored = fakeStored();
    const { h, s } = await signedIn({ stored: stored.source });
    seed(h);
    const seen = { empty: 0, six: 0, above: 0, zero: 0, below: 0, old: 0, offBudget: 0 };
    const reasons = { "not-configured": 0, "balance-includes-pending": 0, "no-balance": 0 };
    await fc.assert(
      fc.asyncProperty(
        viewArb,
        cardsArb,
        fc.constantFrom("/", at(SCN)),
        async (view, cards, target) => {
          stored.answer = withCards(view, ...cards);
          const root = await page(h, target, s);
          const block = sourceBlock(root);
          expect(block.rows).toHaveLength(view.items.length);
          if (cards.length === 0) {
            seen.empty += 1;
            expect(hasCards(root)).toBe(false);
            return;
          }
          if (cards.length === 6) seen.six += 1;
          const { lines } = cardsPart(root);
          expect(lines.map(([id]) => id)).toEqual(cards.map(({ accountId }) => accountId));
          for (const [i, card] of cards.entries()) {
            const line = lines[i]?.[1] ?? "";
            const start = `${card.label}: `;
            expect(line.startsWith(start), line).toBe(true);
            const text = line.slice(start.length);
            if (!card.onBudget) seen.offBudget += 1;
            if (card.kind === "unknown") {
              reasons[card.reason] += 1;
              expect(text.startsWith(REASON_TEXTS[card.reason]), line).toBe(true);
              expect(text).not.toMatch(/kr|\d/);
              continue;
            }
            seen[card.owed > 0 ? "above" : card.owed < 0 ? "below" : "zero"] += 1;
            if (card.day < "2026-03-26") seen.old += 1;
            // The one amount is the exact one without a sign, and the one day is that of the balance.
            const amount = kr(Math.abs(card.owed));
            expect(text.split(amount), line).toHaveLength(2);
            expect(text).not.toContain(`-${amount}`);
            expect(text.split("kr"), line).toHaveLength(2);
            expect(text.match(/\d{4}-\d{2}-\d{2}/g), line).toEqual([card.day]);
          }
        },
      ),
      { numRuns: 150, seed: 176 },
    );
    for (const [kind, count] of Object.entries({ ...seen, ...reasons }))
      expect(count, kind).toBeGreaterThan(0);
  });

  it("with any two lists of cards both pages are the same outside the part, and the JSON answers are the same", async () => {
    const JSON_ROUTES = routesNamed("evaluation", "preview-edits", "preview-change");
    const stored = fakeStored();
    const { h, s } = await signedIn({ stored: stored.source });
    seed(h);
    const answers = async (view: StoredBaselineView, cards: readonly ShownCard[]) => {
      stored.answer = withCards(view, ...cards);
      const pages = [await page(h, "/", s), await page(h, at(SCN), s)];
      // The two lists are really on the pages, so that a difference could be seen.
      for (const root of pages)
        expect(hasCards(root) ? cardsPart(root).lines.length : 0).toBe(cards.length);
      const json: (readonly [status: number, body: string])[] = [];
      for (const route of JSON_ROUTES) {
        const { status, body } = await visit(h, s, route);
        json.push([status, body]);
      }
      return { pages: pages.map(outsideCards), json };
    };
    const seen = { one: 0, both: 0, result: 0 };
    await fc.assert(
      fc.asyncProperty(viewArb, cardsArb, cardsArb, async (view, first, second) => {
        const a = await answers(view, first);
        const b = await answers(view, second);
        expect(b).toEqual(a);
        if (first.length > 0 && second.length > 0) seen.both += 1;
        else if (first.length > 0 || second.length > 0) seen.one += 1;
        if (a.json.every(([, body]) => (JSON.parse(body) as { kind: string }).kind === "result"))
          seen.result += 1;
      }),
      { numRuns: 80, seed: 176 },
    );
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(5);
  });
});

describe("W149 the types and the log", () => {
  it(
    "cards is a required readonly list of ShownCard, and CardBalance is mutually assignable with that of src/planner-baseline",
    () => {
      const errorsOf = (check: string): string[] =>
        typeErrors(
          "src/planner-web/w149-type-check.virtual.ts",
          `import type * as plannerBaseline from "../planner-baseline/index.js";
           import type * as own from "./types.js";
           type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
           type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
           ${check}
           export {};`,
        );
      // The same check on another type is refused, so an answer without errors means something.
      expect(errorsOf(`const no: Same<own.CardBalance, own.Month> = true;`)).not.toEqual([]);
      expect(
        errorsOf(`const cards: Equal<
          Pick<own.StoredBaselineView, "cards">,
          { readonly cards: readonly own.ShownCard[] }
        > = true;`),
        "cards",
      ).toEqual([]);
      expect(
        errorsOf(`const same: Same<own.CardBalance, plannerBaseline.CardBalance> = true;`),
        "CardBalance",
      ).toEqual([]);
    },
    TYPE_TIMEOUT_MS,
  );

  it("no nickname, id, day or amount of a card is in a log entry", async () => {
    const cards: readonly ShownCard[] = [
      { ...firstCard({ owed: 7_654_321, day: "2026-03-25" }), accountId: "cardmarker-1" },
      { ...firstCard({ owed: -7_654_321 }), accountId: "cardmarker-2" },
      { ...unknownCard("no-balance", false), accountId: "cardmarker-3" },
    ].map((card, i) => ({ ...card, label: `cardmarker name ${String(i)}` }));
    const stored = fakeStored(withCards(viewV(), ...cards));
    const { h, s } = await signedIn({ stored: stored.source });
    seed(h);
    const { body } = await get(h, "/", s);
    for (const shown of [
      ...["cardmarker-1", "cardmarker-2", "cardmarker-3", "cardmarker name 0"],
      ...["cardmarker name 1", "cardmarker name 2", kr(7_654_321), "2026-03-25", "2026-05-09"],
    ])
      expect(body, "the page shows it").toContain(shown);
    for (const route of BASELINE_ROUTES) await visit(h, s, route);
    stored.answer = { kind: "stored-invalid", part: "card-balance", id: "cardmarker-1" };
    expect((await get(h, "/", s)).body).toContain("(card balance of cardmarker-1)");
    for (const route of BASELINE_ROUTES) await visit(h, s, route);

    expect(h.logs.length).toBeGreaterThan(2 * BASELINE_ROUTES.length);
    for (const entry of h.logs) {
      expect(Object.keys(entry).sort()).toEqual(["event", "method", "route", "status"]);
      // The last two parts are an amount in øre and one as the page writes it.
      expect(JSON.stringify(entry)).not.toMatch(/cardmarker|\d{4}-\d{2}|\d{4,}|\d\s\d{3}/);
    }
  });
});
