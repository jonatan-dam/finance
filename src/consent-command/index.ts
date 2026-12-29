// Public API of src/consent-command (SPEC.md § Consent command, T073, T074; § Functions for a run, T155). Only
// re-exports: the implementation lives in the internal files of this module.

// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Sb1LoginOptions } from "../adapters/sb1/index.js";
import type { BankConfig, Sb1Config } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { ConsentRepository } from "../store/index.js";
import type { Sb1Access, Sb1AccessDeps, Sb1AccessError, Sb1Consent } from "./types.js";

export { aggregatorOptions } from "./aggregator-options.js";
export { runConsentCommand } from "./command.js";
export { readBankConsent } from "./read-bank-consent.js";
export type {
  BankConsent,
  ConsentCommandIo,
  Sb1Access,
  Sb1AccessDeps,
  Sb1AccessError,
  Sb1Consent,
} from "./types.js";

/** Reads the consent and links of an SB1 bank. Never writes and sends nothing. */
export const readSb1Consent: (
  consents: ConsentRepository,
  bankId: string,
  accountIds: readonly string[],
) => Promise<MoneyResult<Sb1Consent, { readonly kind: "storage" | "stored-invalid" }>> = () => {
  throw new Error("not implemented");
};

/** Gets a new access token with one refresh, and saves a new refresh token before it returns. */
export const refreshSb1Access: (
  deps: Sb1AccessDeps,
  bankId: string,
  /** The `id` of the consent whose links the caller uses. */
  consentId: string,
) => Promise<MoneyResult<Sb1Access, Sb1AccessError>> = () => {
  throw new Error("not implemented");
};

/** The options of the login from facts and config; for every command that uses this route. Pure. */
export const sb1LoginOptions: (
  facts: FactIndex,
  config: Sb1Config,
  bank: BankConfig,
) => MoneyResult<
  Sb1LoginOptions,
  | { readonly kind: "fact-unknown" | "fact-invalid"; readonly id: string }
  | { readonly kind: "bank-key-missing" }
> = () => {
  throw new Error("not implemented");
};
