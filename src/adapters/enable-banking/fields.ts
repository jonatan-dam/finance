// Field lists of the Enable Banking route (SPEC.md § Parsing and § Profiles).

/** Source field names this route delivers in `FetchedTransaction.fields`, in this order. */
export const ENABLE_BANKING_FIELDS: readonly string[] = Object.freeze([
  "entry_reference",
  "transaction_id",
  "status",
  "booking_date",
  "value_date",
  "transaction_date",
  "amount",
  "currency",
  "credit_debit_indicator",
  "creditor_name",
  "creditor_account",
  "debtor_name",
  "debtor_account",
  "remittance_information",
  "merchant_category_code",
  "balance_after_transaction",
  "exchange_rate",
  "instructed_amount",
  "instructed_currency",
]);

/** Fields documented as unstable on this route (fact `enable_banking.pending_id_stable_on_booking`). */
export const UNSTABLE_FIELDS: readonly string[] = Object.freeze(["transaction_id"]);

/** Fields that may name a booked item's booking date (SPEC.md § Profiles, step 5). */
export const DATE_FIELDS: readonly string[] = Object.freeze([
  "booking_date",
  "value_date",
  "transaction_date",
]);
