// T091 config, criterion RC8 (src/config/SPEC.md § Acceptance criteria › Transfer matching options):
// ReconcileConfig is exported from src/config/index.ts with exactly the SPEC shape, InstanceConfig has the
// new optional readonly field, and in a loaded config the section is frozen.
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

const VIRTUAL_FILE = "src/config/rc8-type-check.virtual.ts";

/** Compiles one check; only the types it needs are imported, so each check fails for its own reason. */
const errorsOf = (typeNames: string, check: string) =>
  typeErrors(
    VIRTUAL_FILE,
    `import type { ${typeNames} } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
${check}
export {};`,
  );

describe("RC8: the T091 types are exactly those of the SPEC", () => {
  it("ReconcileConfig is exported from src/config/index.ts and is exactly { readonly transfer_match_days: number }", () => {
    expect(
      errorsOf(
        "ReconcileConfig",
        `const a: Equal<ReconcileConfig, { readonly transfer_match_days: number }> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);

  // With exactOptionalPropertyTypes, Pick keeps "readonly" and "?", so Equal sees both.
  it("InstanceConfig has readonly reconcile?: ReconcileConfig", () => {
    expect(
      errorsOf(
        "InstanceConfig, ReconcileConfig",
        `const b: Equal<Pick<InstanceConfig, "reconcile">, {
           readonly reconcile?: ReconcileConfig;
         }> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);
});

describe("RC8: freezing", () => {
  it("in a loaded config with T, the returned reconcile is frozen", () => {
    const input = setAt(validConfig(), "reconcile", { transfer_match_days: 3 });
    const section = valueOf(parseConfig(input, "/synthetic/instance.json")).reconcile;
    expect(section).toBeDefined();
    expect(Object.isFrozen(section)).toBe(true);
  });
});
