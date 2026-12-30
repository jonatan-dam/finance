// Public API of src/consent-command (SPEC.md § Consent command, T073, T074; § Functions for a run, T155, T178).
// Only re-exports, but for the interface stub at the end: the implementation lives in the internal files of this module.

// eslint-disable-next-line no-restricted-imports -- the public API of the adapter; the pattern stops one folder too early
import type { Sb1ReaderOptions } from "../adapters/sb1/index.js";
import type { Sb1Config } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";

export { aggregatorOptions } from "./aggregator-options.js";
export { runConsentCommand } from "./command.js";
export { readBankConsent } from "./read-bank-consent.js";
export { readSb1Consent } from "./read-sb1-consent.js";
export { sb1LoginOptions } from "./sb1-options.js";
export { refreshSb1Access } from "./sb1-refresh.js";
export type {
  BankConsent,
  ConsentCommandIo,
  Sb1Access,
  Sb1AccessDeps,
  Sb1AccessError,
  Sb1Consent,
} from "./types.js";

/** The options of the reader from facts and config; for every command that asks this route for data. Pure. */
export function sb1ReaderOptions(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub
  _facts: FactIndex,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub
  _config: Sb1Config,
): MoneyResult<
  Sb1ReaderOptions,
  { readonly kind: "fact-unknown" | "fact-invalid"; readonly id: string }
> {
  throw new Error("not implemented");
}
