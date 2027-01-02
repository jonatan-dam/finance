// T207 config, criterion TJ11 (src/config/SPEC.md § Acceptance criteria › Tax projection): the exact types of
// TaxProjectionConfig, TaxConfig.projection and LoanConfig.own_interest_percent, and freezing.
// The type assertions are compiled at test time against the project's tsconfig, so a type that differs
// from the SPEC fails these tests.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";
import { parseConfig } from "./index.js";

const VIRTUAL_FILE = "src/config/tj11-type-check.virtual.ts";

/** Type errors of the assertion that `actual` and `expected` are exactly the same type. */
const errorsOfEqual = (actual: string, expected: string) =>
  typeErrors(
    VIRTUAL_FILE,
    `import type { Money, Rate } from "../core/index.js";
import type { IsoDate, LoanConfig, TaxConfig, TaxProjectionConfig } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
export const equal: Equal<${actual}, ${expected}> = true;
export type Used = [IsoDate, LoanConfig, Money, Rate, TaxConfig, TaxProjectionConfig];`,
  );

describe("TJ11: the types are exactly those of the SPEC", () => {
  // With exactOptionalPropertyTypes, Pick keeps "readonly" and "?", so Equal sees both.
  it("TaxProjectionConfig is exported and has exactly the four required readonly fields", () => {
    expect(
      errorsOfEqual(
        "TaxProjectionConfig",
        `{
  readonly as_of: IsoDate;
  readonly monthly_wages_ore: Money | null;
  readonly holiday_month_wages_ore: Money | null;
  readonly holiday_pay_base_ore: Money | null;
}`,
      ),
    ).toEqual([]);
  }, 60_000);

  it('Pick<TaxConfig, "projection"> is exactly { readonly projection: TaxProjectionConfig | null }', () => {
    expect(
      errorsOfEqual(
        'Pick<TaxConfig, "projection">',
        "{ readonly projection: TaxProjectionConfig | null }",
      ),
    ).toEqual([]);
  }, 60_000);

  it('Pick<LoanConfig, "own_interest_percent"> is exactly { readonly own_interest_percent: Rate | null }', () => {
    expect(
      errorsOfEqual(
        'Pick<LoanConfig, "own_interest_percent">',
        "{ readonly own_interest_percent: Rate | null }",
      ),
    ).toEqual([]);
  }, 60_000);
});

describe("TJ11: freezing", () => {
  it("in a config loaded with J and a share on loans[0], tax, its projection and both loans are frozen", () => {
    const input = validConfig();
    setAt(input, "tax.projection", {
      as_of: "2030-01-15",
      monthly_wages_ore: 4000000,
      holiday_month_wages_ore: 1000000,
      holiday_pay_base_ore: 48000000,
    });
    setAt(input, "loans[0].own_interest_percent", "50");
    const { loans, tax } = valueOf(parseConfig(input, "/synthetic/instance.json"));
    // A primitive or null counts as frozen, so the object must be there.
    expect(tax.projection).toBeTypeOf("object");
    expect(tax.projection).not.toBeNull();
    expect(Object.isFrozen(tax)).toBe(true);
    expect(Object.isFrozen(tax.projection)).toBe(true);
    expect(loans.map((loan) => Object.isFrozen(loan))).toEqual([true, true]);
  });
});
