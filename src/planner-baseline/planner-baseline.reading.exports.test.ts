// T173 planner baseline: the types and the signatures of src/planner-baseline/SPEC.md § Public API of the second part.
// The checks are made by the type checker (`pnpm typecheck`). The list of exported names and the allowed imports (RD12)
// are in planner-baseline.imports.test.ts.
import { describe, expect, it } from "vitest";
import type { InstanceConfig, LoanConfig } from "../config/index.js";
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { LoanBalance } from "../loans/index.js";
import type { Store } from "../store/index.js";
import type {
  BaselineData,
  BaselineDataError,
  baselineDebts,
  CardBalance,
  LoanDebts,
  readBaselineData,
  StoredAccount,
} from "./index.js";

// True only for identical types, readonly and optional modifiers included.
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T defers the comparison
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("RD12 the types and signatures are exactly those of the SPEC (checked by the type checker)", () => {
  it("BaselineData, CardBalance and BaselineDataError", () => {
    const data: Equal<
      BaselineData,
      {
        readonly accounts: readonly StoredAccount[];
        readonly loans: readonly {
          readonly loanId: string;
          readonly balances: readonly LoanBalance[];
        }[];
        readonly cards: readonly CardBalance[];
      }
    > = true;
    const card: Equal<
      CardBalance,
      | {
          readonly kind: "balance";
          readonly accountId: string;
          readonly day: IsoDate;
          readonly owed: Money;
        }
      | {
          readonly kind: "unknown";
          readonly accountId: string;
          readonly reason: "not-configured" | "balance-includes-pending" | "no-balance";
        }
    > = true;
    const error: Equal<
      BaselineDataError,
      {
        readonly kind: "storage" | "stored-invalid";
        readonly part: "imported-day" | "records" | "loan-balances" | "card-balance";
        readonly id: string;
      }
    > = true;
    expect([data, card, error]).toEqual([true, true, true]);
  });

  it("readBaselineData takes two parts of the store and the config; baselineDebts takes no store", () => {
    const read: Equal<
      typeof readBaselineData,
      (
        store: Pick<Store, "imports" | "loanBalances">,
        config: InstanceConfig,
      ) => Promise<MoneyResult<BaselineData, BaselineDataError>>
    > = true;
    const debts: Equal<
      typeof baselineDebts,
      (
        loans: readonly LoanConfig[],
        balances: BaselineData["loans"],
        facts: FactIndex,
        today: IsoDate,
      ) => LoanDebts
    > = true;
    expect([read, debts]).toEqual([true, true]);
  });
});
