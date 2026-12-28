// Public API of src/investments (SPEC.md § Entries and § Overview, T138). Interface stubs: not implemented yet.
/* eslint-disable @typescript-eslint/no-unused-vars -- stubs: the arguments are used once the functions are written */
import type { IsoDate, MoneyResult } from "../core/index.js";
import { ore } from "../core/index.js";
import type {
  InvestmentDocument,
  InvestmentDraft,
  InvestmentInputError,
  InvestmentOverview,
  Investments,
} from "./types.js";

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

/** Largest amount of one entry (SPEC.md § Limits). A technical limit, no fact. */
export const MAX_AMOUNT_ORE = ore(100_000_000_000);

/** Check one entry and make the document to store. `today` is the current day in the user's time zone. */
export function createInvestmentDocument(
  draft: InvestmentDraft,
  current: Investments,
  today: IsoDate,
): MoneyResult<InvestmentDocument, InvestmentInputError> {
  throw new Error("not implemented");
}

/** Check the stored documents, in the order in which they were added, and return what counts. */
export function readInvestments(
  documents: readonly unknown[],
): MoneyResult<Investments, { readonly kind: "stored-invalid" }> {
  throw new Error("not implemented");
}

/** Compute the overview of what counts. */
export function investmentOverview(investments: Investments): InvestmentOverview {
  throw new Error("not implemented");
}
