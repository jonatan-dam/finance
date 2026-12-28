// Public API of src/investments (SPEC.md § Entries and § Overview, T138; § File, T140). Only re-exports.
export { createInvestmentDocument, readInvestments } from "./entries.js";
export { readInvestmentFile } from "./file.js";
export { MAX_FILE_BYTES, MAX_FILE_ROWS } from "./file-form.js";
export { investmentOverview } from "./overview.js";
export { MAX_AMOUNT_ORE } from "./rules.js";
export type {
  Figure,
  FundOverview,
  GroupOverview,
  InvestmentDocument,
  InvestmentDraft,
  InvestmentFileError,
  InvestmentFileResult,
  InvestmentFund,
  InvestmentInputError,
  InvestmentMovement,
  InvestmentOverview,
  InvestmentRowRule,
  Investments,
  MovementType,
  PartialSum,
  Share,
  ValueFigure,
} from "./types.js";
