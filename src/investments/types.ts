// Types of src/investments (SPEC.md § Entries and § Overview, T138; § File, T140).
import type { IsoDate, Money } from "../core/index.js";

// ---- Entries ----

/** Money into the fund: "purchase". Money out of it to the user: "sale" and "payout". */
export type MovementType = "purchase" | "sale" | "payout";

/** What the user enters. `null` instead of the content withdraws what was entered for the same key. */
export type InvestmentDraft =
  | {
      readonly kind: "fund"; // key: fundId
      readonly fundId: string;
      readonly fund: { readonly name: string; readonly group: string | null } | null;
    }
  | {
      readonly kind: "opening"; // key: fundId
      readonly fundId: string;
      /** `paidIn` ≥ 0; null when the user does not know it. */
      readonly opening: { readonly day: IsoDate; readonly paidIn: Money | null } | null;
    }
  | {
      readonly kind: "movement"; // key: movementId
      readonly movementId: string;
      /** `amount` > 0 for each type. */
      readonly movement: {
        readonly fundId: string;
        readonly type: MovementType;
        readonly day: IsoDate;
        readonly amount: Money;
      } | null;
    }
  | {
      readonly kind: "value"; // key: fundId and day
      readonly fundId: string;
      readonly day: IsoDate;
      /** The value of the whole holding at the end of `day`, ≥ 0. */
      readonly value: Money | null;
    };

/** What is stored for one entry. */
export type InvestmentDocument = { readonly version: 1 } & InvestmentDraft;

/** Why an entry is refused. It holds no value that was entered. */
export type InvestmentInputError =
  | {
      readonly kind: "invalid-input";
      readonly field: "id" | "name" | "group" | "type" | "amount" | "day";
    }
  | { readonly kind: "day-in-future" }
  | { readonly kind: "unknown-fund" }
  | { readonly kind: "name-taken" };

/** One purchase, sale or payout that counts. */
export type InvestmentMovement = {
  readonly movementId: string;
  readonly type: MovementType;
  readonly day: IsoDate;
  readonly amount: Money;
};

/** One fund that counts, with the entries that count for it. */
export type InvestmentFund = {
  readonly fundId: string;
  readonly name: string;
  readonly group: string | null;
  readonly opening: { readonly day: IsoDate; readonly paidIn: Money | null } | null;
  /** By day, then in the order in which their ids were first added. */
  readonly movements: readonly InvestmentMovement[];
  /** By day, one per day. */
  readonly values: readonly { readonly day: IsoDate; readonly value: Money }[];
};

/** The funds that count, in the order in which their ids were first added. */
export type Investments = { readonly funds: readonly InvestmentFund[] };

// ---- Overview ----

/** An amount, or the reason why there is none. Never 0 in place of a reason. */
export type Figure<Reason extends string> =
  | { readonly known: true; readonly amount: Money }
  | { readonly known: false; readonly reason: Reason };

/** A share of the value in whole hundredths of a per cent: 3 333 is 33.33 %. */
export type Share =
  | { readonly known: true; readonly basisPoints: number }
  | { readonly known: false; readonly reason: "no-value" | "total-zero" };

/** The newest value of a fund, and the movements after its day, which are not in it. */
export type ValueFigure =
  | {
      readonly known: true;
      readonly amount: Money;
      readonly day: IsoDate;
      readonly later: { readonly count: number; readonly paidIn: Money; readonly received: Money };
      /** True when there is a later movement, or when the opening is of a later day than the value. */
      readonly outdated: boolean;
    }
  | { readonly known: false; readonly reason: "no-value" };

export type FundOverview = {
  readonly fundId: string;
  readonly name: string;
  readonly group: string | null;
  readonly paidIn: Figure<"opening-unknown" | "not-entered">;
  readonly received: Money;
  /** Movements on or before the day of the opening. They are part of it and are not counted again. */
  readonly coveredByOpening: number;
  readonly value: ValueFigure;
  readonly gain: Figure<"no-value" | "value-before-opening" | "opening-unknown" | "not-entered">;
  readonly share: Share;
};

/** A sum over the funds that have the figure. `without` has the ids of the others; `amount` is null when no fund has it. */
export type PartialSum = { readonly amount: Money | null; readonly without: readonly string[] };

export type GroupOverview = {
  /** null: the funds without a group. */
  readonly group: string | null;
  readonly fundIds: readonly string[];
  readonly value: PartialSum;
  readonly share: Share;
};

export type InvestmentOverview = {
  /** In the order of `investments.funds`. */
  readonly funds: readonly FundOverview[];
  /** In the order of the first fund of each. */
  readonly groups: readonly GroupOverview[];
  readonly total: {
    readonly paidIn: PartialSum;
    readonly received: Money;
    readonly value: PartialSum;
    readonly gain: PartialSum;
    /** First and last day of the values in the sum that are not 0; null when there is none. */
    readonly valueDays: { readonly first: IsoDate; readonly last: IsoDate } | null;
    /** The ids of the funds whose value is outdated. */
    readonly outdated: readonly string[];
  };
};

// ---- File ----

/** Which rule a row of a file breaks (§ Rules for a row). */
export type InvestmentRowRule =
  | "quote"
  | "columns"
  | "fund"
  | "kind"
  | "day"
  | "day-in-future"
  | "amount"
  | "ambiguous-fund"
  | "former-fund"
  | "repeated"
  | "differs-from-stored";

/** Why a file is refused. `row` is a line number, the header being line 1. It holds nothing else from the file. */
export type InvestmentFileError =
  | {
      readonly kind:
        | "too-large"
        | "encoding"
        | "header"
        | "no-rows"
        | "too-many-rows"
        | "stored-invalid";
    }
  | {
      readonly kind: "rows";
      readonly rows: readonly { readonly row: number; readonly rule: InvestmentRowRule }[];
    };

/** What a file adds. Nothing is stored yet. */
export type InvestmentFileResult = {
  /** The documents to add in one step, in this order; `[]` when the file adds nothing. */
  readonly documents: readonly InvestmentDocument[];
  /** The names of the funds that the file adds, in the order of `documents`. */
  readonly newFunds: readonly string[];
  /** The rows that add nothing, by line number. "stored": the entry counts already. "corrected": it was stored, and was changed or withdrawn since. */
  readonly skipped: readonly { readonly row: number; readonly reason: "stored" | "corrected" }[];
};
