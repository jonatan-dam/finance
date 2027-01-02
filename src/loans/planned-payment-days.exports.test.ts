// T212 loans, criterion DL1: the signature of src/loans/SPEC.md § Planned payment days. The check is made by
// the type checker (`pnpm typecheck`). The list of all exported names is in monthly-balances.exports.test.ts,
// the runtime exports and the allowed imports are in amortisation.exports.test.ts.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { LoanDays, loanPaymentDays } from "./index.js";

// True only for identical types, readonly and optional modifiers included.
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T defers the comparison
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("DL1 the signature is exactly that of the SPEC (checked by the type checker)", () => {
  it("loanPaymentDays takes (loan, days) and returns a readonly list of days", () => {
    const signature: Equal<
      typeof loanPaymentDays,
      (loan: LoanConfig, days: LoanDays) => readonly IsoDate[]
    > = true;
    expect(signature).toBe(true);
  });
});
