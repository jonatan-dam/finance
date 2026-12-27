// How src/reconcile reads the store (SPEC.md § Reading the stored data, T089; § Reading the stored records, T092).
// Internal. It never passes on an error, a message or a cause: a failure is one of two fixed codes.
import type { MoneyResult } from "../core/index.js";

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
