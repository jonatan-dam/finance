// T045 planner-web: the synthetic examples U1 to U10 of src/planner-web/SPEC.md § Synthetic examples, Bars
// and badges, with every text and position written out. Baseline B with the planner's synthetic options and
// lending facts; every value is invented.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { elements, type HtmlElement } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { at, NBSP, page, SCN, seed, signedIn } from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  badgeOf,
  barElements,
  barPath,
  checksOf,
  drawingOf,
  rowsOf,
} from "../../tests/helpers/planner-web-bars.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  byClass,
  only,
  shownPage,
  summaryOf,
  trimmed,
} from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addFixedCost,
  baselineB,
  changeA,
  changeO,
  LENDING_FACTS,
  nok,
  plannerData,
  setRate,
} from "../../tests/helpers/planner.js";

const LOAN = changeA({ id: "new-loan-1" });
const STRESS = "lending.stress-test";
const INCOME = "lending.debt-to-income";
const VALUE = "lending.loan-to-value.new-loan-1";

/** A bar as the SPEC's table gives it, `x` + `width`; null without an `svg`. */
const span = (element: HtmlElement): string | null => {
  const drawing = drawingOf(element);
  return drawing === null ? null : `${drawing.x} + ${drawing.width}`;
};

/** The budget rows as heading, baseline bar and scenario bar. */
const budget = (root: HtmlElement): (string | null)[][] =>
  rowsOf(root).map(({ heading, bars }) => [heading, ...bars.map(span)]);

/** The text of one bar, with U+0020 for each space to read like the SPEC's table. */
const textOf = (root: HtmlElement, path: string): string =>
  trimmed(barOf(root, path)).replaceAll(NBSP, " ");

const barOf = (root: HtmlElement, path: string): HtmlElement =>
  only(
    barElements(root).filter((e) => barPath(e) === path),
    path,
  );

/** One side of a check: its text, its bar and the positions of its axis line and its limit line. */
const lending = (root: HtmlElement, path: string) => ({
  text: textOf(root, path),
  bar: span(barOf(root, path)),
  axis: drawingOf(barOf(root, path))?.axis ?? null,
  limit: drawingOf(barOf(root, path))?.limit ?? null,
});

/** The words of the badges of each check, by the first word of its summary. */
const badges = (root: HtmlElement): Record<string, string[]> =>
  Object.fromEntries(
    checksOf(root).map(({ summary, details }) => [
      summary.split(/[.:]/)[0] ?? "",
      byClass(summaryOf(details), "badge").map((e) => badgeOf(e)[3]),
    ]),
  );

const U1_ROWS = [
  ["Fixed costs", "0% + 87%", "0% + 87%"],
  ["Debt costs", "0% + 7.2%", "0% + 21.7%"],
  ["Savings", "0% + 29%", "0% + 29%"],
  ["category cat-food", "0% + 100%", "0% + 91.3%"],
  ["category cat-transport", "0% + 33.3%", "0% + 30.4%"],
  ["category cat-other", "0% + 33.3%", "0% + 30.4%"],
];

describe("examples of the bars and badges (T045)", () => {
  it("U1 baseline B with change A: the budget bars", async () => {
    const { root } = await shownPage({ changes: [LOAN] });
    expect(budget(root)).toEqual(U1_ROWS);
    expect(textOf(root, "scenario.debtCostsTotal")).toBe("Scenario: 3 000 kr");
    expect(textOf(root, "baseline.budget.categories.cat-food.amount")).toBe("Baseline: 13 800 kr");
  });

  it("U2 change A and a fixed cost of 30 000: a shortfall", async () => {
    const { root } = await shownPage({
      changes: [LOAN, addFixedCost(nok(30_000), "new-cost-1")],
    });
    const rows = budget(root);
    expect(rows.slice(0, 3)).toEqual([
      ["Fixed costs", "0% + 28.6%", "0% + 100%"],
      ["Debt costs", "0% + 2.4%", "0% + 7.1%"],
      ["Savings", "0% + 9.5%", "0% + 0%"],
    ]);
    expect(rows.at(-1)).toEqual(["Shortfall", "0% + 0%", "0% + 11.9%"]);
    expect(rows.map(([heading]) => heading)).not.toContain("Not allocated");
    expect(textOf(root, "baseline.budget.shortfall")).toBe("Baseline: 0 kr");
    expect(textOf(root, "scenario.budget.shortfall")).toBe("Scenario: 5 000 kr");
  });

  it("U3 no categories, change A: money not allocated", async () => {
    const { root } = await shownPage({ changes: [LOAN] }, baselineB({ categories: [] }));
    const rows = budget(root);
    expect(rows.at(-1)).toEqual(["Not allocated", "0% + 100%", "0% + 91.3%"]);
    expect(rows.map(([heading]) => heading)).not.toContain("Shortfall");
  });

  it("U4 change A and a fixed cost of 20 000: a stress test that fails", async () => {
    const { root } = await shownPage({
      changes: [LOAN, addFixedCost(nok(20_000), "new-cost-1")],
    });
    expect(lending(root, `baseline.${STRESS}`)).toEqual({
      text: "Baseline: 16 200 kr left, limit: at least 0 kr",
      bar: "37.7% + 62.3%",
      axis: "37.7%",
      limit: "37.7%",
    });
    expect(lending(root, `scenario.${STRESS}`)).toEqual({
      text: "Scenario: -9 800 kr left, limit: at least 0 kr",
      bar: "0% + 37.7%",
      axis: "37.7%",
      limit: "37.7%",
    });
    expect(badges(root)["stress-test"]).toEqual(["Pass", "Fail"]);
  });

  it("U5 change A: debt to income on both sides, loan to value in the scenario only", async () => {
    const { root } = await shownPage({ changes: [LOAN] });
    expect(lending(root, `baseline.${INCOME}`)).toMatchObject({ bar: "0% + 3%", limit: "100%" });
    expect(lending(root, `scenario.${INCOME}`)).toEqual({
      text: "Scenario: 720 000 kr, limit: at most 4 000 000 kr",
      bar: "0% + 18%",
      axis: "0%",
      limit: "100%",
    });
    expect(lending(root, `scenario.${VALUE}`)).toMatchObject({ bar: "0% + 100%", limit: "100%" });
    expect(barElements(root).map(barPath)).not.toContain(`baseline.${VALUE}`);
    expect(badges(root)["loan-to-value"]).toEqual(["Pass"]);
  });

  it("U6 change A with other secured debt of 100 000: a loan to value that fails", async () => {
    const { root } = await shownPage({
      changes: [changeA({ id: "new-loan-1", otherSecuredDebt: nok(100_000) })],
    });
    expect(lending(root, `scenario.${VALUE}`)).toEqual({
      text: "Scenario: 700 000 kr, limit: at most 600 000 kr",
      bar: "0% + 100%",
      axis: "0%",
      limit: "85.7%",
    });
    expect(badges(root)["loan-to-value"]).toEqual(["Fail"]);
  });

  it("U7 change A without a property value, and change O: sides without amounts", async () => {
    const { root } = await shownPage({
      changes: [changeA({ id: "new-loan-1", propertyValue: null }), changeO()],
    });
    const nothingDrawn = { bar: null, axis: null, limit: null };
    expect(lending(root, `scenario.${STRESS}`)).toEqual({
      text: "Scenario: no amounts, the monthly cost of other debt is unknown",
      ...nothingDrawn,
    });
    expect(lending(root, `baseline.${STRESS}`)).toMatchObject({ bar: "0% + 100%", limit: "0%" });
    expect(lending(root, `scenario.${VALUE}`)).toEqual({
      text: "Scenario: no amounts, no property value is entered",
      ...nothingDrawn,
    });
    expect(badges(root)).toMatchObject({
      "stress-test": ["Pass", "Unknown"],
      "loan-to-value": ["Not applicable"],
    });
  });

  it("U8 change A with every lending fact unknown", async () => {
    const context = { data: plannerData({ unknown: LENDING_FACTS }), withholdingRules: null };
    const { root } = await shownPage({ changes: [LOAN] }, baselineB(), { context });
    expect(badges(root)).toEqual({
      "stress-test": ["Unknown", "Unknown"],
      "debt-to-income": ["Unknown", "Unknown"],
      "loan-to-value": ["Unknown"],
    });
    const bars = checksOf(root).flatMap((check) => check.bars);
    expect(bars).toHaveLength(5);
    for (const bar of bars) {
      expect(trimmed(bar)).toMatch(/: no amounts, a value from the lending rules is unknown$/);
      expect(elements(bar, "svg")).toEqual([]);
    }
    expect(budget(root)).toEqual(U1_ROWS);
  });

  it("U9 no borrowers and no changes: debt to income is not applicable", async () => {
    const { root } = await shownPage({}, baselineB({ borrowers: [] }));
    expect(badges(root)["debt-to-income"]).toEqual(["Not applicable", "Not applicable"]);
    const reason = "no amounts, no borrower is entered";
    expect(textOf(root, `baseline.${INCOME}`)).toBe(`Baseline: ${reason}`);
    expect(textOf(root, `scenario.${INCOME}`)).toBe(`Scenario: ${reason}`);
  });

  it("U10 a stored change for a debt that is not there (X17's scenario)", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [setRate("debt-999", "5")] });
    const root = await page(h, at(SCN), s);
    expect(byClass(root, "errors"), "test setup").toHaveLength(1);
    expect(barElements(root)).toEqual([]);
    expect(byClass(root, "badge")).toEqual([]);
    expect(elements(root, "svg")).toEqual([]);
  });
});
