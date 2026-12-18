// T044 planner-web: the synthetic examples V1 to V3 and V8 to V11 of src/planner-web/SPEC.md § Synthetic
// examples, Scenario page layout, with the amounts written out. V4 to V7 are about the second figure only
// and are in planner-web.layout.test.ts (W74), next to the same figure of V1 and V3.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  elements,
  formsTo,
  type HtmlElement,
  parsePage,
  readableText,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  cells,
  lockedFood,
  NBSP,
  page,
  post,
  SCN,
  seed,
  signedIn,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  byClass,
  editsLines,
  figuresOf,
  headings,
  only,
  placeholders,
  shownPage,
  summaryElements,
  summaryTexts,
  trimmed,
} from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addFixedCost, changeA, m, nok, setRate } from "../../tests/helpers/planner.js";

const LOAN = changeA({ id: "new-loan-1" });

/** An amount as the SPEC's table writes it, with U+00A0 for each space. */
const text = (amount: string): string => amount.replaceAll(" ", NBSP);

/** The band as [heading, amount, difference], with every space as U+0020 to read like the SPEC's table. */
const band = (root: HtmlElement): string[][] =>
  figuresOf(root).map(({ heading, amount, difference }) =>
    [heading, amount[1], difference[1]].map((t) => t.replaceAll(NBSP, " ")),
  );

describe("examples of the scenario page layout (T044)", () => {
  it("V1 baseline B with change A", async () => {
    const { root } = await shownPage({ changes: [LOAN] });
    expect(band(root)).toEqual([
      ["Available", "25 000 kr", "-2 000 kr"],
      ["Not allocated", "0 kr", "No change"],
      ["Income after tax", "40 000 kr", "No change"],
      ["Fixed costs", "12 000 kr", "No change"],
      ["Debt costs", "3 000 kr", "+2 000 kr"],
    ]);
    expect(placeholders(root)).toEqual({
      savings: text("4 000 kr"),
      "category.cat-food": text("12 600 kr"),
      "category.cat-transport": text("4 200 kr"),
      "category.cat-other": text("4 200 kr"),
    });
  });

  it("V2 V1 with food locked at 10 000,50", async () => {
    const { root } = await shownPage({ changes: [LOAN], edits: lockedFood(1_000_050) });
    expect(editsLines(root)).toMatchObject({
      "category.cat-food": { value: text("10 000,50"), placeholder: null },
      "category.cat-transport": { value: "", placeholder: text("5 500 kr") },
      "category.cat-other": { value: "", placeholder: text("5 500 kr") },
    });
  });

  it("V3 change A and a fixed cost of 30 000: a shortfall", async () => {
    const { root } = await shownPage({
      changes: [LOAN, addFixedCost(nok(30_000), "new-cost-1")],
    });
    expect(band(root)).toEqual([
      ["Available", "-5 000 kr", "-32 000 kr"],
      ["Shortfall", "5 000 kr", "+5 000 kr"],
      ["Income after tax", "40 000 kr", "No change"],
      ["Fixed costs", "42 000 kr", "+30 000 kr"],
      ["Debt costs", "3 000 kr", "+2 000 kr"],
    ]);
    expect(Object.values(placeholders(root))).toEqual(Array(4).fill(text("0 kr")));
  });

  it("V8 a fixed cost that rises by 30 øre", async () => {
    const { root } = await shownPage({
      changes: [{ kind: "set-fixed-cost", fixedCostId: "fc-insurance", monthly: m(200_030) }],
    });
    expect(band(root)).toEqual([
      ["Available", "27 000 kr", "Under 1 kr"],
      ["Not allocated", "0 kr", "No change"],
      ["Income after tax", "40 000 kr", "No change"],
      ["Fixed costs", "12 000 kr", "Under 1 kr"],
      ["Debt costs", "1 000 kr", "No change"],
    ]);
    expect(cells(root)).toMatchObject({
      "difference.fixedCostsTotal": text("+0,30 kr"),
      "difference.available": text("-0,30 kr"),
    });
  });

  it("V9 food locked at 10 000, and a refused post with savings x and the rest empty", async () => {
    const { h, s, root } = await shownPage({ edits: lockedFood(1_000_000) });
    const fields = {
      savings: "x",
      "category.cat-food": "",
      "category.cat-transport": "",
      "category.cat-other": "",
      revision: "1",
    };
    const response = await post(h, at(SCN, "/edits"), fields, s);
    expect(response.status).toBe(422);
    expect(h.repo.writes).toEqual([]);
    const refused = parsePage(response.body);
    expect(editsLines(refused)).toMatchObject({
      savings: { value: "x", placeholder: text("4 000 kr") },
      "category.cat-food": { value: "", placeholder: null },
    });
    expect(figuresOf(refused)).toEqual(figuresOf(root));
  });

  it("V10 a stored change for a debt that is not there (X17's scenario)", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [setRate("debt-999", "5")] });
    const root = await page(h, at(SCN), s);
    expect(summaryElements(root)).toEqual([]);
    expect(elements(root, "details")).toEqual([]);
    expect(elements(root).filter((e) => e.attrs.has("placeholder"))).toEqual([]);
    expect(formsTo(root, at(SCN, "/edits"))).toHaveLength(1);
    const error = only(byClass(root, "errors"), "error");
    expect(readableText(error)).toContain("unknown-reference");
    const changes = only(
      headings(root).filter((e) => trimmed(e) === "Changes"),
      "heading Changes",
    );
    const all = elements(root);
    expect(all.indexOf(error)).toBeLessThan(all.indexOf(changes));
  });

  it("V11 change A and a fixed cost of 20 000: a failed stress test in a closed section", async () => {
    const { root } = await shownPage({
      changes: [LOAN, addFixedCost(nok(20_000), "new-cost-1")],
    });
    // The words, without the badges' symbols (amended by T045).
    expect(summaryTexts(root)).toContain("stress-test. Baseline: Pass. Scenario: Fail.");
    expect(summaryTexts(root)).toContain("loan-to-value: new-loan-1. Scenario: Pass.");
    expect(elements(root, "details").filter((e) => e.attrs.has("open"))).toEqual([]);
  });
});
