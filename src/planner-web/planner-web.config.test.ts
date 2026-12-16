// T031 planner-web: settingsFromConfig (src/planner-web/SPEC.md § Config options; criterion W23).
// The configs come from fixtures/config/valid.json through config's own parser.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, pct } from "../../tests/helpers/planner.js";
import { type InstanceConfig, parseConfig } from "../config/index.js";
import { settingsFromConfig } from "./index.js";

/** The synthetic valid config with values replaced by path. */
function config(values: Readonly<Record<string, Json>> = {}): InstanceConfig {
  const doc = validConfig();
  for (const [path, value] of Object.entries(values)) setAt(doc, path, value);
  return valueOf(parseConfig(doc, "synthetic.json"));
}

describe("W23 settingsFromConfig maps every row of § Config options", () => {
  it("maps the synthetic config", () => {
    expect(settingsFromConfig(config())).toEqual({
      options: {
        incomeYear: 2030,
        finnmarkZone: false,
        savings: { kind: "percent", percent: pct("10") },
        pastMonths: 6,
      },
      settings: {
        port: 8790,
        allowedHosts: ["planner.example"],
        sessionIdleMinutes: 30,
        cookieSecure: false,
      },
      baselinePathRef: "secret:planner-baseline-path",
    });
  });

  it("takes each value from its own field", () => {
    const mapped = settingsFromConfig(
      config({
        "tax.income_year": 2031,
        "tax.finnmark_zone": true,
        "planner.savings": { kind: "amount", monthly_ore: 250_000 },
        "planner.past_spending_months": 4,
        "planner_web.port": 9000,
        "planner_web.allowed_hosts": ["one.example", "two.example:8443"],
        "planner_web.session_idle_minutes": 45,
        "planner_web.cookie_secure": true,
        "planner_web.baseline_path_ref": "secret:another-path",
      }),
    );
    expect(mapped).toEqual({
      options: {
        incomeYear: 2031,
        finnmarkZone: true,
        savings: { kind: "amount", monthly: m(250_000) },
        pastMonths: 4,
      },
      settings: {
        port: 9000,
        allowedHosts: ["one.example", "two.example:8443"],
        sessionIdleMinutes: 45,
        cookieSecure: true,
      },
      baselinePathRef: "secret:another-path",
    });
  });

  it("with only the required field, the settings are the defaults of the table", () => {
    const minimal = config({ planner_web: { baseline_path_ref: "secret:planner-baseline-path" } });
    expect(settingsFromConfig(minimal)?.settings).toEqual({
      port: 8790,
      allowedHosts: [],
      sessionIdleMinutes: 30,
      cookieSecure: false,
    });
  });

  it("is null without a planner_web section, and null without a planner section", () => {
    const { planner_web: _page, ...noPage } = config();
    const { planner: _planner, ...noPlanner } = config();
    expect(_page).toBeDefined();
    expect(_planner).toBeDefined();
    expect(settingsFromConfig(noPage)).toBeNull();
    expect(settingsFromConfig(noPlanner)).toBeNull();
  });
});
