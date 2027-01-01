// The names that this route delivers and that a profile can use (SPEC.md § Types of parsing and profiles).

/** The keys of `FetchedTransaction.fields` on this route, in this order (SPEC.md § Parsing, Fields). */
export const SB1_FIELDS: readonly string[] = Object.freeze([
  "status",
  "transaction_date",
  "value_date",
  "amount",
  "currency",
  "description",
  "title",
  "creditor_name",
  "creditor_account",
  "debtor_name",
  "debtor_account",
  "type_code",
]);

/** Ids of the API that are not in `fields`, and that a profile may not name: "transaction_id" and "non_unique_id", in this order. */
export const SB1_UNSTABLE_FIELDS: readonly string[] = Object.freeze([
  "transaction_id",
  "non_unique_id",
]);

/** Balances that a profile can name: "balance" and "availableBalance", in this order; the names of the API. */
export const SB1_BALANCE_TYPES: readonly string[] = Object.freeze(["balance", "availableBalance"]);
