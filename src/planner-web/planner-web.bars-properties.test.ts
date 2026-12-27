// T045 planner-web: property tests for the invariants marked (T045) in src/planner-web/SPEC.md §
// Invariants, over generated baselines, scenarios, options and unknown lending facts. The seed is fixed, so
// that the checks on how often a case came up give the same answer in every run. Every value is invented.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { textContent } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { syntheticContext } from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  badgeOf,
  barElements,
  barText,
  checksOf,
  drawings,
  expectedBars,
  expectedLending,
  expectedRows,
  SIDES,
} from "../../tests/helpers/planner-web-bars.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  byClass,
  expectedChecks,
  type Shown,
  shownPage,
  STATUS_WORDS,
  summaryOf,
} from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { caseArb, plannerData, unknownFactsArb } from "../../tests/helpers/planner.js";

const RUNS = { numRuns: 150, seed: 45 };

/** Runs `check` on the compare page of every generated case. */
const forEveryPage = (check: (shown: Shown) => void): Promise<void> =>
  fc.assert(
    fc.asyncProperty(
      caseArb,
      unknownFactsArb,
      async ({ plan, changes, edits, options }, unknown) => {
        const context = { ...syntheticContext(), data: plannerData({ unknown }) };
        check(await shownPage({ changes, edits }, plan, { options, context }));
      },
    ),
    RUNS,
  );

/** A position in per cent as tenths, so that sums are exact. */
const tenths = (position: string): number => Math.round(Number(position.replace("%", "")) * 10);

describe("(T045) the texts of the bars come from the planner, never from the geometry", () => {
  it("every amount is the whole-krone form of one planner field, and no position is in a text", async () => {
    const seen = { left: 0, short: 0, negative: 0 };
    await forEveryPage(({ root, ev }) => {
      const expected = expectedBars(ev);
      expect(barElements(root).map(barText)).toEqual(
        expected.map(({ path, text }) => [path, text]),
      );
      expect(textContent(root)).not.toMatch(/\d%/);
      if (expected.some(({ path }) => path.endsWith(".unallocated"))) seen.left += 1;
      if (expected.some(({ path }) => path.endsWith(".shortfall"))) seen.short += 1;
      if (expected.some(({ amount }) => amount !== null && amount < 0)) seen.negative += 1;
    });
    for (const [name, times] of Object.entries(seen))
      expect(times, `pages with ${name}`).toBeGreaterThan(10);
  });
});

describe("(T045) every bar is inside its scale, in the order of the amounts", () => {
  it("from 0 to 100 per cent; a larger value never ends further left, and equal values give equal bars", async () => {
    let compared = 0;
    await forEveryPage(({ root, ev }) => {
      const drawn = drawings(root);
      const budget = expectedRows(ev).flatMap(({ bars }) => bars);
      for (const scale of [budget, ...expectedLending(ev).map(({ bars }) => bars)]) {
        const bars = scale.flatMap(({ path, amount }) => {
          const drawing = drawn[path] ?? null;
          if (amount === null || drawing === null) return [];
          const from = tenths(drawing.x);
          const to = from + tenths(drawing.width);
          expect(from, path).toBeGreaterThanOrEqual(0);
          expect(to, path).toBeLessThanOrEqual(1000);
          // A bar runs from 0 to its value, so a negative one ends at its left edge.
          return [{ path, amount, drawing, end: amount < 0 ? from : to }];
        });
        expect(bars).toHaveLength(scale.filter(({ amount }) => amount !== null).length);
        const sorted = bars.toSorted((a, b) => a.amount - b.amount);
        for (const [i, b] of sorted.entries()) {
          const a = sorted[i - 1];
          if (a === undefined) continue;
          compared += 1;
          expect(b.end, `${a.path} and ${b.path}`).toBeGreaterThanOrEqual(a.end);
          // The limits of two sides can differ, so only the bars themselves are compared.
          if (a.amount === b.amount)
            expect([b.drawing.x, b.drawing.width]).toEqual([a.drawing.x, a.drawing.width]);
        }
      }
    });
    expect(compared).toBeGreaterThan(500);
  });
});

describe("(T045) a lending check has a bar exactly when the planner gives its amounts", () => {
  it("on each side, and the status has its own badge and word, unknown included", async () => {
    const statuses = new Set<string>();
    await forEveryPage(({ root, ev }) => {
      const drawn = drawings(root);
      for (const side of SIDES)
        for (const { rule, subject, limit, actual } of ev[side].lending) {
          const path = `${side}.lending.${rule}${subject === null ? "" : `.${subject}`}`;
          expect(drawn, path).toHaveProperty([path]);
          expect(drawn[path] !== null, path).toBe(limit !== null && actual !== null);
        }
      const checks = checksOf(root);
      for (const [i, { summary, baseline, scenario }] of expectedChecks(ev).entries()) {
        const details = checks[i]?.details;
        if (details === undefined) throw new Error(`no section for ${summary}`);
        const expected = [baseline, scenario].flatMap((c) => (c === undefined ? [] : [c.status]));
        for (const status of expected) statuses.add(status);
        expect(
          byClass(summaryOf(details), "badge").map((e) => {
            const [, className, , word] = badgeOf(e);
            return [className, word];
          }),
          summary,
        ).toEqual(expected.map((status) => [`badge badge-${status}`, STATUS_WORDS[status]]));
      }
    });
    expect([...statuses].sort()).toEqual(["fail", "not-applicable", "pass", "unknown"]);
  });
});
