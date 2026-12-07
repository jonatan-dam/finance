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
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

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
  | { readonly kind: "over-credit"; readonly excess: Money }
  | { readonly kind: "negative-amount" };

/** Why debit/credit columns could not be combined. */
export type DebitCreditError = { readonly kind: "negative-amount" };

/** Why a percentage could not be computed. */
export type PercentOfError = { readonly kind: "zero-whole" };
