// T010 config, criterion M12 (src/config/SPEC.md § Acceptance criteria › Ingest matching options):
// `IngestConfig` and `PendingMatchOverride` are exported from src/config/index.ts, and
// `InstanceConfig.ingest`, `BankProfile.stable_id_field` and `BankProfile.pending_match` have the types
// in § Public API.
//
// The type assertions are compiled with the TypeScript compiler API at test time, against the
// project's tsconfig, so a type that differs from the SPEC fails this test (not only `pnpm typecheck`).
import ts from "typescript";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// Type-only imports: these fail `pnpm typecheck` if the SPEC types are not exported from index.ts.
import type { IngestConfig, PendingMatchOverride } from "./index.js";

/** Type errors in `source`, compiled as if it were a file in src/config with the project's options. */
function typeErrors(source: string): string[] {
  const read = ts.readConfigFile(repoPath("tsconfig.json"), (p) => ts.sys.readFile(p));
  const tsconfig: unknown = read.config;
  const options = ts.parseJsonConfigFileContent(tsconfig, ts.sys, repoPath(".")).options;
  const virtual = repoPath("src/config/m12-type-check.virtual.ts");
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
import type { Money } from "../core/index.js";
import type { BankProfile, IngestConfig, IngestFetchConfig, InstanceConfig, PendingMatchOverride } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T];
type OptionalKeys<T> = Exclude<keyof T, RequiredKeys<T>>;
`;

/** Each check compiles only when the SPEC type holds. */
const CHECKS: [string, string][] = [
  [
    "IngestConfig has exactly the three required readonly fields, typed number / Money / number, and the optional readonly fetch: IngestFetchConfig (T066)",
    `const a: Equal<IngestConfig, {
       readonly pending_match_window_days: number;
       readonly pending_amount_tolerance_ore: Money;
       readonly pending_stale_after_days: number;
       readonly fetch?: IngestFetchConfig;
     }> = true;`,
  ],
  [
    "PendingMatchOverride has exactly two optional readonly fields, window_days: number and amount_tolerance_ore: Money",
    `const b: Equal<PendingMatchOverride, {
       readonly window_days?: number;
       readonly amount_tolerance_ore?: Money;
     }> = true;`,
  ],
  [
    "InstanceConfig.ingest is a required field of type IngestConfig",
    `const c1: Equal<InstanceConfig["ingest"], IngestConfig> = true;
     const c2: "ingest" extends RequiredKeys<InstanceConfig> ? true : false = true;`,
  ],
  [
    "BankProfile.stable_id_field is an optional string (absent, never null)",
    `const d1: Equal<Exclude<BankProfile["stable_id_field"], undefined>, string> = true;
     const d2: "stable_id_field" extends OptionalKeys<BankProfile> ? true : false = true;`,
  ],
  [
    "BankProfile.pending_match is an optional PendingMatchOverride (absent, never null)",
    `const e1: Equal<Exclude<BankProfile["pending_match"], undefined>, PendingMatchOverride> = true;
     const e2: "pending_match" extends OptionalKeys<BankProfile> ? true : false = true;`,
  ],
];

describe("M12: IngestConfig and PendingMatchOverride are exported; the new fields have the SPEC types", () => {
  it("IngestConfig and PendingMatchOverride are exported from src/config/index.ts (checked by the type checker)", () => {
    type Exported = [IngestConfig, PendingMatchOverride];
    const count: Exported["length"] = 2;
    expect(count).toBe(2);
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
