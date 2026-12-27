// T099 config, criterion TI9 (src/config/SPEC.md § Acceptance criteria › Tax card interest): TaxConfig has the
// required readonly field card_interest_ore, and in a loaded config the tax section is frozen.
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

const VIRTUAL_FILE = "src/config/ti9-type-check.virtual.ts";

describe("TI9: the type of TaxConfig.card_interest_ore is exactly that of the SPEC", () => {
  // With exactOptionalPropertyTypes, Pick keeps "readonly" and "?", so Equal sees both.
  it('Pick<TaxConfig, "card_interest_ore"> is exactly { readonly card_interest_ore: Money | null }', () => {
    expect(
      typeErrors(
        VIRTUAL_FILE,
        `import type { Money } from "../core/index.js";
import type { TaxConfig } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const a: Equal<
  Pick<TaxConfig, "card_interest_ore">,
  { readonly card_interest_ore: Money | null }
> = true;
export {};`,
      ),
    ).toEqual([]);
  }, 60_000);
});

describe("TI9: freezing", () => {
  it("in a loaded config with card_interest_ore 10000000, the returned tax is frozen", () => {
    const input = setAt(validConfig(), "tax.card_interest_ore", 10000000);
    const { tax } = valueOf(parseConfig(input, "/synthetic/instance.json"));
    expect(tax.card_interest_ore).toBe(10000000);
    expect(Object.isFrozen(tax)).toBe(true);
  });
});
