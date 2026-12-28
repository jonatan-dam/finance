// T142 config, criterion BT9 (src/config/SPEC.md § Acceptance criteria › Loan balance tolerance): LoanConfig
// has the required readonly field balance_tolerance_ore, and in a loaded config the loans are frozen.
// The type assertion is compiled at test time against the project's tsconfig, so a type that differs
// from the SPEC fails this test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const VIRTUAL_FILE = "src/config/bt9-type-check.virtual.ts";

describe("BT9: the type of LoanConfig.balance_tolerance_ore is exactly that of the SPEC", () => {
  // With exactOptionalPropertyTypes, Pick keeps "readonly" and "?", so Equal sees both.
  it('Pick<LoanConfig, "balance_tolerance_ore"> is exactly { readonly balance_tolerance_ore: Money }', () => {
    expect(
      typeErrors(
        VIRTUAL_FILE,
        `import type { Money } from "../core/index.js";
import type { LoanConfig } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const a: Equal<
  Pick<LoanConfig, "balance_tolerance_ore">,
  { readonly balance_tolerance_ore: Money }
> = true;
export {};`,
      ),
    ).toEqual([]);
  }, 60_000);
});

describe("BT9: freezing", () => {
  it("in a loaded config with balance_tolerance_ore 20000 on both loans, the returned loans are frozen", () => {
    const input = validConfig();
    setAt(input, "loans[0].balance_tolerance_ore", 20000);
    setAt(input, "loans[1].balance_tolerance_ore", 20000);
    const { loans } = valueOf(parseConfig(input, FILE));
    expect(loans.map((loan) => loan.balance_tolerance_ore)).toEqual([20000, 20000]);
    expect(loans.map((loan) => Object.isFrozen(loan))).toEqual([true, true]);
  });

  it("in a loaded config without the field, the returned loans, with the default 0, are frozen", () => {
    const { loans } = valueOf(parseConfig(validConfig(), FILE));
    expect(loans.map((loan) => loan.balance_tolerance_ore)).toEqual([0, 0]);
    expect(loans.map((loan) => Object.isFrozen(loan))).toEqual([true, true]);
  });
});
