// Shared helpers for the tests of `readLoanInterestData` (src/loan-interest/SPEC.md § Loan interest of a year, T213):
// the loans of the examples R1 and R2, and what the store holds for them. Test code only. Every value is invented.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { LoanConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { ImportDocument } from "../../src/store/index.js";
import { type Call, loanDocument, storedBooked, type StoredData } from "./baseline-data.js";
import { LOAN_T } from "./planned-payment-days.js";
import { stateOf } from "./reconcile.js";

export const ACC_1 = "acc-001";
export const ACC_2 = "acc-002";

/** Loan A of the SPEC with another id and another account. */
export const loanWith = (id: string, fromAccount: string): LoanConfig => ({
  ...LOAN_T,
  id,
  detection: { from_account: fromAccount, payee_account: "SYNTHETIC-PAYEE" },
});

/** § Synthetic examples: serial, 24 months from 2029-01-01, payment day 15, no fee, 12 % from the config. */
export const LOAN_A = loanWith("loan-a", ACC_1);
/** Loan A with another account. */
export const LOAN_E = loanWith("loan-e", ACC_2);
/** Loan A with payment day 28: the same account. */
export const LOAN_B: LoanConfig = { ...loanWith("loan-b", ACC_1), payment_day: 28 };

/** The loans of R1 and R2. */
export const LOANS: readonly LoanConfig[] = [LOAN_A, LOAN_E, LOAN_B];

/** R1: every store call for `LOANS` when both accounts have an imported day, in order. */
export const CALLS_R1: readonly Call[] = [
  ...[`state ${ACC_1}`, `records ${ACC_1}`, `state ${ACC_2}`, `records ${ACC_2}`],
  ...["list loan-a", "list loan-e", "list loan-b"],
];

/** The record `P` of R2. */
export const P: ImportDocument = storedBooked(ACC_1, "2030-01-15", -112_000, 0);

/** The documents of `loan-a` in R2, in the order in which they were added. */
export const ENTRIES_A = [
  loanDocument("loan-a", "2029-12-31", 1_200_000),
  loanDocument("loan-a", "2029-11-30", 1_100_000),
] as const;

/** The document of `loan-b` in R2: valid but for its `version`. */
export const VERSION_2 = { ...loanDocument("loan-b", "2029-12-31", 1_200_000), version: 2 };

/** What the store holds in R2. */
export const DATA_R2: StoredData = {
  accounts: { [ACC_1]: { state: stateOf("2030-01-20"), records: [P], balances: [] } },
  loans: { "loan-a": ENTRIES_A, "loan-b": [VERSION_2] },
};

/** The result of R2, as the SPEC writes it. */
export const RESULT_R2 = {
  accounts: [
    { kind: "read", accountId: ACC_1, importedTo: "2030-01-20", records: [P.document] },
    { kind: "read", accountId: ACC_2, importedTo: null, records: [] },
  ],
  loans: [
    {
      kind: "read",
      loanId: "loan-a",
      balances: [
        { loanId: "loan-a", day: "2029-11-30", balance: 1_100_000 },
        { loanId: "loan-a", day: "2029-12-31", balance: 1_200_000 },
      ],
    },
    { kind: "read", loanId: "loan-e", balances: [] },
    { kind: "not-read", loanId: "loan-b", error: "stored-invalid" },
  ],
};

/** The records as the store gives them: ascending by id. */
export const byId = (records: readonly ImportDocument[]): readonly ImportDocument[] =>
  records.toSorted((a, b) => (a.id < b.id ? -1 : 1));
