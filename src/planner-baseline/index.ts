// Public API of src/planner-baseline (SPEC.md § Public API, T130, built in T170; § Public API of the second part, T171,
// built in T173).
import type { InstanceConfig, LoanConfig } from "../config/index.js";
import type { IsoDate, MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { Store } from "../store/index.js";
import type { BaselineData, BaselineDataError, LoanDebts } from "./types.js";

export type {
  AbsentItem,
  BaselineBuildError,
  BaselineData,
  BaselineDataError,
  BaselineInput,
  BaselineItem,
  BaselineList,
  BaselineMonths,
  BaselineNote,
  BaselineRest,
  CardBalance,
  LoanDebt,
  LoanDebts,
  Month,
  NoDebtReason,
  RecordSum,
  RecordTotals,
  StoredAccount,
  StoredBaseline,
} from "./types.js";

export { buildBaseline } from "./build.js";

/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs until the implement phase of T173 */

/** Reads everything that the baseline needs. Only reads the store. Never rejects. */
export function readBaselineData(
  store: Pick<Store, "imports" | "loanBalances">,
  config: InstanceConfig,
): Promise<MoneyResult<BaselineData, BaselineDataError>> {
  throw new Error("not implemented");
}

/** One debt, or the reason for none, per loan; both lists in the order of `loans`. */
export function baselineDebts(
  loans: readonly LoanConfig[],
  balances: BaselineData["loans"],
  facts: FactIndex,
  today: IsoDate,
): LoanDebts {
  throw new Error("not implemented");
}
