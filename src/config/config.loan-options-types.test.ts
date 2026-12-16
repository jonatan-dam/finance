// T033 config, criterion LO8 (src/config/SPEC.md § Acceptance criteria › Loan schedule options):
// LoanConfig.interest_rounding is core's RoundingMode and LoanConfig.max_schedule_rows is number, both
// required in the returned type. The assertions are compiled at test time against the project's tsconfig.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";

const VIRTUAL_FILE = "src/config/lo8-type-check.virtual.ts";

const PRELUDE = `
import type { RoundingMode } from "../core/index.js";
import type { LoanConfig } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
`;

const errorsOf = (check: string) => typeErrors(VIRTUAL_FILE, `${PRELUDE}\n${check}\nexport {};`);

describe("LO8: LoanConfig has the two schedule options, required and readonly", () => {
  it("interest_rounding is a required readonly RoundingMode", () => {
    // Self-test of the harness: a false assertion must give an error.
    expect(errorsOf("const x: Equal<string, number> = true;")).not.toEqual([]);
    expect(
      errorsOf(
        `const a: Equal<Pick<LoanConfig, "interest_rounding">, { readonly interest_rounding: RoundingMode }> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);

  it("max_schedule_rows is a required readonly number", () => {
    expect(
      errorsOf(
        `const b: Equal<Pick<LoanConfig, "max_schedule_rows">, { readonly max_schedule_rows: number }> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);
});
