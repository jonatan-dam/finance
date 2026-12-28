// T131 config, criterion BL12 (src/config/SPEC.md § Acceptance criteria › Baseline rules): the five types
// of § Baseline rules are exported from src/config/index.ts with exactly the SPEC shape, and InstanceConfig
// has the new optional readonly field.
// The type assertions are compiled at test time against the project's tsconfig, so a type that differs
// from the SPEC fails this test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";

const VIRTUAL_FILE = "src/config/bl12-type-check.virtual.ts";

/** Compiles one check; only the types it needs are imported, so each check fails for its own reason. */
const errorsOf = (typeNames: string, check: string) =>
  typeErrors(
    VIRTUAL_FILE,
    `import type { ${typeNames} } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
${check}
export {};`,
  );

describe("BL12: the T131 types are exactly those of the SPEC", () => {
  it("PlannerBaselineConfig has from and the three lists of rules, all required and readonly", () => {
    expect(
      errorsOf(
        "CategoryRuleConfig, FixedCostRuleConfig, IncomeRuleConfig, IsoDate, PlannerBaselineConfig",
        `const a: Equal<PlannerBaselineConfig, {
  readonly from: IsoDate;
  readonly incomes: readonly IncomeRuleConfig[];
  readonly fixed_costs: readonly FixedCostRuleConfig[];
  readonly categories: readonly CategoryRuleConfig[];
}> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);

  it("CategoryRuleConfig has id, label and match only", () => {
    expect(
      errorsOf(
        "CategoryRuleConfig, RecordMatcherConfig",
        `const a: Equal<CategoryRuleConfig, {
  readonly id: string;
  readonly label: string;
  readonly match: readonly RecordMatcherConfig[];
}> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);

  it("FixedCostRuleConfig has id, label, match and monthly", () => {
    expect(
      errorsOf(
        "FixedCostRuleConfig, RecordMatcherConfig",
        `const a: Equal<FixedCostRuleConfig, {
  readonly id: string;
  readonly label: string;
  readonly match: readonly RecordMatcherConfig[];
  readonly monthly: "average" | "newest";
}> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);

  it("IncomeRuleConfig has id, label, match, monthly and special_months", () => {
    expect(
      errorsOf(
        "IncomeRuleConfig, RecordMatcherConfig",
        `const a: Equal<IncomeRuleConfig, {
  readonly id: string;
  readonly label: string;
  readonly match: readonly RecordMatcherConfig[];
  readonly monthly: "average" | "newest";
  readonly special_months: "leave-out" | "count";
}> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);

  it("RecordMatcherConfig has four optional readonly strings", () => {
    expect(
      errorsOf(
        "RecordMatcherConfig",
        `const a: Equal<RecordMatcherConfig, {
  readonly account?: string;
  readonly party_account?: string;
  readonly party_name_contains?: string;
  readonly description_contains?: string;
}> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);

  // With exactOptionalPropertyTypes, Pick keeps "readonly" and "?", so Equal sees both.
  it("InstanceConfig has readonly planner_baseline?: PlannerBaselineConfig", () => {
    expect(
      errorsOf(
        "InstanceConfig, PlannerBaselineConfig",
        `const a: Equal<Pick<InstanceConfig, "planner_baseline">, { readonly planner_baseline?: PlannerBaselineConfig }> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);
});
