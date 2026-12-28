// Public API of src/investments (SPEC.md § Entries and § Overview, T138). Only re-exports.
export { createInvestmentDocument, readInvestments } from "./entries.js";
export { investmentOverview } from "./overview.js";
export { MAX_AMOUNT_ORE } from "./rules.js";
export type {
  Figure,
  FundOverview,
  GroupOverview,
  InvestmentDocument,
  InvestmentDraft,
  InvestmentFund,
  InvestmentInputError,
  InvestmentMovement,
  InvestmentOverview,
  Investments,
  MovementType,
  PartialSum,
  Share,
  ValueFigure,
} from "./types.js";
