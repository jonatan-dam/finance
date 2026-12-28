// Public API of src/investments (SPEC.md § Entries and § Overview, T138; § File, T140). Only re-exports, and the
// interface of § File until it is built.
import type { IsoDate, MoneyResult } from "../core/index.js";
import type { InvestmentFileError, InvestmentFileResult } from "./types.js";

export { createInvestmentDocument, readInvestments } from "./entries.js";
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

/** Largest file, in bytes (SPEC.md § File). A technical limit, no fact. */
export const MAX_FILE_BYTES = 262_144;
/** Most rows in a file, without the header and the empty lines (SPEC.md § File). A technical limit, no fact. */
export const MAX_FILE_ROWS = 2_000;

/* eslint-disable @typescript-eslint/no-unused-vars -- interface stub: nothing uses the arguments yet */
/** Check a whole file against the stored documents, and make the documents to add. `newId` gives a new random id at each call. */
export function readInvestmentFile(
  bytes: Uint8Array,
  documents: readonly unknown[],
  today: IsoDate,
  newId: () => string,
): MoneyResult<InvestmentFileResult, InvestmentFileError> {
  throw new Error("not implemented");
}
