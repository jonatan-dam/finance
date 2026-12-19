// T044 planner-web: the suggested amounts in the empty fields of the edits form (src/planner-web/SPEC.md
// § Scenario page, Layout, "Suggestion in an empty field"; criteria W76 and W77). A suggestion is an
// input's `placeholder`, never its `value`.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  elements,
  formTo,
  type HtmlElement,
  parsePage,
  textLines,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  type Fields,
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
  editsLines,
  expectedPlaceholders,
  placeholders,
  shownPage,
} from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addFixedCost, baselineB, changeA, m, nok, setRate } from "../../tests/helpers/planner.js";
import type { BudgetEdits, Change, Plan } from "../planner/index.js";

const LOAN = changeA({ id: "new-loan-1" });

/** Baseline B with an income that does not divide evenly, so that the suggestions have øre. */
const withOre = (): Plan => {
  const plan = baselineB();
  const [income] = plan.incomes;
  if (income === undefined) throw new Error("test setup: no income");
  return { ...plan, incomes: [{ ...income, amount: { kind: "net", monthly: m(4_000_777) } }] };
};

const ALL_LOCKED: BudgetEdits = {
  savings: m(612_345),
  categories: { "cat-food": m(1_000_050), "cat-transport": m(0), "cat-other": m(49) },
};

type Case = { changes?: readonly Change[]; edits?: BudgetEdits; plan?: Plan };
const CASES: readonly (readonly [string, Case])[] = [
  ["no changes and no edits", {}],
  ["an added loan: the scenario's amounts, not the baseline's", { changes: [LOAN] }],
  ["amounts with øre", { changes: [LOAN], plan: withOre() }],
  ["a shortfall", { changes: [addFixedCost(nok(30_000), "new-cost-1")] }],
  ["one category locked", { changes: [LOAN], edits: lockedFood(1_000_050) }],
  ["a category locked at 0 and savings open", { edits: lockedFood(0) }],
  ["savings locked at exactly the suggestion", { edits: { savings: nok(4_000) } }],
  ["every line locked", { edits: ALL_LOCKED }],
  ["no categories", { plan: baselineB({ categories: [] }) }],
];

// ---- W76 ----

describe("W76 an input has a suggestion exactly when its line is not edited", () => {
  it.each(CASES)("the placeholders and the empty values: %s", async (_name, { plan, ...over }) => {
    const { root, ev } = await shownPage(over, plan);
    const expected = expectedPlaceholders(ev);
    expect(placeholders(root)).toEqual(expected);
    for (const [name, { value }] of Object.entries(editsLines(root)))
      expect(value === "", name).toBe(expected[name] !== null);
    // No other input of the page has a placeholder.
    const all = elements(root).filter((e) => e.attrs.has("placeholder"));
    expect(all).toHaveLength(Object.values(expected).filter((text) => text !== null).length);
  });

  it("the suggestion is in whole kroner, nearest to the exact amount", async () => {
    const { root, ev } = await shownPage({}, withOre());
    expect(ev.scenario.budget.savings.amount, "test setup: an amount with øre").toBe(400_077);
    expect(editsLines(root).savings).toEqual({
      value: "",
      placeholder: `4${NBSP}001${NBSP}kr`,
    });
  });

  it("with a planner error no input has a placeholder, and a locked line keeps its value", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [setRate("debt-999", "5")], edits: lockedFood(1_000_050) });
    const root = await page(h, at(SCN), s);
    expect(editsLines(root)).toEqual({
      savings: { value: "", placeholder: null },
      "category.cat-food": { value: `10${NBSP}000,50`, placeholder: null },
      "category.cat-transport": { value: "", placeholder: null },
      "category.cat-other": { value: "", placeholder: null },
    });
    expect(elements(root).filter((e) => e.attrs.has("placeholder"))).toEqual([]);
  });

  it("the text above the form explains the suggestions", async () => {
    const { root } = await shownPage({ changes: [LOAN] });
    const lines = textLines(root);
    const at = lines.indexOf(
      "An amount you fill in is kept. An empty field follows the suggestion, shown in grey. Nothing is saved until you choose Save amounts.",
    );
    expect(at).toBeGreaterThan(lines.indexOf("Edit the budget"));
    expect(at).toBeLessThan(lines.indexOf("Your amount (kr)"));
  });
});

// ---- W77 ----

/** What a browser posts when the user changes nothing: each control's value. A placeholder is never posted. */
const asRendered = (root: HtmlElement): Fields =>
  Object.fromEntries(
    formTo(root, at(SCN, "/edits")).controls.map(({ name, value }) => [name, value]),
  );

describe("W77 posting the edits form as rendered changes nothing, and a refused post keeps the typed text", () => {
  it.each(CASES)("the stored scenario stays the same: %s", async (_name, { plan, ...over }) => {
    const { h, s, root } = await shownPage(over, plan);
    const before = h.repo.stored(SCN);
    expect((await post(h, at(SCN, "/edits"), asRendered(root), s)).status).toBe(303);
    const after = h.repo.stored(SCN);
    expect(after.revision, "the post was saved").toBe(before.revision + 1);
    expect(after.document).toEqual(before.document);
  });

  it("with every field empty the stored edits stay empty", async () => {
    const { h, s, root } = await shownPage({ changes: [LOAN] });
    expect(asRendered(root)).toEqual({
      csrf: s.csrf,
      revision: "1",
      savings: "",
      "category.cat-food": "",
      "category.cat-transport": "",
      "category.cat-other": "",
    });
    expect((await post(h, at(SCN, "/edits"), asRendered(root), s)).status).toBe(303);
    expect(h.repo.stored(SCN).document).toMatchObject({ edits: {} });
    expect(JSON.stringify(h.repo.stored(SCN).document)).not.toContain("cat-food");
  });

  it("after a refused post each input has the typed text, and only unlocked lines a suggestion", async () => {
    const { h, s, root, ev } = await shownPage({
      changes: [LOAN],
      edits: { categories: { "cat-food": nok(10_000), "cat-other": nok(3_000) } },
    });
    const typed = {
      savings: "4 500,5",
      "category.cat-food": "",
      "category.cat-transport": "12,345",
      "category.cat-other": "2 000",
    };
    const response = await post(h, at(SCN, "/edits"), { ...typed, revision: "1" }, s);
    expect(response.status).toBe(422);
    expect(h.repo.writes).toEqual([]);
    const refused = parsePage(response.body);
    const lines = editsLines(refused);
    expect(Object.fromEntries(Object.entries(lines).map(([k, { value }]) => [k, value]))).toEqual(
      typed,
    );
    // The suggestions are those of the stored scenario: none for the two locked lines, as before the post.
    expect(expectedPlaceholders(ev), "test setup").toMatchObject({
      "category.cat-food": null,
      "category.cat-other": null,
    });
    expect(placeholders(refused)).toEqual(expectedPlaceholders(ev));
    expect(placeholders(refused)).toEqual(placeholders(root));
  });
});
