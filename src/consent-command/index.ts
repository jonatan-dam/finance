// Public API of src/consent-command (SPEC.md § Consent command; T073).
// Only re-exports: the implementation lives in the internal files of this module.

export { aggregatorOptions } from "./aggregator-options.js";
export { readBankConsent } from "./read-bank-consent.js";
export type { BankConsent } from "./types.js";
