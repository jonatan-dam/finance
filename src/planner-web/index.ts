// Public API of src/planner-web (SPEC.md § Public API › Local server, T031).
// The handler and the server are still interface stubs from the tests phase (plan steps 2 and 3).
/* eslint-disable @typescript-eslint/no-unused-vars -- stubs only; goes away with the implementation */
import type { MoneyResult } from "../core/index.js";
import type { PlannerWeb, PlannerWebDeps, PlannerWebSettings, ServerStartError } from "./types.js";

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
export { settingsFromConfig } from "./settings.js";

/** Builds the handler. Pure apart from the injected dependencies. */
export function createPlannerWeb(_deps: PlannerWebDeps): PlannerWeb {
  throw new Error("not implemented");
}

/** Listens on 127.0.0.1 only, reads at most MAX_BODY_BYTES + 1 body bytes and passes each request to `web.handle`. */
export function startServer(
  _web: PlannerWeb,
  _settings: PlannerWebSettings,
): Promise<
  MoneyResult<
    { readonly address: string; readonly port: number; close(): Promise<void> },
    ServerStartError
  >
> {
  throw new Error("not implemented");
}
