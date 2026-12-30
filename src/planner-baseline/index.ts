// Public API of src/planner-baseline (SPEC.md § Public API, T130, built in T170).
// Only re-exports: the implementation lives in the internal files of this module.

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

export { buildBaseline } from "./build.js";
