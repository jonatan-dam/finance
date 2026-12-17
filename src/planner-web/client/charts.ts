// The preview panel's two SVG charts (src/planner-web/SPEC.md § Interactive pages, Charts; T039).
// Øre are used for geometry only: no number computed here is ever shown. Every text is a string of
// the response or a fixed heading. Colours and sizes come from the stylesheet's classes.

import type { WireAmount, WireCheck, WireRow } from "../wire.js";
import { svg } from "./dom.js";
import type { DocumentLike, ElementLike } from "./types.js";

/** Width of a chart's bar area in SVG user units. */
export const CHART_UNITS = 1000;

export const BUDGET_LABEL = "Budget a month, baseline and scenario";
export const LENDING_LABEL = "Lending checks, baseline and scenario";

/** Height of a bar, and of a line of text, in SVG user units (derived so no size is a loose literal). */
const BAR = CHART_UNITS / 40;
/** Space between two groups. */
const GAP = BAR / 2;

type Side = "baseline" | "scenario";
const SIDE_TEXT: Readonly<Record<Side, string>> = { baseline: "Baseline", scenario: "Scenario" };
const SIDES: readonly Side[] = ["baseline", "scenario"];

/**
 * The scale of one chart part: `lo = min(0, values)`, `hi = max(0, values)`, and
 * `x(v) = Math.round((v − lo) / (hi − lo) × CHART_UNITS)`; every x is 0 when `hi = lo`.
 */
export function scale(values: readonly (number | null)[]): (v: number) => number {
  let lo = 0;
  let hi = 0;
  for (const v of values)
    if (v !== null) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  if (hi === lo) return () => 0;
  return (v) => Math.round(((v - lo) / (hi - lo)) * CHART_UNITS);
}

/** A bar from `x(0)` to `x(v)` (width 0 at `x(0)` when the value is null), with its title. */
function bar(
  doc: DocumentLike,
  x: (v: number) => number,
  ore: number | null,
  y: number,
  side: Side,
  title: string,
  key?: string,
): ElementLike {
  const zero = x(0);
  const end = ore === null ? zero : x(ore);
  return svg(
    doc,
    "rect",
    {
      class: `bar ${side}`,
      x: Math.min(zero, end),
      y,
      width: Math.abs(end - zero),
      height: BAR,
      ...(key === undefined ? {} : { "data-key": key, "data-side": side }),
    },
    svg(doc, "title", {}, title),
  );
}

function label(doc: DocumentLike, y: number, text: string): ElementLike {
  // `y` of an SVG text is its baseline: a line of text ends a little above the next row.
  return svg(doc, "text", { x: 0, y: y + BAR - GAP / 2 }, text);
}

function axis(doc: DocumentLike, x: number, y1: number, y2: number): ElementLike {
  return svg(doc, "line", { class: "axis", x1: x, x2: x, y1, y2 });
}

function chartElement(
  doc: DocumentLike,
  ariaLabel: string,
  height: number,
  parts: readonly ElementLike[],
): ElementLike {
  return svg(
    doc,
    "svg",
    {
      role: "img",
      "aria-label": ariaLabel,
      viewBox: `0 0 ${String(CHART_UNITS)} ${String(height)}`,
    },
    ...parts,
  );
}

const sideAmount = (row: WireRow, side: Side): WireAmount | null =>
  side === "baseline" ? row.baseline : row.scenario;

/** The budget chart: one group per row with `inBudgetChart`, one domain for the chart. */
export function budgetChart(doc: DocumentLike, rows: readonly WireRow[]): ElementLike | null {
  const charted = rows.filter((r) => r.inBudgetChart);
  if (charted.length === 0) return null;
  const x = scale(charted.flatMap((r) => SIDES.map((s) => sideAmount(r, s)?.ore ?? null)));
  const groups: ElementLike[] = [];
  let y = 0;
  for (const row of charted) {
    const parts = [label(doc, y, row.heading)];
    y += BAR;
    for (const side of SIDES) {
      const value = sideAmount(row, side);
      const title = `${row.heading}, ${SIDE_TEXT[side]}: ${value?.text ?? ""}`;
      parts.push(bar(doc, x, value?.ore ?? null, y, side, title, row.key));
      y += BAR;
    }
    y += GAP;
    groups.push(svg(doc, "g", {}, ...parts));
  }
  return chartElement(doc, BUDGET_LABEL, y, [axis(doc, x(0), 0, y), ...groups]);
}

/** The lending chart: one group per check key, in the baseline's order and then the scenario's own. */
export function lendingChart(
  doc: DocumentLike,
  lending: { readonly baseline: readonly WireCheck[]; readonly scenario: readonly WireCheck[] },
): ElementLike | null {
  const keys: string[] = [];
  for (const c of [...lending.baseline, ...lending.scenario])
    if (!keys.includes(c.key)) keys.push(c.key);
  if (keys.length === 0) return null;
  const groups: ElementLike[] = [];
  let y = 0;
  for (const key of keys) {
    const found: [Side, WireCheck][] = [];
    for (const side of SIDES) {
      const c = lending[side].find((k) => k.key === key);
      if (c !== undefined) found.push([side, c]);
    }
    const x = scale(found.flatMap(([, c]) => [c.actual.ore, c.limit.ore]));
    const top = y;
    const parts = [label(doc, y, found[0]?.[1].heading ?? key)];
    y += BAR;
    for (const [side, c] of found) {
      parts.push(label(doc, y, `${SIDE_TEXT[side]}: ${c.status}`));
      y += BAR;
      if (c.actual.ore !== null && c.limit.ore !== null) {
        const title = `${c.heading}, ${SIDE_TEXT[side]}: ${c.actual.text} (limit ${c.limit.text})`;
        const at = x(c.limit.ore);
        parts.push(
          bar(doc, x, c.actual.ore, y, side, title),
          svg(doc, "line", { class: "limit", x1: at, x2: at, y1: y, y2: y + BAR }),
        );
        y += BAR;
      }
    }
    parts.splice(1, 0, axis(doc, x(0), top + BAR, y));
    y += GAP;
    groups.push(svg(doc, "g", {}, ...parts));
  }
  return chartElement(doc, LENDING_LABEL, y, groups);
}
