// Public API of src/consent-command (SPEC.md § Consent command; T073). `readBankConsent` is still a stub.
/* eslint-disable @typescript-eslint/no-unused-vars -- stub: the implementation uses the parameters */

import type { MoneyResult } from "../core/index.js";
import type { ConsentRepository } from "../store/index.js";
import type { BankConsent } from "./types.js";

export { aggregatorOptions } from "./aggregator-options.js";
export type { BankConsent } from "./types.js";

/** Reads one bank's consent from the store; for the import command. Never writes. */
export function readBankConsent(
  consents: ConsentRepository,
  bankId: string,
  accountIds: readonly string[],
): Promise<MoneyResult<BankConsent, { readonly kind: "storage" | "stored-invalid" }>> {
  throw new Error("not implemented");
}
