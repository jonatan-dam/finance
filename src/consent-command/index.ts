// Public API of src/consent-command (SPEC.md § Consent command; T073, T074).
import type { ConsentCommandIo } from "./types.js";

export { aggregatorOptions } from "./aggregator-options.js";
export { readBankConsent } from "./read-bank-consent.js";
export type { BankConsent, ConsentCommandIo } from "./types.js";

/** Gives, renews, shows or revokes a consent; resolves with the exit code. Never rejects. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub (T074)
export function runConsentCommand(_io: ConsentCommandIo): Promise<0 | 1 | 2> {
  throw new Error("not implemented");
}
