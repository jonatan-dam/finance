// T014 config, criterion PL14 (src/config/SPEC.md § Acceptance criteria › Planner options):
// `PlannerConfig`, `SavingsTargetConfig` and `PlannerWebConfig` are exported from src/config/index.ts,
// and `InstanceConfig.planner` and `InstanceConfig.planner_web` have the types in § Public API.
//
// The type assertions are compiled with the TypeScript compiler API at test time, against the
// project's tsconfig, so a type that differs from the SPEC fails this test (not only `pnpm typecheck`).
import ts from "typescript";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// Type-only imports: these fail `pnpm typecheck` if the SPEC types are not exported from index.ts.
import type { PlannerConfig, PlannerWebConfig, SavingsTargetConfig } from "./index.js";

/** Type errors in `source`, compiled as if it were a file in src/config with the project's options. */
function typeErrors(source: string): string[] {
  const read = ts.readConfigFile(repoPath("tsconfig.json"), (p) => ts.sys.readFile(p));
  const tsconfig: unknown = read.config;
  const options = ts.parseJsonConfigFileContent(tsconfig, ts.sys, repoPath(".")).options;
  const virtual = repoPath("src/config/pl14-type-check.virtual.ts");
  const host = ts.createCompilerHost(options);
  const fileExists = host.fileExists.bind(host);
  const readFile = host.readFile.bind(host);
  const getSourceFile = host.getSourceFile.bind(host);
  host.fileExists = (f) => f === virtual || fileExists(f);
  host.readFile = (f) => (f === virtual ? source : readFile(f));
  host.getSourceFile = (f, language, onError, create) =>
    f === virtual
      ? ts.createSourceFile(f, source, language)
      : getSourceFile(f, language, onError, create);
  const program = ts.createProgram([virtual], options, host);
  return ts
    .getPreEmitDiagnostics(program, program.getSourceFile(virtual))
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
}

const PRELUDE = `
import type { Money, Rate } from "../core/index.js";
import type {
  InstanceConfig,
  PlannerConfig,
  PlannerWebConfig,
  SavingsTargetConfig,
  SecretRef,
} from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T];
type OptionalKeys<T> = Exclude<keyof T, RequiredKeys<T>>;
`;

/** Each check compiles only when the SPEC type holds. */
const CHECKS: [string, string][] = [
  [
    "PlannerConfig has exactly two required readonly fields, savings: SavingsTargetConfig and past_spending_months: number",
    `const a: Equal<PlannerConfig, {
       readonly savings: SavingsTargetConfig;
       readonly past_spending_months: number;
     }> = true;`,
  ],
  [
    'SavingsTargetConfig is the union of { kind: "amount"; monthly_ore: Money } and { kind: "percent"; percent: Rate }, all readonly',
    `const b: Equal<SavingsTargetConfig,
       | { readonly kind: "amount"; readonly monthly_ore: Money }
       | { readonly kind: "percent"; readonly percent: Rate }> = true;`,
  ],
  [
    "PlannerWebConfig has exactly the five required readonly fields (port, allowed_hosts, session_idle_minutes, cookie_secure, baseline_path_ref) and the optional access_link_file (T032) and stored_baseline (T172)",
    `const c: Equal<PlannerWebConfig, {
       readonly port: number;
       readonly allowed_hosts: readonly string[];
       readonly session_idle_minutes: number;
       readonly cookie_secure: boolean;
       readonly baseline_path_ref: SecretRef;
       readonly access_link_file?: string;
       readonly stored_baseline?: { readonly old_after_days: number };
     }> = true;`,
  ],
  [
    "InstanceConfig.planner is an optional PlannerConfig (absent, never null)",
    `const d1: Equal<Exclude<InstanceConfig["planner"], undefined>, PlannerConfig> = true;
     const d2: "planner" extends OptionalKeys<InstanceConfig> ? true : false = true;`,
  ],
  [
    "InstanceConfig.planner_web is an optional PlannerWebConfig (absent, never null)",
    `const e1: Equal<Exclude<InstanceConfig["planner_web"], undefined>, PlannerWebConfig> = true;
     const e2: "planner_web" extends OptionalKeys<InstanceConfig> ? true : false = true;`,
  ],
  [
    "InstanceConfig.planner and InstanceConfig.planner_web are readonly",
    `const f: Equal<Pick<InstanceConfig, "planner" | "planner_web">, {
       readonly planner?: PlannerConfig;
       readonly planner_web?: PlannerWebConfig;
     }> = true;`,
  ],
];

describe("PL14: PlannerConfig, SavingsTargetConfig and PlannerWebConfig are exported; InstanceConfig.planner and planner_web have the SPEC types", () => {
  it("PlannerConfig, SavingsTargetConfig and PlannerWebConfig are exported from src/config/index.ts (checked by the type checker)", () => {
    type Exported = [PlannerConfig, SavingsTargetConfig, PlannerWebConfig];
    const count: Exported["length"] = 3;
    expect(count).toBe(3);
  });

  it("the type-check harness reports an error for a false assertion (self-test)", () => {
    expect(typeErrors(`${PRELUDE}\nconst x: Equal<string, number> = true;`)).not.toEqual([]);
  }, 60_000);

  for (const [what, check] of CHECKS) {
    it(what, () => {
      expect(typeErrors(`${PRELUDE}\n${check}\nexport {};`)).toEqual([]);
    }, 60_000);
  }
});
