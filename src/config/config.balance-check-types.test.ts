// T087 config, criterion BS9 (src/config/SPEC.md § Acceptance criteria › Balance check options):
// BalanceCheckConfig is exported from src/config/index.ts with exactly the SPEC shape, BankProfile and
// AccountConfig have the new optional readonly fields, and in a loaded config balance_check is frozen.
// The type assertions are compiled at test time against the project's tsconfig, so a type that differs
// from the SPEC fails this test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";
import { parseConfig } from "./index.js";

const VIRTUAL_FILE = "src/config/bs9-type-check.virtual.ts";

/** Compiles one check; only the types it needs are imported, so each check fails for its own reason. */
const errorsOf = (typeNames: string, check: string) =>
  typeErrors(
    VIRTUAL_FILE,
    `import type { ${typeNames} } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
${check}
export {};`,
  );

describe("BS9: the T087 types are exactly those of the SPEC", () => {
  it("BalanceCheckConfig is exported from src/config/index.ts and has exactly its two required readonly fields", () => {
    expect(
      errorsOf(
        "BalanceCheckConfig",
        `const a: Equal<BalanceCheckConfig, {
           readonly includes_pending: boolean;
           readonly sign: "owed_negative" | "owed_positive";
         }> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);

  // With exactOptionalPropertyTypes, Pick keeps "readonly" and "?", so Equal sees both.
  it("BankProfile has readonly balance_check?: BalanceCheckConfig", () => {
    expect(
      errorsOf(
        "BalanceCheckConfig, BankProfile",
        `const b: Equal<Pick<BankProfile, "balance_check">, {
           readonly balance_check?: BalanceCheckConfig;
         }> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);

  it("AccountConfig has readonly balance_check_from?: IsoDate", () => {
    expect(
      errorsOf(
        "AccountConfig, IsoDate",
        `const c: Equal<Pick<AccountConfig, "balance_check_from">, {
           readonly balance_check_from?: IsoDate;
         }> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);
});

describe("BS9: freezing", () => {
  it("in a loaded config with B, the returned balance_check is frozen", () => {
    const input = setAt(validConfig(), "profiles.profile-b.balance_check", {
      includes_pending: false,
      sign: "owed_negative",
    });
    const check = valueOf(parseConfig(input, "/synthetic/instance.json")).profiles["profile-b"]
      ?.balance_check;
    expect(check).toBeDefined();
    expect(Object.isFrozen(check)).toBe(true);
  });
});
