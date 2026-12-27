// T044 planner-web: property tests for the three invariants marked (T044) in src/planner-web/SPEC.md §
// Invariants, over generated baselines, scenarios and options. The seed is fixed, so that the checks on how
// often a case came up give the same answer in every run. Every value is invented.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { formTo } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  differencePath,
  get,
  post,
  SCN,
  syntheticContext,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { ResultResponse } from "../../tests/helpers/planner-web-client.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  editsLines,
  expectedChecks,
  expectedFigures,
  expectedPlaceholders,
  FULL_TABLES,
  figuresOf,
  secondFigureRow,
  shownPage,
  summaryTexts,
} from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { caseArb, plannerData, unknownFactsArb } from "../../tests/helpers/planner.js";

const RUNS = { numRuns: 150, seed: 44 };

describe("(T044) every amount in the band is the whole-krone form of one planner field", () => {
  it("and equals the text for the same field in the evaluation rows", async () => {
    const rowsSeen = new Map<number, number>();
    await fc.assert(
      fc.asyncProperty(caseArb, async ({ plan, changes, edits, options }) => {
        const { h, s, root, ev } = await shownPage({ changes, edits }, plan, { options });
        const row = secondFigureRow(ev);
        rowsSeen.set(row, (rowsSeen.get(row) ?? 0) + 1);

        const figures = figuresOf(root);
        expect(figures).toEqual(expectedFigures(ev));

        const response = await get(h, at(SCN, "/evaluation"), s);
        const { rows } = JSON.parse(response.body) as ResultResponse;
        for (const { amount, difference } of figures) {
          const [path, text] = amount;
          const same = rows.find(({ key }) => `scenario.${key}` === path);
          expect(same?.scenario?.text, path).toBe(text);
          const change = rows.find(({ key }) => differencePath(key) === difference[0]);
          expect(change?.difference?.text, difference[0]).toBe(difference[1]);
        }
      }),
      RUNS,
    );
    expect([...rowsSeen.keys()].sort(), "every row of the second figure's table came up").toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });
});

describe("(T044) a suggestion is never a field's value", () => {
  it("posting the edits form as rendered leaves the stored edits unchanged", async () => {
    const seen = { open: 0, locked: 0 };
    await fc.assert(
      fc.asyncProperty(caseArb, async ({ plan, changes, edits, options }) => {
        const { h, s, root, ev } = await shownPage({ changes, edits }, plan, { options });
        const suggested = expectedPlaceholders(ev);
        for (const [name, { value, placeholder }] of Object.entries(editsLines(root))) {
          expect(placeholder, name).toBe(suggested[name]);
          expect(value === "", name).toBe(placeholder !== null);
          seen[placeholder === null ? "locked" : "open"] += 1;
        }
        const { controls } = formTo(root, at(SCN, "/edits"));
        const fields = Object.fromEntries(controls.map(({ name, value }) => [name, value]));
        const editsStored = () => {
          const { document } = h.repo.stored(SCN) as { document: { edits: typeof edits } };
          return { savings: document.edits.savings, categories: document.edits.categories ?? {} };
        };
        const before = editsStored();
        expect((await post(h, at(SCN, "/edits"), fields, s)).status).toBe(303);
        expect(editsStored()).toEqual(before);
      }),
      RUNS,
    );
    expect(seen.open).toBeGreaterThan(50);
    expect(seen.locked).toBeGreaterThan(50);
  });
});

describe("(T044) each lending check's status on each side is in the text of a summary", () => {
  it("also with unknown facts", async () => {
    const statuses = new Set<string>();
    await fc.assert(
      fc.asyncProperty(
        caseArb,
        unknownFactsArb,
        async ({ plan, changes, edits, options }, unknown) => {
          const context = { ...syntheticContext(), data: plannerData({ unknown }) };
          const { root, ev } = await shownPage({ changes, edits }, plan, { options, context });
          const checks = expectedChecks(ev);
          for (const c of [...ev.baseline.lending, ...ev.scenario.lending]) statuses.add(c.status);
          expect(summaryTexts(root)).toEqual([...FULL_TABLES, ...checks.map((c) => c.summary)]);
        },
      ),
      RUNS,
    );
    expect([...statuses].sort()).toEqual(["fail", "not-applicable", "pass", "unknown"]);
  });
});
