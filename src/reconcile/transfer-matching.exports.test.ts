// T092 reconcile: the types and signatures of transfer matching (src/reconcile/SPEC.md § Transfer matching;
// acceptance criterion TM1). Checked by the type checker. The list of all exports of index.ts and the imports of the
// source files are checked in balance-check.exports.test.ts.
import { describe, expectTypeOf, it } from "vitest";
import type { InstanceConfig } from "../config/index.js";
import type { IsoDate, Money } from "../core/index.js";
import type { ImportRepository } from "../store/index.js";
import type { TransferCheck, TransferMatches, TransferPair, TransferRecord } from "./index.js";
import { findTransfers, matchTransfers } from "./index.js";

describe("TM1 src/reconcile/index.ts exports transfer matching with the signatures of the SPEC", () => {
  it("matchTransfers and findTransfers (checked by the type checker)", () => {
    expectTypeOf(matchTransfers).toEqualTypeOf<
      (records: readonly TransferRecord[], maxDays: number) => TransferMatches
    >();
    expectTypeOf(findTransfers).toEqualTypeOf<
      (imports: ImportRepository, config: InstanceConfig) => Promise<TransferCheck>
    >();
  });

  it("TransferRecord, TransferPair and TransferMatches (checked by the type checker)", () => {
    expectTypeOf<TransferRecord>().toEqualTypeOf<{
      readonly accountId: string;
      readonly id: string;
      readonly bookingDate: IsoDate;
      readonly amount: Money;
    }>();
    expectTypeOf<TransferPair>().toEqualTypeOf<{
      readonly from: TransferRecord;
      readonly to: TransferRecord;
    }>();
    expectTypeOf<TransferMatches>().toEqualTypeOf<{
      readonly pairs: readonly TransferPair[];
      readonly ambiguous: readonly (readonly TransferRecord[])[];
    }>();
  });

  it("TransferCheck (checked by the type checker)", () => {
    expectTypeOf<TransferCheck>().toEqualTypeOf<
      | { readonly kind: "matched"; readonly matches: TransferMatches }
      | { readonly kind: "not-configured" }
      | {
          readonly kind: "error";
          readonly accountId: string;
          readonly code: "storage" | "stored-invalid";
        }
    >();
  });
});
