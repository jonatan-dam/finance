// From the instance config to planner options and page settings (SPEC § Config options).

import type { InstanceConfig } from "../config/index.js";
import type { PlannerOptions } from "../planner/index.js";
import type { PlannerWebSettings } from "./types.js";

/**
 * Maps the instance config to planner options, page settings and the baseline path reference.
 * Null when the config has no `planner_web` section (the page is not configured) or no `planner` section.
 */
export function settingsFromConfig(config: InstanceConfig): {
  readonly options: PlannerOptions;
  readonly settings: PlannerWebSettings;
  readonly baselinePathRef: string;
} | null {
  const { planner, planner_web: page, tax } = config;
  if (planner === undefined || page === undefined) return null;
  const { savings } = planner;
  return {
    options: {
      incomeYear: tax.income_year,
      finnmarkZone: tax.finnmark_zone,
      savings:
        savings.kind === "amount"
          ? { kind: "amount", monthly: savings.monthly_ore }
          : { kind: "percent", percent: savings.percent },
      pastMonths: planner.past_spending_months,
    },
    settings: {
      port: page.port,
      allowedHosts: page.allowed_hosts,
      sessionIdleMinutes: page.session_idle_minutes,
      cookieSecure: page.cookie_secure,
    },
    baselinePathRef: page.baseline_path_ref,
  };
}
