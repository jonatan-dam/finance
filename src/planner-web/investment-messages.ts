// The messages of a refused investment form (SPEC § Investment forms, Saving, and § Correcting and withdrawing
// investments, Saving a correction; T216, T218). Each names the field and the rule, never what was typed.

import {
  type InvestmentDraft,
  type InvestmentInputError,
  MAX_AMOUNT_ORE,
} from "../investments/index.js";
import { formatMoney } from "./format.js";
import { EARLIEST_ENTRY_DAY } from "./limits.js";
import type { FieldError } from "./rules.js";

export const DAY_UNREAD: FieldError = {
  field: "Day",
  rule: `use a day that exists, as YYYY-MM-DD, from ${EARLIEST_ENTRY_DAY}`,
};
export const AMOUNT_UNREAD: FieldError = {
  field: "Amount",
  rule: "use kroner with at most two decimals, like 1234,50, and only spaces between thousands",
};
export const OPENING_TAKEN: FieldError = {
  field: "Opening holding",
  rule: "one is entered already",
};
export const DAY_TAKEN: FieldError = {
  field: "Day",
  rule: "another value is entered for this day",
};
const FUND_UNKNOWN: FieldError = { field: "Fund", rule: "choose a fund from the list" };

/** The message for a document of `kind` that `createInvestmentDocument` refused. */
export function refusedEntry(
  error: InvestmentInputError,
  kind: InvestmentDraft["kind"],
): FieldError {
  if (error.kind === "day-in-future") return { field: "Day", rule: "it must not be after today" };
  if (error.kind === "name-taken") return { field: "Name", rule: "another fund has this name" };
  if (error.kind === "unknown-fund") return FUND_UNKNOWN;
  switch (error.field) {
    case "name":
      return {
        field: "Name",
        rule: "use 1 to 100 characters, without line breaks or invisible characters",
      };
    case "group":
      return {
        field: "Group",
        rule: "use at most 100 characters, without line breaks or invisible characters",
      };
    case "day":
      return DAY_UNREAD;
    case "amount": {
      const least = kind === "movement" ? "above 0 and " : "";
      return { field: "Amount", rule: `it must be ${least}at most ${formatMoney(MAX_AMOUNT_ORE)}` };
    }
    // The ids in a path and the new ids are checked before, so this is the posted fund.
    case "id":
      return FUND_UNKNOWN;
    case "type":
      return { field: "Type", rule: "choose a type from the list" };
  }
}
