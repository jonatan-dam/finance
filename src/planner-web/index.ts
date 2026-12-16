// Public API of src/planner-web (SPEC.md § Public API › Local server, T031).
// Interface stubs from the tests phase: the implementation replaces the bodies.
/* eslint-disable @typescript-eslint/no-unused-vars -- stubs only; goes away with the implementation */
import type { InstanceConfig } from "../config/index.js";
import type { Money, MoneyParseError, MoneyResult, Rate, RateParseError } from "../core/index.js";
import type { Plan, PlannerOptions } from "../planner/index.js";
import type {
  BaselineIssue,
  PlannerWeb,
  PlannerWebDeps,
  PlannerWebSettings,
  ServerStartError,
} from "./types.js";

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

/** Validates a version-1 baseline document into a plan; reports every issue; messages never contain input values. */
export function parseBaseline(_input: unknown): MoneyResult<Plan, readonly BaselineIssue[]> {
  throw new Error("not implemented");
}

/** Display form of øre, e.g. "-12 600,00 kr" (U+00A0 spaces); string operations on `toDecimalString` only. */
export function formatMoney(_m: Money): string {
  throw new Error("not implemented");
}

/** Display form of a rate in percent, e.g. "5,25 %" (U+00A0 before %); from core's percent string (T013). */
export function formatPercent(_r: Rate): string {
  throw new Error("not implemented");
}

/** Reads a kroner amount typed in a form ("12 600,50", "12600.5"); normalises separators, then `parseMoney`. */
export function parseMoneyInput(_s: string): MoneyResult<Money, MoneyParseError> {
  throw new Error("not implemented");
}

/** Reads a percent typed in a form ("5,25"); normalises separators, then `parsePercent`. */
export function parsePercentInput(_s: string): MoneyResult<Rate, RateParseError> {
  throw new Error("not implemented");
}

/**
 * Maps the instance config to planner options, page settings and the baseline path reference.
 * Null when the config has no `planner_web` section (the page is not configured) or no `planner` section.
 */
export function settingsFromConfig(_config: InstanceConfig): {
  readonly options: PlannerOptions;
  readonly settings: PlannerWebSettings;
  readonly baselinePathRef: string;
} | null {
  throw new Error("not implemented");
}
