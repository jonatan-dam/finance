// Public API of src/consent-command (SPEC.md § Consent command, T073, T074; § Functions for a run, T155, T178).
// Only re-exports: the implementation lives in the internal files of this module.

export { aggregatorOptions } from "./aggregator-options.js";
export { runConsentCommand } from "./command.js";
export { readBankConsent } from "./read-bank-consent.js";
export { readSb1Consent } from "./read-sb1-consent.js";
export { sb1LoginOptions } from "./sb1-options.js";
export { sb1ReaderOptions } from "./sb1-reader-options.js";
export { refreshSb1Access } from "./sb1-refresh.js";
export type {
  BankConsent,
  ConsentCommandIo,
  Sb1Access,
  Sb1AccessDeps,
  Sb1AccessError,
  Sb1Consent,
} from "./types.js";
