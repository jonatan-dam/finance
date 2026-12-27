// T106 config, criterion MA9 (src/config/SPEC.md § Acceptance criteria › Import age): AlertsConfig has the
// required readonly field import_max_age_days, and in a loaded config the alerts section is frozen.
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
const VIRTUAL_FILE = "src/config/ma9-type-check.virtual.ts";

describe("MA9: the type of AlertsConfig.import_max_age_days is exactly that of the SPEC", () => {
  // With exactOptionalPropertyTypes, Pick keeps "readonly" and "?", so Equal sees both.
  it('Pick<AlertsConfig, "import_max_age_days"> is exactly { readonly import_max_age_days: number }', () => {
    expect(
      typeErrors(
        VIRTUAL_FILE,
        `import type { AlertsConfig } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const a: Equal<
  Pick<AlertsConfig, "import_max_age_days">,
  { readonly import_max_age_days: number }
> = true;
export {};`,
      ),
    ).toEqual([]);
  }, 60_000);
});

describe("MA9: freezing", () => {
  it("in a loaded config with import_max_age_days 5, the returned alerts is frozen", () => {
    const input = setAt(validConfig(), "alerts.import_max_age_days", 5);
    const { alerts } = valueOf(parseConfig(input, FILE));
    expect(alerts.import_max_age_days).toBe(5);
    expect(Object.isFrozen(alerts)).toBe(true);
  });

  it("in a loaded config without the field, the returned alerts, with the default 3, is frozen", () => {
    const { alerts } = valueOf(parseConfig(validConfig(), FILE));
    expect(alerts.import_max_age_days).toBe(3);
    expect(Object.isFrozen(alerts)).toBe(true);
  });
});
