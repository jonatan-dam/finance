// Types of the core Money API (SPEC.md § Public API › Money, T001, ADR 0002).

/** Integer number of øre, always a safe integer and never -0. Branded: a plain number is not a Money. */
export type Money = number & { readonly __brand: "Money" };

/** Exact decimal factor parsed from a decimal string (e.g. "0.22"); opaque, never a float. */
export type Rate = { readonly __brand: "Rate" };

/** How an exact value between two representable results is rounded. No default; always named. */
export type RoundingMode =
  | "half-away-from-zero" // ties go away from zero: 2.5 → 3, -2.5 → -3
  | "half-even" // ties go to the even neighbour: 2.5 → 2, 3.5 → 4
  | "floor" // toward -∞
  | "ceil" // toward +∞
  | "toward-zero"; // truncate

/** Success or a typed failure; used for data-dependent failures only. */
export type MoneyResult<T, E> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

/** Why a decimal string was not accepted as Money. */
export type MoneyParseError = {
  readonly kind: "empty" | "syntax" | "too-many-decimals" | "out-of-range";
  readonly input: string;
};

/** Why a decimal string was not accepted as a Rate. */
export type RateParseError = {
  readonly kind: "empty" | "syntax" | "too-many-decimals";
  readonly input: string;
};

/** Why a credit could not be applied. */
export type CreditError =
  { readonly kind: "over-credit"; readonly excess: Money } | { readonly kind: "negative-amount" };

/** Why debit/credit columns could not be combined. */
export type DebitCreditError = { readonly kind: "negative-amount" };

/** Why a percentage could not be computed. */
export type PercentOfError = { readonly kind: "zero-whole" };

// ---- Adapter output types (SPEC.md § Public API › Adapter output types, T023) ----

/**
 * Calendar date `YYYY-MM-DD`, without a time zone. A plain string alias, not branded: whoever builds
 * one checks it (config validation, ingest's date helper, the adapters' parsers).
 */
export type IsoDate = string;

/** One transaction as an adapter delivers it, already normalised. */
export type FetchedTransaction = {
  /** `accounts[].id` from the instance config. */
  readonly accountId: string;
  readonly status: "pending" | "booked";
  /** Signed øre; negative is money out (the adapter has applied the profile's sign rules). */
  readonly amount: Money;
  /** Booking date; null only when `status` is "pending". */
  readonly bookingDate: IsoDate | null;
  /** Purchase or transaction date; the booking date when the bank gives none. Never null. */
  readonly transactionDate: IsoDate;
  /** Free text as the bank gives it, trimmed; "" when absent. */
  readonly description: string;
  /**
   * Source fields by name as canonical strings (amounts as integer øre, dates YYYY-MM-DD), null when
   * the bank left them empty. Every field the route knows (its adapter's field list) is a key.
   */
  readonly fields: Readonly<Record<string, string | null>>;
  /** Reference to the stored raw response this item was parsed from. */
  readonly rawRef: string;
};

/** One fetch of one account. */
export type FetchBatch = {
  readonly accountId: string;
  /**
   * Whole days, inclusive: every booked item of each covered day is in `transactions`, except when the parser that made the
   * batch says beside it that the answer is not complete (`src/ingest/SPEC.md` § Incomplete answer).
   */
  readonly window: { readonly from: IsoDate; readonly to: IsoDate };
  /** True when the fetch succeeded and its pending list is the bank's full current pending list. */
  readonly pendingComplete: boolean;
  readonly transactions: readonly FetchedTransaction[];
};

/** One account balance, of the balance type the bank's profile selects. */
export type AccountBalance = {
  readonly accountId: string;
  /** Øre, with the sign as the bank delivered it. A debt (a used credit card) can be negative or positive; see Rules. */
  readonly amount: Money;
  /** The balance type code as delivered, equal to the profile's `balance_type`. */
  readonly balanceType: string;
  /** Null when the bank gives no reference date. */
  readonly referenceDate: IsoDate | null;
  /** Reference to the stored raw response this balance was parsed from. */
  readonly rawRef: string;
};
