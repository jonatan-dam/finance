// Public API of src/planner-web (SPEC.md § Public API › Local server, T031).
// Only re-exports: the implementation lives in the internal files of this module. The three T043
// functions at the end are stubs until the implement phase.

import type { Money } from "../core/index.js";

export type {
  BaselineIssue,
  BaselineReadError,
  BaselineSource,
  LogEntry,
  LogEvent,
  PlannerWeb,
  PlannerWebDeps,
  PlannerWebSettings,
  RepositoryError,
  RouteName,
  ScenarioRecord,
  ScenarioRepository,
  ServerStartError,
  WebRequest,
  WebResponse,
} from "./types.js";

export { parseBaseline } from "./baseline.js";
export { formatMoney, formatPercent, parseMoneyInput, parsePercentInput } from "./format.js";
export { createPlannerWeb } from "./handler.js";
export { startServer } from "./server.js";
export { settingsFromConfig } from "./settings.js";

// ---- T043 (SPEC.md § Scenario page): stubs ----

/** Whole-krone display form, half a krone away from zero, e.g. "-12 601 kr"; display only, never parsed back. */
export const formatKroner: (m: Money) => string = () => {
  throw new Error("not implemented");
};

/** A difference with its sign and øre, e.g. "+2 000,00 kr"; "No change" at zero. */
export const formatMoneyDifference: (m: Money) => string = () => {
  throw new Error("not implemented");
};

/** A difference with its sign in whole kroner, e.g. "+2 000 kr"; "No change" at zero, "Under 1 kr" below half a krone. */
export const formatKronerDifference: (m: Money) => string = () => {
  throw new Error("not implemented");
};
