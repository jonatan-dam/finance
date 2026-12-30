// Public API of src/planner-baseline (SPEC.md § Public API, T130, built in T170).
import type { MoneyResult } from "../core/index.js";
import type { BaselineBuildError, BaselineInput, StoredBaseline } from "./types.js";

export type {
  AbsentItem,
  BaselineBuildError,
  BaselineInput,
  BaselineItem,
  BaselineList,
  BaselineMonths,
  BaselineNote,
  BaselineRest,
  LoanDebt,
  LoanDebts,
  Month,
  NoDebtReason,
  RecordSum,
  RecordTotals,
  StoredAccount,
  StoredBaseline,
} from "./types.js";

/** Builds the baseline from the stored records, the debts and what was entered by hand. Pure. */
export function buildBaseline(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub (tests phase of T170)
  input: BaselineInput,
): MoneyResult<StoredBaseline, BaselineBuildError> {
  throw new Error("not implemented");
}
