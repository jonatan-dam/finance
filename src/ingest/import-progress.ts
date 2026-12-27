// How far the import of one account has come (SPEC.md § Import progress, T105). Reads only; a state that is not
// valid is never repaired or described in the error, and only the named fields of a valid one are given out.
import type { MoneyResult } from "../core/index.js";
import type { ImportRepository, RepositoryError } from "../store/index.js";
import { isFetchState } from "./stored-checks.js";
import type { StoredImportProgress } from "./types.js";

/** How far the import of one account has come, from its checked state. */
export async function storedImportProgress(
  imports: ImportRepository,
  accountId: string,
): Promise<
  MoneyResult<StoredImportProgress, RepositoryError | { readonly kind: "stored-invalid" }>
> {
  const result = await imports.state(accountId);
  if (!result.ok) return result;
  const { revision, state } = result.value;
  // Revision 0: nothing is saved for the account. A saved null at a higher revision is not valid.
  if (revision === 0) return { ok: true, value: { kind: "never-tried" } };
  if (!isFetchState(state)) return { ok: false, error: { kind: "stored-invalid" } };
  const { attempts, importedTo, lastAttempt } = state;
  if (importedTo !== null) return { ok: true, value: { kind: "imported", to: importedTo } };
  if (lastAttempt === null) return { ok: true, value: { kind: "never-tried" } };
  return {
    ok: true,
    value: {
      kind: "never-imported",
      lastTried: lastAttempt.at.day,
      // The count starts again at 1 on a new day, so a higher total means an attempt on another day.
      triedOnOtherDay: attempts > lastAttempt.countThatDay,
    },
  };
}
