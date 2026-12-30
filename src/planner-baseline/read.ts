// Reading the stored data for the baseline (SPEC.md § Reading, T173). Only reads the store, one thing at a time, and the
// first failure ends the whole read. Never passes on an error, a message or a cause of the store.
import type { AccountConfig, InstanceConfig, LoanConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { negate } from "../core/index.js";
import { storedImportedTo, storedRecords } from "../ingest/index.js";
import type { LoanBalance } from "../loans/index.js";
import { readLoanBalances } from "../loans/index.js";
import type { SavedBalance, StoredBalancesResult } from "../reconcile/index.js";
import { readStoredBalances } from "../reconcile/index.js";
import type { Store } from "../store/index.js";
import type { BaselineData, BaselineDataError, CardBalance, StoredAccount } from "./types.js";

type ReadStore = Pick<Store, "imports" | "loanBalances">;
type AnyError = { readonly kind: string };

// ---- One read ----

/** One read. A call that gives an error, throws or rejects gives a new error with only its kind, the part and the id. */
async function read<T>(
  part: BaselineDataError["part"],
  id: string,
  call: () => Promise<MoneyResult<T, AnyError>>,
): Promise<MoneyResult<T, BaselineDataError>> {
  let kind: BaselineDataError["kind"] = "storage";
  try {
    const result = await call();
    if (result.ok) return result;
    if (result.error.kind === "stored-invalid") kind = "stored-invalid";
  } catch {
    // Whatever was thrown is dropped: it can hold a text of the store.
  }
  return { ok: false, error: { kind, part, id } };
}

async function loanBalances(
  store: ReadStore,
  loan: LoanConfig,
): Promise<MoneyResult<readonly LoanBalance[], AnyError>> {
  const documents = await store.loanBalances.list(loan.id);
  return documents.ok ? readLoanBalances(loan, documents.value) : documents;
}

// ---- Cards ----

/** What is owed on a card, from its newest stored balance of the type in the rules. Pure. */
function cardBalance(
  accountId: string,
  stored: Exclude<StoredBalancesResult, { readonly kind: "error" }>,
): CardBalance {
  if (stored.kind === "unknown") {
    const reason = stored.reason === "no-usable-balance" ? "no-balance" : stored.reason;
    return { kind: "unknown", accountId, reason };
  }
  const { balances, rules } = stored.value;
  let newest: SavedBalance | null = null;
  for (const balance of balances) {
    if (balance.balanceType !== rules.balanceType) continue;
    // The highest number counts, also when another balance has a later day.
    if (newest === null || balance.number > newest.number) newest = balance;
  }
  if (newest === null) return { kind: "unknown", accountId, reason: "no-balance" };
  const owed = rules.sign === "owed_negative" ? negate(newest.amount) : newest.amount;
  return { kind: "balance", accountId, day: newest.day, owed };
}

async function storedCard(
  store: ReadStore,
  account: AccountConfig,
  config: InstanceConfig,
): Promise<MoneyResult<CardBalance, AnyError>> {
  const stored = await readStoredBalances(store.imports, account, config);
  if (stored.kind === "error")
    return { ok: false, error: { kind: stored.code === "storage" ? "storage" : "stored-invalid" } };
  return { ok: true, value: cardBalance(account.id, stored) };
}

// ---- Public function ----

/** Reads everything that the baseline needs. Only reads the store. Never rejects. */
export async function readBaselineData(
  store: ReadStore,
  config: InstanceConfig,
): Promise<MoneyResult<BaselineData, BaselineDataError>> {
  const accounts: StoredAccount[] = [];
  for (const { id } of config.accounts) {
    // The day before the records: an import in between can then only make the records newer than the day says.
    const importedTo = await read("imported-day", id, () => storedImportedTo(store.imports, id));
    if (!importedTo.ok) return importedTo;
    const records = await read("records", id, () => storedRecords(store.imports, id));
    if (!records.ok) return records;
    accounts.push({ accountId: id, importedTo: importedTo.value, records: records.value });
  }

  const loans: BaselineData["loans"][number][] = [];
  for (const loan of config.loans) {
    const balances = await read("loan-balances", loan.id, () => loanBalances(store, loan));
    if (!balances.ok) return balances;
    loans.push({ loanId: loan.id, balances: balances.value });
  }

  const cards: CardBalance[] = [];
  for (const account of config.accounts) {
    if (account.kind !== "credit_card") continue;
    const card = await read("card-balance", account.id, () => storedCard(store, account, config));
    if (!card.ok) return card;
    cards.push(card.value);
  }
  return { ok: true, value: { accounts, loans, cards } };
}
