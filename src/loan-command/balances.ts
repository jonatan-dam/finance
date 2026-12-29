// Reading the stored balances of a loan, and comparing one of them with the forecast (SPEC.md § Show, "Comparison of a
// balance"). Which entry counts and how it is compared is the work of src/loans.
import type { LoanConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import {
  compareLoanBalances,
  type LoanBalance,
  type LoanBalanceComparison,
  readLoanBalances,
} from "../loans/index.js";
import type { Store } from "../store/index.js";

export type StoredBalances = {
  /** Every stored document of the loan, in the order in which they were added. */
  readonly documents: readonly unknown[];
  /** The balance that counts for each day, ascending by day. */
  readonly balances: readonly LoanBalance[];
};

export type ReadFailure = "storage" | "stored-invalid";

export async function readStored(
  store: Store,
  loan: LoanConfig,
): Promise<MoneyResult<StoredBalances, ReadFailure>> {
  const documents = await listDocuments(store, loan.id);
  if (documents === null) return { ok: false, error: "storage" };
  const balances = readLoanBalances(loan, documents);
  if (!balances.ok) return { ok: false, error: "stored-invalid" };
  return { ok: true, value: { documents, balances: balances.value } };
}

/** The stored documents, or null when they cannot be read; an exception counts as that too. */
async function listDocuments(store: Store, loanId: string): Promise<readonly unknown[] | null> {
  try {
    const listed = await store.loanBalances.list(loanId);
    return listed.ok ? listed.value : null;
  } catch {
    return null;
  }
}

export type Comparison =
  LoanBalanceComparison | { readonly kind: "out-of-range"; readonly balance: LoanBalance };

/** Compares `balances[index]` with the forecast from the one before it. Amounts elsewhere in the list do not matter. */
export function compareAt(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  index: number,
  facts: FactIndex,
): Comparison {
  const balance = balances[index];
  if (balance === undefined) throw new Error("there is no balance at this index");
  const compared = compareOrNull(loan, balances.slice(Math.max(0, index - 1), index + 1), facts);
  if (compared === null) return { kind: "out-of-range", balance };
  const last = compared.at(-1);
  if (last === undefined) throw new Error("the comparison has no result");
  return last;
}

/** Null when an amount leaves the safe range. Any other exception is an unexpected error. */
function compareOrNull(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  facts: FactIndex,
): readonly LoanBalanceComparison[] | null {
  try {
    return compareLoanBalances(loan, balances, facts);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}
