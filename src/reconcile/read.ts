// How src/reconcile reads the store (SPEC.md § Reading the stored data, T089; § Reading the stored records, T092).
// Internal. It never passes on an error, a message or a cause: a failure is one of two fixed codes.
import type { MoneyResult } from "../core/index.js";
import { storedImportedTo } from "../ingest/index.js";
import type { ImportRepository } from "../store/index.js";
import { savedBalances } from "./stored.js";
import type { StoredBalances } from "./types.js";

/** One read of the store. A call that throws and one that rejects both give `storage`. */
export async function read<T>(
  call: () => Promise<MoneyResult<T, { readonly kind: string }>>,
): Promise<MoneyResult<T, "storage" | "stored-invalid">> {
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

/**
 * The stored balances of one account, and then the day up to which it was imported. What a read gives is checked before
 * the next one starts, and no read follows a failure.
 */
export async function readBalances(
  imports: ImportRepository,
  accountId: string,
): Promise<MoneyResult<Omit<StoredBalances, "rules">, "storage" | "stored-invalid">> {
  const rows = await read(() => imports.balances(accountId));
  if (!rows.ok) return rows;
  const balances = savedBalances(rows.value, accountId);
  if (balances === null) return { ok: false, error: "stored-invalid" };
  const importedTo = await read(() => storedImportedTo(imports, accountId));
  if (!importedTo.ok) return importedTo;
  return { ok: true, value: { balances, importedTo: importedTo.value } };
}
