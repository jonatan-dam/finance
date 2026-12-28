// Shared by the T131 tests of `planner_baseline` (src/config/SPEC.md § Acceptance criteria › Baseline
// rules): the sections P and R, the base config, and the exact-issues check. Test code only; every value
// is synthetic.
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { ConfigResult, InstanceConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import { parseConfig } from "../../src/config/index.js";
import { issuesOf, validConfig } from "./config.js";
import { deleteAt, type Json, type JsonObject, setAt } from "./json.js";

export const SECTION = "planner_baseline";

/** The three lists of rules. */
export const LISTS = ["incomes", "fixed_costs", "categories"] as const;
export type ListName = (typeof LISTS)[number];

/** A fresh `P` of the criteria. */
export const sectionP = (): JsonObject => ({
  from: "2026-01-01",
  incomes: [
    {
      id: "inc-pay",
      label: "pay",
      match: [{ party_name_contains: "EXAMPLE EMPLOYER", account: "acc-001" }],
    },
  ],
  fixed_costs: [
    {
      id: "fc-rent",
      label: "rent",
      monthly: "newest",
      match: [{ party_account: "SYNTHETIC-RENT-ACCOUNT" }],
    },
    {
      id: "fc-insurance",
      label: "insurance",
      match: [{ description_contains: "EXAMPLE INSURANCE" }],
    },
  ],
  categories: [
    {
      id: "cat-food",
      label: "food",
      match: [{ party_name_contains: "EXAMPLE GROCER" }, { party_name_contains: "EXAMPLE MARKET" }],
    },
  ],
});

/** A fresh `R` of the criteria: `P` with its defaults. */
export function sectionR(): JsonObject {
  const r = sectionP();
  setAt(r, "incomes[0].monthly", "average");
  setAt(r, "incomes[0].special_months", "leave-out");
  setAt(r, "fixed_costs[1].monthly", "average");
  return r;
}

/** The fixture with `reconcile` and without `planner_baseline`: the base of the criteria without its section. */
export const baseWithoutSection = (): JsonObject =>
  setAt(validConfig(), "reconcile", { transfer_match_days: 3 });

/** What to change in the base; `set` (path → value) comes after `remove`. Paths start at the config. */
export type Edits = { readonly remove?: readonly string[]; readonly set?: JsonObject };

/** Parses the base with `section` as its `planner_baseline`, after the edits to the other sections. */
export function parseWith(section: Json, edits: Edits = {}): ConfigResult<InstanceConfig> {
  const c = setAt(baseWithoutSection(), SECTION, structuredClone(section));
  for (const path of edits.remove ?? []) deleteAt(c, path);
  for (const [path, value] of Object.entries(edits.set ?? {})) setAt(c, path, value);
  return parseConfig(c, "/synthetic/instance.json");
}

/** Kind and path of every issue, sorted; empty when the config is ok. */
export const foundIssues = (result: ConfigResult<InstanceConfig>): string[] =>
  result.ok
    ? []
    : issuesOf(result)
        .map(({ kind, path }) => `${kind} at ${path}`)
        .sort();

/** Asserts exactly one `invalid-schema` issue at each of `paths` (from the root), and no other issue. */
export function expectIssuesAt(
  result: ConfigResult<InstanceConfig>,
  paths: readonly string[],
): void {
  expect(foundIssues(result)).toEqual(paths.map((path) => `invalid-schema at ${path}`).sort());
}
