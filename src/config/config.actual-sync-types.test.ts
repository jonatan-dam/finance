// T060 config, criterion AS11 (src/config/SPEC.md § Acceptance criteria › Actual sync options):
// AccountActualConfig is exported from src/config/index.ts with exactly the SPEC shape, AccountConfig has
// `readonly actual?: AccountActualConfig`, ActualConfig has the four new fields with the SPEC modifiers,
// and in a loaded config accounts[0].actual is frozen. The type assertions are compiled at test time
// against the project's tsconfig, so a type that differs from the SPEC fails this test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";
// Type-only import: this fails `pnpm typecheck` if the SPEC type is not exported from index.ts.
import type { AccountActualConfig } from "./index.js";
import { parseConfig } from "./index.js";

const VIRTUAL_FILE = "src/config/as11-type-check.virtual.ts";

const PRELUDE = `
import type { IsoDate } from "../core/index.js";
import type { AccountActualConfig, AccountConfig, ActualConfig, SecretRef } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
`;

const errorsOf = (check: string) => typeErrors(VIRTUAL_FILE, `${PRELUDE}\n${check}\nexport {};`);

/** Each check compiles only when the SPEC type holds. */
const TYPE_CHECKS: [string, string][] = [
  [
    "AccountActualConfig is exactly { readonly account_id: string; readonly start_date: IsoDate }",
    `const a: Equal<AccountActualConfig, { readonly account_id: string; readonly start_date: IsoDate }> = true;`,
  ],
  [
    "AccountConfig has readonly actual?: AccountActualConfig",
    `const b: Equal<Pick<AccountConfig, "actual">, { readonly actual?: AccountActualConfig }> = true;`,
  ],
  [
    "ActualConfig.max_deletes_per_account is a required readonly number",
    `const c: Equal<
       Pick<ActualConfig, "max_deletes_per_account">,
       { readonly max_deletes_per_account: number }
     > = true;`,
  ],
  [
    "ActualConfig.work_dir is a required readonly string",
    `const d: Equal<Pick<ActualConfig, "work_dir">, { readonly work_dir: string }> = true;`,
  ],
  [
    "ActualConfig.step_timeout_ms is a required readonly number",
    `const e: Equal<Pick<ActualConfig, "step_timeout_ms">, { readonly step_timeout_ms: number }> = true;`,
  ],
  [
    "ActualConfig.encryption_password_ref is an optional readonly SecretRef",
    `const f: Equal<
       Pick<ActualConfig, "encryption_password_ref">,
       { readonly encryption_password_ref?: SecretRef }
     > = true;`,
  ],
];

describe("AS11: the T060 types are exactly those of the SPEC", () => {
  it("the harness reports a false assertion (self-test)", () => {
    expect(errorsOf("const x: Equal<string, number> = true;")).not.toEqual([]);
    expect(
      errorsOf(`const y: Equal<{ readonly a?: 1 }, { readonly a: 1 }> = true;`),
      "an optional field must not equal a required one",
    ).not.toEqual([]);
  }, 60_000);

  it("AccountActualConfig is exported from src/config/index.ts (checked by the type checker)", () => {
    const sample: AccountActualConfig = { account_id: "synthetic-id", start_date: "2026-03-01" };
    expect(Object.keys(sample)).toEqual(["account_id", "start_date"]);
  });

  for (const [name, check] of TYPE_CHECKS) {
    it(name, () => {
      expect(errorsOf(check)).toEqual([]);
    }, 60_000);
  }
});

describe("AS11: freezing", () => {
  it("in a loaded config accounts[0].actual is frozen", () => {
    const config = valueOf(parseConfig(validConfig(), "/synthetic/instance.json"));
    const actual = config.accounts[0]?.actual;
    expect(actual).toBeDefined();
    expect(Object.isFrozen(actual)).toBe(true);
  });
});
