// Public API of src/consent-command (SPEC.md § Consent command; T073). Interface stubs of the tests phase.
/* eslint-disable @typescript-eslint/no-unused-vars -- stubs: the implementation uses the parameters */

// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { EbOptions } from "../adapters/enable-banking/index.js";
import type { EnableBankingConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { ConsentRepository } from "../store/index.js";
import type { BankConsent } from "./types.js";

export type { BankConsent } from "./types.js";

/** Reads one bank's consent from the store; for the import command. Never writes. */
export function readBankConsent(
  consents: ConsentRepository,
  bankId: string,
  accountIds: readonly string[],
): Promise<MoneyResult<BankConsent, { readonly kind: "storage" | "stored-invalid" }>> {
  throw new Error("not implemented");
}

/** The adapter's options from facts and config; for every command that uses the aggregator. Pure. */
export function aggregatorOptions(
  facts: FactIndex,
  config: EnableBankingConfig,
): MoneyResult<EbOptions, { readonly kind: "fact-unknown" | "fact-invalid"; readonly id: string }> {
  throw new Error("not implemented");
}
