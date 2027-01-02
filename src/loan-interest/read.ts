// Reading the stored data for the interest of the loans (SPEC.md § Reading, T213). Only reads the store, one thing at a
// time, and a failure affects only its own account or loan. Never passes on an error, a message or a cause of the store.
import type { LoanConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { storedImportedTo, storedRecords } from "../ingest/index.js";
import { readLoanBalances } from "../loans/index.js";
import type { Store } from "../store/index.js";
import type {
  LoanAccountData,
  LoanBalanceData,
  LoanInterestData,
  LoanInterestReadError,
} from "./types.js";

type ReadStore = Pick<Store, "imports" | "loanBalances">;
type AnyError = { readonly kind: string };

/** One read. A call that gives an error, throws or rejects gives only the reason. */
async function read<T>(
  call: () => Promise<MoneyResult<T, AnyError>>,
): Promise<MoneyResult<T, LoanInterestReadError>> {
  let error: LoanInterestReadError = "storage";
  try {
    const result = await call();
    if (result.ok) return result;
    if (result.error.kind === "stored-invalid") error = "stored-invalid";
  } catch {
    // Whatever was thrown is dropped: it can hold a text of the store.
  }
  return { ok: false, error };
}

async function readAccount(store: ReadStore, accountId: string): Promise<LoanAccountData> {
  // The day before the records: an import in between can then only add records that the day does not cover yet. The other
  // way round, a payment could seem to be missing.
  const importedTo = await read(() => storedImportedTo(store.imports, accountId));
  if (!importedTo.ok) return { kind: "not-read", accountId, error: importedTo.error };
  // Without a day nobody can say which days the records cover, so they are not read.
  if (importedTo.value === null) return { kind: "read", accountId, importedTo: null, records: [] };
  const records = await read(() => storedRecords(store.imports, accountId));
  if (!records.ok) return { kind: "not-read", accountId, error: records.error };
  return { kind: "read", accountId, importedTo: importedTo.value, records: records.value };
}

async function readLoan(store: ReadStore, loan: LoanConfig): Promise<LoanBalanceData> {
  const balances = await read(async () => {
    const documents = await store.loanBalances.list(loan.id);
    return documents.ok ? readLoanBalances(loan, documents.value) : documents;
  });
  return balances.ok
    ? { kind: "read", loanId: loan.id, balances: balances.value }
    : { kind: "not-read", loanId: loan.id, error: balances.error };
}

/** Reads the accounts and the entered balances of `loans`. Only reads the store. Never rejects. */
export async function readLoanInterestData(
  store: ReadStore,
  loans: readonly LoanConfig[],
): Promise<LoanInterestData> {
  // A Set keeps the order in which the loans name the accounts first.
  const accountIds = new Set(loans.map(({ detection }) => detection.from_account));
  const accounts: LoanAccountData[] = [];
  for (const accountId of accountIds) accounts.push(await readAccount(store, accountId));
  const balances: LoanBalanceData[] = [];
  for (const loan of loans) balances.push(await readLoan(store, loan));
  return { accounts, loans: balances };
}
