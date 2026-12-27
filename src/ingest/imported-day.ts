// The day up to which the transactions of one account are imported (SPEC.md § Imported day, T088). Reads only;
// a state that is not valid is never repaired or described in the error.
import type { IsoDate, MoneyResult } from "../core/index.js";
import type { ImportRepository, RepositoryError } from "../store/index.js";
import { isFetchState } from "./stored-checks.js";

/** The day up to which the transactions of one account are imported, from its checked state; null when there is none. */
export async function storedImportedTo(
  imports: ImportRepository,
  accountId: string,
): Promise<MoneyResult<IsoDate | null, RepositoryError | { readonly kind: "stored-invalid" }>> {
  const result = await imports.state(accountId);
  if (!result.ok) return result;
  const { revision, state } = result.value;
  // Revision 0: nothing is saved for the account. A saved null at a higher revision is not valid.
  if (revision === 0) return { ok: true, value: null };
  return isFetchState(state)
    ? { ok: true, value: state.importedTo }
    : { ok: false, error: { kind: "stored-invalid" } };
}
