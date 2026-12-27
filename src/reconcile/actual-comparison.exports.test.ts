// T113 reconcile: the seven types and three signatures of the comparison with Actual (src/push-command/SPEC.md
// § Balance in Actual, "Who does what"; acceptance criterion BA1). Checked by the type checker. The list of all exports
// of index.ts, and that the source files import nothing but src/core, src/config, src/store and src/ingest (so nothing
// of src/actual-sync), are checked in balance-check.exports.test.ts.
import { describe, expectTypeOf, it } from "vitest";
import type { AccountConfig, InstanceConfig } from "../config/index.js";
import type { IsoDate, Money } from "../core/index.js";
import type { IngestRecord } from "../ingest/index.js";
import type { ImportRepository } from "../store/index.js";
import type {
  ActualCheckError,
  ActualComparison,
  ActualComparisonInput,
  ActualUnknown,
  BalanceCheckRules,
  BookedAmount,
  PushedAccount,
  SavedBalance,
  StoredBalances,
  StoredBalancesResult,
} from "./index.js";
import { checkActualBalance, compareWithActual, readStoredBalances } from "./index.js";

describe("BA1 src/reconcile/index.ts exports the comparison with Actual with the signatures of the SPEC", () => {
  it("the three functions (checked by the type checker)", () => {
    expectTypeOf(compareWithActual).toEqualTypeOf<
      (input: ActualComparisonInput) => ActualComparison | ActualUnknown
    >();
    expectTypeOf(readStoredBalances).toEqualTypeOf<
      (
        imports: ImportRepository,
        account: AccountConfig,
        config: InstanceConfig,
      ) => Promise<StoredBalancesResult>
    >();
    expectTypeOf(checkActualBalance).toEqualTypeOf<
      (
        stored: StoredBalancesResult,
        pushed: PushedAccount,
      ) => ActualComparison | ActualUnknown | ActualCheckError
    >();
  });

  it("the input types StoredBalances, ActualComparisonInput and PushedAccount (checked by the type checker)", () => {
    expectTypeOf<StoredBalances>().toEqualTypeOf<{
      readonly balances: readonly SavedBalance[];
      readonly importedTo: IsoDate | null;
      readonly rules: BalanceCheckRules;
    }>();
    expectTypeOf<ActualComparisonInput>().toEqualTypeOf<
      StoredBalances & {
        readonly records: readonly BookedAmount[];
        readonly startDate: IsoDate;
        readonly cleared: Money;
      }
    >();
    expectTypeOf<PushedAccount>().toEqualTypeOf<{
      readonly accountId: string;
      readonly startDate: IsoDate;
      readonly records: readonly IngestRecord[];
      readonly cleared: Money;
    }>();
  });

  it("the result types ActualComparison, ActualUnknown, ActualCheckError and StoredBalancesResult (checked by the type checker)", () => {
    expectTypeOf<ActualComparison>().toEqualTypeOf<{
      readonly kind: "equal" | "mismatch" | "unconfirmed";
      readonly day: IsoDate;
      readonly difference: Money;
    }>();
    expectTypeOf<ActualUnknown>().toEqualTypeOf<{
      readonly kind: "unknown";
      readonly reason: "not-configured" | "balance-includes-pending" | "no-usable-balance";
    }>();
    expectTypeOf<ActualCheckError>().toEqualTypeOf<{
      readonly kind: "error";
      readonly code: "storage" | "stored-invalid" | "amount-out-of-range";
    }>();
    expectTypeOf<StoredBalancesResult>().toEqualTypeOf<
      { readonly kind: "read"; readonly value: StoredBalances } | ActualUnknown | ActualCheckError
    >();
  });
});
