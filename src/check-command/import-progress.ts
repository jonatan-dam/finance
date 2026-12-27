// How far the import of one account has come (SPEC.md § Check command, "Internal"; § Failures, T107). Only reads. It never
// passes on an error, a message or a cause: a failure is one of two fixed codes.
import { storedImportProgress } from "../ingest/index.js";
import type { ImportRepository } from "../store/index.js";
import type { AccountImportCheck } from "./output.js";

/** One call of `storedImportProgress`. A call that throws and one that rejects both give `storage`. */
export async function checkImport(
  imports: ImportRepository,
  accountId: string,
): Promise<AccountImportCheck> {
  try {
    const progress = await storedImportProgress(imports, accountId);
    if (progress.ok) return { accountId, result: progress.value };
    const code = progress.error.kind === "stored-invalid" ? "stored-invalid" : "storage";
    return { accountId, result: { kind: "error", code } };
  } catch {
    return { accountId, result: { kind: "error", code: "storage" } };
  }
}
