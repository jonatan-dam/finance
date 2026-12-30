// T172 config, criterion OB12 (src/config/SPEC.md § Acceptance criteria › Stored baseline option): the type
// of `PlannerWebConfig.stored_baseline`.
// The type assertion is compiled at test time against the project's tsconfig, so a type that differs from
// the SPEC fails this test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";

describe("OB12: the type of the option is exactly that of the SPEC", () => {
  // With exactOptionalPropertyTypes, Pick keeps "readonly" and "?", so Equal sees both.
  it("PlannerWebConfig has readonly stored_baseline?: { readonly old_after_days: number }", () => {
    const errors = typeErrors(
      "src/config/ob12-type-check.virtual.ts",
      `import type { PlannerWebConfig } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const a: Equal<
  Pick<PlannerWebConfig, "stored_baseline">,
  { readonly stored_baseline?: { readonly old_after_days: number } }
> = true;
export {};`,
    );
    expect(errors).toEqual([]);
  }, 60_000);
});
