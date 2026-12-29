// T011 config, criterion E12 (src/config/SPEC.md § Acceptance criteria › Enable Banking options):
// `AspspConfig`, `AdaptersConfig` and `EnableBankingConfig` are exported from src/config/index.ts, and
// `InstanceConfig.adapters`, `BankConfig.aspsp` and `BankProfile.balance_type` have the types in
// § Public API.
//
// The type assertions are compiled with the TypeScript compiler API at test time, against the
// project's tsconfig, so a type that differs from the SPEC fails this test (not only `pnpm typecheck`).
import ts from "typescript";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// Type-only imports: these fail `pnpm typecheck` if the SPEC types are not exported from index.ts.
import type { AdaptersConfig, AspspConfig, EnableBankingConfig } from "./index.js";

/** Type errors in `source`, compiled as if it were a file in src/config with the project's options. */
function typeErrors(source: string): string[] {
  const read = ts.readConfigFile(repoPath("tsconfig.json"), (p) => ts.sys.readFile(p));
  const tsconfig: unknown = read.config;
  const options = ts.parseJsonConfigFileContent(tsconfig, ts.sys, repoPath(".")).options;
  const virtual = repoPath("src/config/e12-type-check.virtual.ts");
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
import type {
  AdaptersConfig,
  AspspConfig,
  BankConfig,
  BankProfile,
  EnableBankingConfig,
  InstanceConfig,
  Sb1Config,
} from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T];
type OptionalKeys<T> = Exclude<keyof T, RequiredKeys<T>>;
`;

/** Each check compiles only when the SPEC type holds. */
const CHECKS: [string, string][] = [
  [
    "AspspConfig has exactly two required readonly string fields, name and country",
    `const a: Equal<AspspConfig, {
       readonly name: string;
       readonly country: string;
     }> = true;`,
  ],
  [
    "AdaptersConfig has exactly two optional readonly fields, enable_banking: EnableBankingConfig and sb1: Sb1Config",
    `const b: Equal<AdaptersConfig, {
       readonly enable_banking?: EnableBankingConfig;
       readonly sb1?: Sb1Config;
     }> = true;`,
  ],
  [
    "EnableBankingConfig has exactly the five required readonly fields, redirect_url: string and four numbers",
    `const c: Equal<EnableBankingConfig, {
       readonly redirect_url: string;
       readonly max_retries: number;
       readonly retry_backoff_ms: number;
       readonly max_pages: number;
       readonly request_timeout_ms: number;
     }> = true;`,
  ],
  [
    "InstanceConfig.adapters is a required field of type AdaptersConfig",
    `const d1: Equal<InstanceConfig["adapters"], AdaptersConfig> = true;
     const d2: "adapters" extends RequiredKeys<InstanceConfig> ? true : false = true;`,
  ],
  [
    "BankConfig.aspsp is an optional AspspConfig (absent, never null)",
    `const e1: Equal<Exclude<BankConfig["aspsp"], undefined>, AspspConfig> = true;
     const e2: "aspsp" extends OptionalKeys<BankConfig> ? true : false = true;`,
  ],
  [
    "BankProfile.balance_type is an optional string (absent, never null)",
    `const f1: Equal<Exclude<BankProfile["balance_type"], undefined>, string> = true;
     const f2: "balance_type" extends OptionalKeys<BankProfile> ? true : false = true;`,
  ],
  [
    "BankConfig.profile stays string | null (the EB rule is checked at load, not in the type)",
    `const g: Equal<BankConfig["profile"], string | null> = true;`,
  ],
];

describe("E12: AspspConfig, AdaptersConfig and EnableBankingConfig are exported; the new fields have the SPEC types", () => {
  it("AspspConfig, AdaptersConfig and EnableBankingConfig are exported from src/config/index.ts (checked by the type checker)", () => {
    type Exported = [AspspConfig, AdaptersConfig, EnableBankingConfig];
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
