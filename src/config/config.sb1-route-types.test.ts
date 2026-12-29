// T154 config, criterion SO12 (src/config/SPEC.md § Acceptance criteria › SB1 route options): `Sb1Config` is
// exported from src/config/index.ts with exactly its five fields, `BankConfig.bank_key` has the SPEC type,
// and the returned `adapters.sb1` is frozen. The new field of `AdaptersConfig` is checked by E12 in
// config.enable-banking-types.test.ts. The type assertions are compiled at test time against the
// project's tsconfig, so a type that differs from the SPEC fails this test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const VIRTUAL_FILE = "src/config/so12-type-check.virtual.ts";
const PRELUDE = `import type { BankConfig, Sb1Config } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
`;

describe("SO12: the types are exactly those of the SPEC", () => {
  it("Sb1Config is exported from src/config/index.ts and has exactly five required readonly fields, redirect_url: string and four numbers", () => {
    expect(
      typeErrors(
        VIRTUAL_FILE,
        `${PRELUDE}
const a: Equal<Sb1Config, {
  readonly redirect_url: string;
  readonly max_retries: number;
  readonly retry_backoff_ms: number;
  readonly max_pages: number;
  readonly request_timeout_ms: number;
}> = true;
export {};`,
      ),
    ).toEqual([]);
  }, 60_000);

  // With exactOptionalPropertyTypes, Pick keeps "readonly" and "?", so Equal sees both.
  it('Pick<BankConfig, "bank_key"> is exactly { readonly bank_key?: string }', () => {
    expect(
      typeErrors(
        VIRTUAL_FILE,
        `${PRELUDE}
const a: Equal<Pick<BankConfig, "bank_key">, { readonly bank_key?: string }> = true;
export {};`,
      ),
    ).toEqual([]);
  }, 60_000);
});

describe("SO12: freezing", () => {
  it("in a loaded config with the section, the returned adapters.sb1 is frozen", () => {
    const section = {
      redirect_url: "https://app.example/consent/callback",
      max_retries: 2,
      retry_backoff_ms: 1000,
      max_pages: 50,
      request_timeout_ms: 10000,
    };
    const { adapters } = valueOf(parseConfig(setAt(validConfig(), "adapters.sb1", section), FILE));
    expect(adapters.sb1).toEqual(section);
    expect(Object.isFrozen(adapters.sb1)).toBe(true);
  });
});
