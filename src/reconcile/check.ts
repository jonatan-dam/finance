// The balance check of every configured account (SPEC.md § Reading the stored data, T089). Only reads the store, and
// never passes on an error, a message or a cause: a failure is one of three fixed codes.
import type { InstanceConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { storedImportedTo, storedRecords } from "../ingest/index.js";
import type { ImportRepository } from "../store/index.js";
import { compareBalances } from "./compare.js";
import { balanceCheckRules } from "./rules.js";
import { bookedAmounts, savedBalances } from "./stored.js";
import type { AccountBalanceCheck, BalanceCheckInput, BalanceCheckRules } from "./types.js";

type CheckResult = AccountBalanceCheck["result"];
type ErrorCode = Extract<CheckResult, { readonly kind: "error" }>["code"];

const failure = (code: ErrorCode): CheckResult => ({ kind: "error", code });

/** One read of the store. A call that throws and one that rejects both give `storage`. */
async function read<T>(
  call: () => Promise<MoneyResult<T, { readonly kind: string }>>,
): Promise<MoneyResult<T, ErrorCode>> {
  try {
    const result = await call();
    if (result.ok) return result;
    return {
      ok: false,
      error: result.error.kind === "stored-invalid" ? "stored-invalid" : "storage",
    };
  } catch {
    return { ok: false, error: "storage" };
  }
}

/** Compares checked data, which can only cause a `RangeError`. Nothing is rethrown: the check never rejects. */
function compare(input: BalanceCheckInput): CheckResult {
  try {
    return compareBalances(input);
  } catch {
    return failure("amount-out-of-range");
  }
}

/**
 * Reads and compares one account. The balances come first, so an import at the same time only adds records that count
 * for none of them. What a read gives is checked before the next one starts.
 */
async function checkAccount(
  imports: ImportRepository,
  accountId: string,
  rules: BalanceCheckRules,
): Promise<CheckResult> {
  const rows = await read(() => imports.balances(accountId));
  if (!rows.ok) return failure(rows.error);
  const balances = savedBalances(rows.value, accountId);
  if (balances === null) return failure("stored-invalid");

  const importedTo = await read(() => storedImportedTo(imports, accountId));
  if (!importedTo.ok) return failure(importedTo.error);

  const stored = await read(() => storedRecords(imports, accountId));
  if (!stored.ok) return failure(stored.error);
  const records = bookedAmounts(stored.value, accountId);
  if (records === null) return failure("stored-invalid");

  return compare({ balances, records, importedTo: importedTo.value, rules });
}

/** Checks every configured account, in config order. Only reads the store. Never rejects. */
export async function checkBalances(
  imports: ImportRepository,
  config: InstanceConfig,
): Promise<readonly AccountBalanceCheck[]> {
  const checks: AccountBalanceCheck[] = [];
  for (const account of config.accounts) {
    const rules = balanceCheckRules(account, config);
    const result: CheckResult = rules.ok
      ? await checkAccount(imports, account.id, rules.value)
      : { kind: "unknown", reason: rules.error };
    checks.push({ accountId: account.id, result });
  }
  return checks;
}
