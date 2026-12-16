// What a scenario page knows besides the scenario: the baseline and the plan after the current changes
// (plan D9, D10). Loaded at most once per request.

import type { MoneyResult } from "../core/index.js";
import { applyChanges, type Plan, type PlannerError, type Scenario } from "../planner/index.js";
import { parseBaseline } from "./baseline.js";
import { fail, ok } from "./rules.js";
import type { BaselineIssue, BaselineReadError, LogEvent, PlannerWebDeps } from "./types.js";

export type BaselineProblem =
  | BaselineReadError
  | { readonly kind: "invalid"; readonly issues: readonly BaselineIssue[] };
export type BaselineState = MoneyResult<Plan, BaselineProblem>;

/** A planner error, or a result outside the safe range. */
export type PlannerProblem = PlannerError | { readonly kind: "too-large" };
export type Calculated<T> = MoneyResult<T, PlannerProblem>;

export type PageState = {
  readonly baseline: BaselineState;
  /** The plan after the scenario's changes; null when there is no baseline to apply them to. */
  readonly changed: Calculated<Plan> | null;
};

/** Runs `applyChanges` or `evaluateScenario`, whose RangeError means that an amount is too large. */
export function calculated<T>(run: () => MoneyResult<T, PlannerError>): Calculated<T> {
  try {
    return run();
  } catch (error) {
    if (error instanceof RangeError) return fail({ kind: "too-large" });
    throw error;
  }
}

export async function loadBaseline({ baseline }: PlannerWebDeps): Promise<BaselineState> {
  const read = await baseline();
  if (!read.ok) return read;
  const parsed = parseBaseline(read.value);
  return parsed.ok ? ok(parsed.value) : fail({ kind: "invalid", issues: parsed.error });
}

export async function loadState(deps: PlannerWebDeps, scenario: Scenario): Promise<PageState> {
  const baseline = await loadBaseline(deps);
  if (!baseline.ok) return { baseline, changed: null };
  const plan = baseline.value;
  return { baseline, changed: calculated(() => applyChanges(plan, scenario.changes)) };
}

/** The event of a request that read the baseline. */
export function baselineEvent(baseline: BaselineState): LogEvent | null {
  return baseline.ok ? null : "baseline-error";
}
