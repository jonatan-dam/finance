// What the tests import from the planner page's client scripts (src/planner-web/SPEC.md § Interactive
// pages, Client scripts; T039). Interface stub written in the tests phase: the plan names the other
// files in client/ (client/dom.ts, client/planner.ts and so on) and the implementation fills this in.

import type { ClientEnv } from "./types.js";

export type {
  ClientEnv,
  DocumentLike,
  ElementLike,
  EventLike,
  FetchInitLike,
  FormLike,
  ResponseLike,
} from "./types.js";

/** Wait after the last input before a preview request. */
export const PREVIEW_DELAY_MS = 300;

/** Width of a chart's bar area in SVG user units. */
export const CHART_UNITS = 1000;

/* eslint-disable @typescript-eslint/no-unused-vars -- interface stub until the implementation */
/** Wires the preview panel on the current page; does nothing on a page without one. */
export function startPlannerClient(env: ClientEnv): void {
  throw new Error("not implemented");
}
/* eslint-enable @typescript-eslint/no-unused-vars */
